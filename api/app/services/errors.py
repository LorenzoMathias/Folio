class ServiceError(Exception):
    """Erro de domínio traduzido para HTTP pelos handlers em app.main."""

    status_code: int = 400

    def __init__(self, message: str, *, extra: dict | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.extra = extra or {}


class NotFoundError(ServiceError):
    status_code = 404


class ConflictError(ServiceError):
    status_code = 409


class ForbiddenError(ServiceError):
    status_code = 403


class AuthenticationError(ServiceError):
    status_code = 401


class ValidationError(ServiceError):
    status_code = 422
