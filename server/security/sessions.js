// Server-side sessions kept in MongoDB, identified by a random token in a hardened cookie.
//
// Cookie: HttpOnly (JavaScript cannot read it, so XSS cannot steal it), Secure (HTTPS only, in
// production), SameSite=Strict (never sent by other sites: CSRF protection), and the __Host- prefix
// in production (the browser refuses it unless it is Secure, on "/" and bound to this exact host).
//
// The database only stores an HMAC fingerprint of the token. A session ends after
// SESSION_TTL_HOURS, after SESSION_IDLE_MINUTES without activity, at logout, or when the password changes.
// Access to the MongoDB tables
import { collections } from "../db.js";
// Tools to create a token and its fingerprint
import { fingerprint, randomToken } from "./tokens.js";

// Session settings, set once at start-up
let settings;
// Called by index.js with the config
export function configureSessions(config) {
  // Save the settings
  settings = {
    // Secret key used for the fingerprints
    secret: config.sessionSecret,
    // Send the cookie over HTTPS only in production
    secure: config.isProduction || Boolean(config.tlsCertFile),
    // Cookie name (__Host- prefix in production)
    cookieName: config.isProduction ? "__Host-tb_session" : "tb_session",
    // Max session length in ms (8 hours by default)
    ttlMs: config.sessionHours * 3600 * 1000,
    // Max idle time in ms (30 minutes by default)
    idleMs: config.sessionIdleMinutes * 60 * 1000,
  };
}

// Reads one cookie from the request
function readCookie(req, name) {
  // The raw Cookie header
  const header = req.get("cookie");
  // No cookies: return empty
  if (!header) return "";
  // Go through each "name=value" part
  for (const part of header.split(";")) {
    // Find the = sign
    const index = part.indexOf("=");
    // No = sign: skip this part
    if (index === -1) continue;
    // Is this the cookie we want?
    if (part.slice(0, index).trim() === name) {
      // Take its value
      const value = part.slice(index + 1).trim();
      // Return it only if it looks like our token, else empty
      return /^[A-Za-z0-9_-]{20,100}$/.test(value) ? value : "";
    }
  }
  // Cookie not found
  return "";
}

// Writes the session cookie in the answer
function writeCookie(res, value, maxAgeSeconds) {
  // Parts of the Set-Cookie header
  const parts = [
    // name=value
    `${settings.cookieName}=${value}`,
    // Valid for the whole site
    "Path=/",
    // JavaScript cannot read it (protects against XSS)
    "HttpOnly",
    // Never sent from other sites (protects against CSRF)
    "SameSite=Strict",
    // How long the browser keeps it
    `Max-Age=${maxAgeSeconds}`,
  ];
  // In production: only sent over HTTPS
  if (settings.secure) parts.push("Secure");
  // Add the Set-Cookie header
  res.append("Set-Cookie", parts.join("; "));
}

/** Starts a fresh session (a new token every login, so an old token can never be reused: no session fixation). */
// Starts a new session at login or sign-up
export async function startSession(req, res, user) {
  // New random token (a new one every login)
  const token = randomToken(32);
  // Current date
  const now = new Date();
  // Save the session in MongoDB
  await collections.sessions.insertOne({
    // The id is the fingerprint, never the token itself
    _id: fingerprint(settings.secret, token),
    // Who is logged in
    userId: user._id,
    // When the session started
    createdAt: now,
    // Last activity
    lastSeenAt: now,
    // When it ends (TTL index deletes it then)
    expiresAt: new Date(now.getTime() + settings.ttlMs),
    // IP address of the user
    ip: req.ip,
    // Browser name, cut to 200 characters
    userAgent: String(req.get("user-agent") || "").slice(0, 200),
  });
  // Send the token to the browser in the cookie
  writeCookie(res, token, Math.floor(settings.ttlMs / 1000));
}

/** Finds the session of the request. Returns null when there is none or it has expired. */
// Finds the session of a request (null if none or expired)
export async function readSession(req) {
  // Read the token from the cookie
  const token = readCookie(req, settings.cookieName);
  // No cookie: not logged in
  if (!token) return null;
  // Compute the fingerprint to find it in the database
  const id = fingerprint(settings.secret, token);
  // Look for the session
  const session = await collections.sessions.findOne({ _id: id });
  // Not found: not logged in
  if (!session) return null;
  // Current time in ms
  const now = Date.now();
  // Too old (8 h) or idle too long (30 min)?
  if (session.expiresAt.getTime() <= now || session.lastSeenAt.getTime() + settings.idleMs <= now) {
    // Delete it
    await collections.sessions.deleteOne({ _id: id });
    // Not logged in anymore
    return null;
  }
  // Sliding idle timeout. Written at most once a minute to keep reads cheap.
  // Last activity more than 1 minute ago?
  if (now - session.lastSeenAt.getTime() > 60 * 1000) {
    // Update the last activity date
    await collections.sessions.updateOne({ _id: id }, { $set: { lastSeenAt: new Date(now) } });
  }
  // Return the valid session
  return session;
}

// Logs out (ends this session)
export async function endSession(req, res) {
  // Read the token from the cookie
  const token = readCookie(req, settings.cookieName);
  // Delete the session from the database
  if (token) await collections.sessions.deleteOne({ _id: fingerprint(settings.secret, token) });
  // Clear the cookie in the browser (Max-Age=0)
  writeCookie(res, "", 0);
}

/** Logs a user out everywhere (after a password change or by an admin). */
// Logs a user out on every device
export async function endAllSessions(userId) {
  // Delete all sessions of this user
  const result = await collections.sessions.deleteMany({ userId });
  // Return how many were deleted
  return result.deletedCount;
}
