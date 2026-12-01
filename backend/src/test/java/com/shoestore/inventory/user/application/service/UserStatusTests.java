package com.shoestore.inventory.user.application.service;

import com.shoestore.inventory.user.application.ports.out.UserRepositoryPort;
import com.shoestore.inventory.user.domain.exception.UserDeactivationException;
import com.shoestore.inventory.user.domain.exception.UserDeactivationException.Reason;
import com.shoestore.inventory.user.domain.exception.UserNotFoundException;
import com.shoestore.inventory.user.domain.model.Role;
import com.shoestore.inventory.user.domain.model.User;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class UserStatusTests {
    private final UserRepositoryPort users = mock(UserRepositoryPort.class);
    private final UserService service = new UserService(users, mock(PasswordEncoder.class));

    @Test void protectedOwnerTakesPrecedenceEvenForSelfDeactivation() {
        var owner = new User(1L, "Dueño", "AdMiN", null, Role.ADMIN, true, null);
        when(users.findById(1L)).thenReturn(Optional.of(owner));
        var error = assertThrows(UserDeactivationException.class, () -> service.toggleUserStatus(1L, 1L));
        assertEquals(Reason.PROTECTED_OWNER, error.getReason());
        assertTrue(owner.getActive());
        verify(users, never()).save(any());
        verify(users, never()).findAll();
    }

    @Test void cannotDeactivateOwnAccount() {
        var actor = new User(7L, "Administrador", "operator", null, Role.ADMIN, true, null);
        when(users.findById(7L)).thenReturn(Optional.of(actor));
        var error = assertThrows(UserDeactivationException.class, () -> service.toggleUserStatus(7L, 7L));
        assertEquals(Reason.SELF_DEACTIVATION, error.getReason());
        assertTrue(actor.getActive());
        verify(users, never()).save(any());
    }

    @Test void cannotDeactivateLastActiveAdminEvenWithInactiveAdminsPresent() {
        var active = new User(8L, "Administrador", "operator", null, Role.ADMIN, true, null);
        var inactive = new User(9L, "Administrador inactivo", "inactive", null, Role.ADMIN, false, null);
        when(users.findById(8L)).thenReturn(Optional.of(active));
        when(users.findAll()).thenReturn(List.of(active, inactive));
        var error = assertThrows(UserDeactivationException.class, () -> service.toggleUserStatus(8L, 7L));
        assertEquals(Reason.LAST_ACTIVE_ADMIN, error.getReason());
        assertTrue(active.getActive());
        verify(users, never()).save(any());
    }

    @Test void canDeactivateAnotherAdminWhenAnActiveAdminRemains() {
        var target = new User(8L, "Administrador", "operator", null, Role.ADMIN, true, null);
        var other = new User(7L, "Otro administrador", "other", null, Role.ADMIN, true, null);
        when(users.findById(8L)).thenReturn(Optional.of(target));
        when(users.findAll()).thenReturn(List.of(target, other));
        when(users.save(target)).thenReturn(target);
        assertSame(target, service.toggleUserStatus(8L, 7L));
        assertFalse(target.getActive());
        verify(users).save(target);
    }

    @Test void canDeactivateAnotherCashierWithoutCountingAdmins() {
        var target = new User(8L, "Caja", "cashier", null, Role.CASHIER, true, null);
        when(users.findById(8L)).thenReturn(Optional.of(target));
        when(users.save(target)).thenReturn(target);
        assertSame(target, service.toggleUserStatus(8L, 7L));
        assertFalse(target.getActive());
        verify(users).save(target);
        verify(users, never()).findAll();
    }

    @Test void canReactivateProtectedOwner() {
        var target = new User(8L, "Dueño", "admin", null, Role.ADMIN, false, null);
        when(users.findById(8L)).thenReturn(Optional.of(target));
        when(users.save(target)).thenReturn(target);
        assertSame(target, service.toggleUserStatus(8L, 7L));
        assertTrue(target.getActive());
        verify(users).save(target);
        verify(users, never()).findAll();
    }

    @Test void missingUserDoesNotWrite() {
        assertThrows(UserNotFoundException.class, () -> service.toggleUserStatus(99L, 7L));
        verify(users, never()).save(any());
    }
}
