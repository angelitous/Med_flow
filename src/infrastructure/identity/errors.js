export class AuthenticationError extends Error {
  constructor(message = "Authentication failed") {
    super(message);
    this.name = "AuthenticationError";
    this.code = "AUTHENTICATION_FAILED";
    this.status = 401;
  }
}

export class AuthorizationError extends Error {
  constructor(message = "The requested institutional scope is not authorized") {
    super(message);
    this.name = "AuthorizationError";
    this.code = "AUTHORIZATION_DENIED";
    this.status = 403;
  }
}

export class RequestContextError extends Error {
  constructor(message = "A valid institutional request context is required") {
    super(message);
    this.name = "RequestContextError";
    this.code = "INVALID_REQUEST_CONTEXT";
    this.status = 400;
  }
}

export class IdempotencyConflictError extends Error {
  constructor(message = "The idempotency key was already used with a different request") {
    super(message);
    this.name = "IdempotencyConflictError";
    this.code = "IDEMPOTENCY_KEY_REUSED";
    this.status = 409;
  }
}
