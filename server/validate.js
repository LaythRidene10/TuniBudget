// Server-side validation. Every value that comes from the browser goes through one of these
// functions before it reaches the database: the type is forced, the length is capped, and
// MongoDB operators can never sneak in because only plain strings, integers and booleans come out.
// Error helpers
import { ApiError, validationError } from "./errors.js";

export const MAX_MILLIMES = 1_000_000_000_000; // 1 billion TND, far above any real balance
// Invisible control characters (not allowed in text)
const CONTROL_CHARS = /[\u0000-\u001F\u007F\u2028\u2029]/;
// The < and > characters (not allowed: stops stored XSS)
const HTML_CHARS = /[<>]/;
// Shape of an id: 3-4 letters, _, then letters/digits
const ID_PATTERN = /^[a-z]{3,4}_[A-Za-z0-9_-]{1,64}$/;
// Simple shape of an email: name@domain.ext
const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[A-Za-z]{2,}$/;
// Passwords that are too common to be allowed
const COMMON_PASSWORDS = new Set([
  "password", "password1", "password123", "12345678", "123456789", "1234567890", "qwerty123",
  "azerty123", "iloveyou1", "admin123", "welcome1", "letmein1", "11111111", "00000000", "abc12345",
]);

/** Free text typed by a user (names, descriptions). No control characters and no < > (defence against stored XSS). */
// Checks free text (names, notes)
export function text(value, { min = 0, max, message }) {
  // Missing text becomes an empty string
  if (value === undefined || value === null) value = "";
  // Not a string (e.g. an object): refuse
  if (typeof value !== "string") throw validationError(message);
  // Normalize, trim, and turn many spaces into one
  const trimmed = value.normalize("NFC").trim().replace(/\s+/g, " ");
  // Too short or too long: refuse
  if (trimmed.length < min || trimmed.length > max) throw validationError(message);
  // Control characters: refuse
  if (CONTROL_CHARS.test(trimmed)) throw validationError("Remove the special characters from this text.");
  // < or >: refuse
  if (HTML_CHARS.test(trimmed)) throw validationError("The characters < and > are not allowed.");
  // Return the clean text
  return trimmed;
}

// Checks an email
export function email(value) {
  // Not a string: refuse
  if (typeof value !== "string") throw validationError("Enter a valid email address.");
  // Trim and lowercase
  const mail = value.trim().toLowerCase();
  // Too long or wrong shape: refuse
  if (mail.length > 254 || !EMAIL_PATTERN.test(mail)) throw validationError("Enter a valid email address.");
  // Return the clean email
  return mail;
}

/** Password policy: 8 to 128 characters, at least one letter and one digit, not a common password, not the email. */
// Checks a new password (sign-up, reset)
export function newPassword(value, { email: mail = "" } = {}) {
  // Not a string or under 8 characters: refuse
  if (typeof value !== "string" || value.length < 8) throw validationError("The password needs at least 8 characters.");
  // Over 128 characters: refuse
  if (value.length > 128) throw validationError("The password can have at most 128 characters.");
  // Needs at least one letter and one digit
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) throw validationError("Use at least one letter and one digit in the password.");
  // Lowercase copy for the checks below
  const lower = value.toLowerCase();
  // Too common: refuse
  if (COMMON_PASSWORDS.has(lower)) throw validationError("This password is too common. Choose another one.");
  // Same as the email: refuse
  if (mail && lower === mail.toLowerCase()) throw validationError("The password cannot be your email address.");
  // Return the password
  return value;
}

/** A password typed at login: only checked for type and size (the policy applies when it is created). */
// Checks a password typed at login (type and size only)
export function loginPassword(value) {
  // Not a string, empty or too long?
  if (typeof value !== "string" || value.length === 0 || value.length > 128) {
    // Same error as a wrong password
    throw new ApiError("INVALID_CREDENTIALS", "Incorrect email or password.");
  }
  // Return the password
  return value;
}

/** Document ids look like "acc_6650f2…" or "cat_food". */
// Checks an id like "acc_..."
export function id(value, { prefix, code = "VALIDATION_ERROR", message = "This item does not exist." } = {}) {
  // Not a string, wrong shape, or wrong prefix?
  if (typeof value !== "string" || !ID_PATTERN.test(value) || (prefix && !value.startsWith(prefix + "_"))) {
    // Refuse with the given error
    throw new ApiError(code, message);
  }
  // Return the id
  return value;
}

// Same as id, but the id may be missing
export function optionalId(value, options) {
  // Missing: return empty
  if (value === undefined || value === null || value === "") return "";
  // Otherwise check it
  return id(value, options);
}

/** Money: a whole number of millimes. Accepts a number, or a digit string from a query string. */
// Checks an amount in millimes
export function millimes(value, { min = 1, message = "Enter an amount greater than 0." } = {}) {
  // Accept a digit string (from the URL) or a number
  const number = typeof value === "string" && /^\d{1,13}$/.test(value) ? Number(value) : value;
  // Not a whole number, too small or too big?
  if (!Number.isSafeInteger(number) || number < min || number > MAX_MILLIMES) {
    // Refuse with INVALID_AMOUNT
    throw new ApiError("INVALID_AMOUNT", message);
  }
  // Return the amount
  return number;
}

// Same as millimes, but may be missing (filters)
export function optionalMillimes(value) {
  // Missing: return null
  if (value === undefined || value === null || value === "") return null;
  // Otherwise check it (0 allowed)
  return millimes(value, { min: 0, message: "The amount filter is not valid." });
}

// Checks that a value is in a list of allowed values
export function oneOf(value, allowed, message) {
  // Not in the list: refuse
  if (!allowed.includes(value)) throw validationError(message);
  // Return the value
  return value;
}

/** A whole number from a JSON body (plan days, sort order…). */
// Checks a whole number between min and max
export function integer(value, { min, max, message }) {
  // Accept a digit string or a number
  const number = typeof value === "string" && /^\d{1,6}$/.test(value) ? Number(value) : value;
  // Not a whole number or out of range: refuse
  if (!Number.isSafeInteger(number) || number < min || number > max) throw validationError(message);
  // Return the number
  return number;
}

/** A short list of plan benefits. */
// Checks a list of plan benefits
export function featureList(value, message = "Add 1 to 10 benefits, each 2 to 120 characters.") {
  // Must be an array of 1 to 10 items
  if (!Array.isArray(value) || value.length < 1 || value.length > 10) throw validationError(message);
  // Check each item as text of 2 to 120 characters
  return value.map((item) => text(item, { min: 2, max: 120, message }));
}

// Checks a true/false value
export function bool(value) {
  // Missing means false
  if (value === undefined) return false;
  // Not a boolean: refuse
  if (typeof value !== "boolean") throw validationError("Expected true or false.");
  // Return the value
  return value;
}

// Checks a month like "2026-12"
export function month(value) {
  // Wrong shape: refuse
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw validationError("Choose a month.");
  // Return the month
  return value;
}

/** "YYYY-MM-DD", or "" for no date. */
// Checks a date like "2026-12-16" (may be missing)
export function optionalDay(value) {
  // Missing: return empty
  if (value === undefined || value === "") return "";
  // Wrong shape: refuse
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw validationError("Enter a valid date.");
  // Split into year, month, day
  const [y, m, d] = value.split("-").map(Number);
  // Build a real date
  const date = new Date(y, m - 1, d);
  // Date does not exist (e.g. Feb 30): refuse
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) throw validationError("Enter a valid date.");
  // Return the date text
  return value;
}

/** Whole number from a query string, clamped between min and max. */
// Reads a number from the URL, kept between min and max
export function intParam(value, { fallback, min, max }) {
  // Missing: use the default
  if (value === undefined || value === "") return fallback;
  // Not digits: refuse
  if (typeof value !== "string" || !/^\d{1,6}$/.test(value)) throw validationError("A number in the request is not valid.");
  // Clamp it between min and max
  return Math.min(Math.max(Number(value), min), max);
}

/** Opaque token from a link (password reset). */
// Checks a reset token from a link
export function token(value) {
  // Not a string or wrong shape?
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{32,128}$/.test(value)) {
    // Refuse: the link is invalid
    throw new ApiError("RESET_LINK_INVALID", "This reset link is invalid or has expired. Ask for a new one.");
  }
  // Return the token
  return value;
}

/** Rejects any field the endpoint does not expect (mass assignment protection). */
// Refuses any field not in the allowed list
export function onlyFields(body, allowed) {
  // No body: return an empty object
  if (body === undefined || body === null) return {};
  // Not a JSON object: refuse
  if (typeof body !== "object" || Array.isArray(body)) throw validationError("The request body must be a JSON object.");
  // Find fields that are not allowed
  const extra = Object.keys(body).filter((key) => !allowed.includes(key));
  // At least one: refuse and name it
  if (extra.length) throw validationError("Unexpected field: " + extra[0].slice(0, 40) + ".");
  // Return the body
  return body;
}
