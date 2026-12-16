// Every service failure is a ServiceError with a stable `code` and a readable `message`
// (the same codes the API sends back, see server/errors.js).
// Error thrown by the services, with a code from the server
export class ServiceError extends Error {
  // Create it with a code, a message and extra data
  constructor(code, message, extra = {}) {
    // Set the message
    super(message);
    // Name of the error type
    this.name = "ServiceError";
    // Code, e.g. INSUFFICIENT_FUNDS
    this.code = code;
    // Copy extra data (e.g. the transfer steps)
    Object.assign(this, extra);
  }
}
