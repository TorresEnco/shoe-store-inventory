package com.shoestore.inventory.user.domain.exception;

public class UserDeactivationException extends RuntimeException {
	public enum Reason { PROTECTED_OWNER, SELF_DEACTIVATION, LAST_ACTIVE_ADMIN }

	private final Reason reason;

	public UserDeactivationException(Reason reason) {
		super(switch (reason) {
			case PROTECTED_OWNER -> "La cuenta principal del dueño está protegida y no puede desactivarse.";
			case SELF_DEACTIVATION -> "No puedes desactivar tu propia cuenta.";
			case LAST_ACTIVE_ADMIN -> "No puedes desactivar al último administrador activo.";
		});
		this.reason = reason;
	}

	public Reason getReason() {
		return reason;
	}
}
