// Random tokens and their fingerprints. Only fingerprints are stored in the database, so a
// leaked database dump cannot be used to log in or to reset a password.
// Node's built-in crypto tools
import { createHash, createHmac, randomBytes } from "node:crypto";

// Creates a random secret token (32 bytes by default)
export function randomToken(bytes = 32) {
  // Random bytes turned into URL-safe text
  return randomBytes(bytes).toString("base64url");
}

/** Keyed fingerprint (HMAC-SHA256) of a session token: useless without SESSION_SECRET. */
// HMAC fingerprint of a token, made with the secret key
export function fingerprint(secret, token) {
  // HMAC-SHA256 of the token, as hex text
  return createHmac("sha256", secret).update(token).digest("hex");
}

// Plain SHA-256 fingerprint (no secret)
export function sha256(text) {
  // SHA-256 of the text, as hex text
  return createHash("sha256").update(text).digest("hex");
}

/** Document id with a readable prefix: "acc_" + time (sortable) + random part, e.g. "acc_0193a1f2c4d8e1a2b3c4d5e6". */
// Creates an id like "acc_0193a1f2..."
export function newId(prefix) {
  // Prefix + current time in hex (sortable) + 6 random bytes
  return prefix + "_" + Date.now().toString(16).padStart(12, "0") + randomBytes(6).toString("hex");
}

// Tie-breaker for ledger entries written at the same instant (debit then credit of a transfer).
// Counter that goes from 0 to 999
let counter = 0;
// Gives an increasing number to sort ledger lines
export function nextSeq() {
  // Next counter value (back to 0 after 999)
  counter = (counter + 1) % 1000;
  // Time in ms x 1000 + counter: two lines in the same ms stay in order
  return Date.now() * 1000 + counter;
}
