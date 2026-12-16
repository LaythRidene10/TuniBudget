// The function that calls the API
import { request } from "./api.js";

// Logs in
export function login(email, password) {
  // POST /api/auth/login with email and password
  return request("POST", "/auth/login", { body: { email: String(email || ""), password: String(password || "") } });
}

// Creates an account
export function register({ fullName, email, password }) {
  // POST /api/auth/register
  return request("POST", "/auth/register", { body: { fullName, email, password } });
}

// Logs out
export function logout() {
  // POST /api/auth/logout
  return request("POST", "/auth/logout");
}

/** The logged-in user, or null (used to restore the session after a page reload). */
// Gets the logged-in user, or null
export async function getCurrentUser() {
  // Try
  try {
    // GET /api/auth/me
    const result = await request("GET", "/auth/me");
    // Return the user
    return result.user;
  // Failed
  } catch (err) {
    // Not logged in: return null
    if (err.code === "UNAUTHENTICATED") return null;
    // Other error: pass it on
    throw err;
  }
}

// Asks for a password reset link
export function requestPasswordReset(email) {
  // POST /api/auth/password-reset/request
  return request("POST", "/auth/password-reset/request", { body: { email: String(email || "") } });
}

// Sets a new password with the link token
export function resetPassword(token, password) {
  // POST /api/auth/password-reset/confirm
  return request("POST", "/auth/password-reset/confirm", { body: { token, password: String(password || "") } });
}
