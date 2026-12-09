package com.shoestore.inventory.user.application.service;

import com.shoestore.inventory.user.application.ports.in.LoginUseCase;
import com.shoestore.inventory.user.application.ports.in.UserManagementUseCase;
import com.shoestore.inventory.user.application.ports.out.UserRepositoryPort;
import com.shoestore.inventory.user.domain.exception.InvalidCredentialsException;
import com.shoestore.inventory.user.domain.exception.InvalidPasswordException;
import com.shoestore.inventory.user.domain.exception.UserNotFoundException;
import com.shoestore.inventory.user.domain.exception.UserDeactivationException;
import com.shoestore.inventory.user.domain.exception.UserDeactivationException.Reason;
import com.shoestore.inventory.user.domain.model.Role;
import com.shoestore.inventory.user.domain.model.User;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.util.Comparator;
import java.util.List;

@Service
@Transactional(readOnly = true)
public class UserService implements LoginUseCase, UserManagementUseCase {

	private final UserRepositoryPort userRepositoryPort;
	private final PasswordEncoder passwordEncoder;

	public UserService(UserRepositoryPort userRepositoryPort, PasswordEncoder passwordEncoder) {
		this.userRepositoryPort = userRepositoryPort;
		this.passwordEncoder = passwordEncoder;
	}

	@Override
	public User login(String username, String rawPassword) {
		User user = userRepositoryPort.findByUsername(username)
				.orElseThrow(() -> new InvalidCredentialsException("Usuario o contraseña incorrectos"));

		if (!Boolean.TRUE.equals(user.getActive())
				|| !passwordEncoder.matches(rawPassword, user.getPassword())) {
			throw new InvalidCredentialsException("Usuario o contraseña incorrectos");
		}

		user.setPassword(null);
		return user;
	}

	@Override
	public List<User> getAllUsers() {
		return userRepositoryPort.findAll().stream()
				.sorted(Comparator
						.comparing((User user) -> user.getRole() == null ? "" : user.getRole().name())
						.thenComparing(User::getFullName, String.CASE_INSENSITIVE_ORDER))
				.toList();
	}

	@Override
	@Transactional
	public User createUser(User user) {
		String password = user.getPassword();
		if (password == null || password.isBlank() || password.codePointCount(0, password.length()) < 15) {
			throw new InvalidPasswordException("La contraseña debe tener al menos 15 caracteres.");
		}
		if (password.getBytes(StandardCharsets.UTF_8).length > 72) {
			throw new InvalidPasswordException("La contraseña admite hasta 72 bytes en UTF-8.");
		}
		user.setPassword(passwordEncoder.encode(password));
		if (user.getActive() == null) {
			user.setActive(Boolean.TRUE);
		}
		return userRepositoryPort.save(user);
	}

	@Override
	@Transactional
	public void createFirstAdmin(String username, String fullName, String password) {
		userRepositoryPort.lockForAccountStateChanges();
		if (userRepositoryPort.findAll().stream().anyMatch(UserService::isActiveAdmin)) {
			throw new IllegalStateException("Ya existe un administrador activo.");
		}
		if (userRepositoryPort.existsByUsername(username)) {
			throw new IllegalStateException("El usuario de aprovisionamiento ya existe.");
		}
		User admin = new User();
		admin.setUsername(username);
		admin.setFullName(fullName);
		admin.setRole(Role.ADMIN);
		admin.setPassword(password);
		createUser(admin);
	}

	@Override
	@Transactional
	public User toggleUserStatus(Long userId, Long currentUserId) {
		userRepositoryPort.lockForAccountStateChanges();
		User user = userRepositoryPort.findById(userId)
				.orElseThrow(() -> new UserNotFoundException("User not found with id " + userId));

		boolean newStatus = !Boolean.TRUE.equals(user.getActive());
		if (!newStatus) {
			if ("admin".equalsIgnoreCase(user.getUsername())) {
				throw new UserDeactivationException(Reason.PROTECTED_OWNER);
			}
			if (user.getId().equals(currentUserId)) {
				throw new UserDeactivationException(Reason.SELF_DEACTIVATION);
			}
			if (isLastActiveAdmin(user)) {
				throw new UserDeactivationException(Reason.LAST_ACTIVE_ADMIN);
			}
		}

		user.setActive(newStatus);
		return userRepositoryPort.save(user);
	}

	private boolean isLastActiveAdmin(User user) {
		if (user.getRole() != Role.ADMIN) {
			return false;
		}
		long activeAdmins = userRepositoryPort.findAll().stream()
				.filter(UserService::isActiveAdmin)
				.count();
		return activeAdmins <= 1;
	}

	private static boolean isActiveAdmin(User user) {
		return user.getRole() == Role.ADMIN && Boolean.TRUE.equals(user.getActive());
	}
}
