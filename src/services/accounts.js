// The function that calls the API
import { request } from "./api.js";

/** Active accounts first, then closed ones. Each account has its last movement date. */
// Gets my accounts
export function getAccounts() {
  // GET /api/accounts
  return request("GET", "/accounts");
}

// Opens a new account
export function createAccount({ name, type, initialDeposit = 0 }) {
  // POST /api/accounts with name, type and deposit
  return request("POST", "/accounts", { body: { name, type, initialDeposit } });
}

// Renames an account
export function renameAccount(accountId, name) {
  // PATCH /api/accounts/:id with the new name
  return request("PATCH", "/accounts/" + encodeURIComponent(accountId), { body: { name } });
}

/** An account can only be closed when its balance is exactly 0. Its history is kept. */
// Closes an account
export function closeAccount(accountId) {
  // POST /api/accounts/:id/close
  return request("POST", "/accounts/" + encodeURIComponent(accountId) + "/close");
}
