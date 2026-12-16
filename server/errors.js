// API errors: a stable `code` the front-end understands, a readable message, and an HTTP status.

// HTTP status for each error code
const STATUS = {
  // Bad input
  VALIDATION_ERROR: 400,
  // Bad amount
  INVALID_AMOUNT: 400,
  // Transfer to the same account
  SAME_ACCOUNT: 400,
  // Wrong category
  CATEGORY_NOT_FOUND: 400,
  // Reset link invalid or expired
  RESET_LINK_INVALID: 400,
  // Malformed request
  INVALID_REQUEST: 400,
  // Bad card number, expiry or CVC
  INVALID_CARD: 400,
  // Bad promo code
  INVALID_PROMO: 400,
  // Card refused (402 Payment Required)
  PAYMENT_DECLINED: 402,
  // Not logged in
  UNAUTHENTICATED: 401,
  // Wrong email or password
  INVALID_CREDENTIALS: 401,
  // Not allowed
  FORBIDDEN: 403,
  // HTTP used instead of HTTPS
  HTTPS_REQUIRED: 403,
  // Free plan limit reached
  PLAN_LIMIT: 403,
  // Premium needed
  PREMIUM_REQUIRED: 403,
  // Not found
  NOT_FOUND: 404,
  // Account not found
  ACCOUNT_NOT_FOUND: 404,
  // Budget not found
  BUDGET_NOT_FOUND: 404,
  // Plan not found
  PLAN_NOT_FOUND: 404,
  // Subscription not found
  SUBSCRIPTION_NOT_FOUND: 404,
  // Savings goal not found
  GOAL_NOT_FOUND: 404,
  // Email already used (409 Conflict)
  EMAIL_TAKEN: 409,
  // Account still has money
  ACCOUNT_NOT_EMPTY: 409,
  // Account is closed
  ACCOUNT_CLOSED: 409,
  // Balance too low
  INSUFFICIENT_FUNDS: 409,
  // Transfer rolled back
  TRANSFER_FAILED: 409,
  // Same request sent twice
  DUPLICATE_REQUEST: 409,
  // Payment failed
  PAYMENT_FAILED: 402,
  // Request body too big
  PAYLOAD_TOO_LARGE: 413,
  // Too many failed logins
  ACCOUNT_LOCKED: 429,
  // Too many requests
  RATE_LIMITED: 429,
  // Unexpected server error
  SERVER_ERROR: 500,
};

// Our own error type, with a code
export class ApiError extends Error {
  // Create it with a code, a message and optional extra data
  constructor(code, message, extra = {}) {
    // Set the message (like a normal Error)
    super(message);
    // Name of the error type
    this.name = "ApiError";
    // Code understood by the front-end
    this.code = code;
    // HTTP status from the table (400 if unknown)
    this.status = STATUS[code] || 400;
    // Extra data sent with the error
    this.extra = extra;
  }
}

// Shortcut to create a 400 validation error
export const validationError = (message) => new ApiError("VALIDATION_ERROR", message);

// Sends an error answer right away (used by middlewares)
export function sendError(res, code, message, extra = {}) {
  // Build the error to find its status
  const error = new ApiError(code, message, extra);
  // Send { error: { code, message } } with the right status
  res.status(error.status).json({ error: { code, message, ...extra } });
}

/** Last middleware: turns every error into JSON, and never sends a stack trace to the browser. */
// Last middleware: every error ends here
export function errorHandler(err, req, res, next) {
  // Answer already started: let Express handle it
  if (res.headersSent) return next(err);
  // Our own error
  if (err instanceof ApiError) {
    // Send its status, code and message
    return res.status(err.status).json({ error: { code: err.code, message: err.message, ...err.extra } });
  }
  // Body bigger than 10 kB
  if (err && err.type === "entity.too.large") {
    // Send 413
    return sendError(res, "PAYLOAD_TOO_LARGE", "The request is too large.");
  }
  // Body is not valid JSON
  if (err && (err.type === "entity.parse.failed" || err.type === "encoding.unsupported")) {
    // Send 400
    return sendError(res, "INVALID_REQUEST", "The request body is not valid JSON.");
  }
  // Unexpected error: write the details in the server log only
  console.error(JSON.stringify({ level: "error", requestId: req.id, path: req.path, message: err && err.message, stack: err && err.stack }));
  // Send a generic 500 message with the request id (no stack trace)
  return sendError(res, "SERVER_ERROR", "Something went wrong on our side. Please try again.", { requestId: req.id });
}
