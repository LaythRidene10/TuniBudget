// Express middleware that every request goes through.
// randomUUID creates a unique id
import { randomUUID } from "node:crypto";
// Access to the MongoDB tables
import { collections } from "../db.js";
// Sends an error answer
import { sendError } from "../errors.js";
// Writes to the security log
import { audit } from "./audit.js";
// Finds the session from the cookie
import { readSession } from "./sessions.js";
// Tells if the user is Premium
import { subscriptionState } from "../subscriptions.js";

// Methods that only read (no CSRF check needed)
const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"];

// Gives each request a unique id
export function requestId(req, res, next) {
  // Create the id
  req.id = randomUUID();
  // Send it back in a header
  res.set("X-Request-Id", req.id);
  // Go to the next middleware
  next();
}

/**
 * HTTPS only, in production. req.secure is true for a direct TLS connection, or when a trusted
 * proxy (TRUST_PROXY) says the visitor used HTTPS. Pages are redirected; API calls are refused,
 * because redirecting a POST could leak its body over plain HTTP.
 */
// Forces HTTPS in production
export function requireHttps(config) {
  // The middleware itself
  return (req, res, next) => {
    // Development or already HTTPS: continue
    if (!config.isProduction || req.secure) return next();
    // Log it
    audit(req, "https_required", { level: "warn" });
    // A normal page request (not API)?
    if (!req.path.startsWith("/api/") && SAFE_METHODS.includes(req.method)) {
      // Redirect it to the HTTPS address
      return res.redirect(308, config.appOrigin + req.originalUrl);
    }
    // API call over HTTP: refuse it
    return sendError(res, "HTTPS_REQUIRED", "This API only answers over HTTPS.");
  };
}

/** API answers hold private data: never cache them. */
// Tells browsers not to cache API answers
export function noStore(req, res, next) {
  // No cache
  res.set("Cache-Control", "no-store");
  // No cache (old browsers)
  res.set("Pragma", "no-cache");
  // Continue
  next();
}

/**
 * CSRF protection, on top of the SameSite=Strict cookie:
 *  1. every write must carry the X-Requested-With header. Browsers do not let another site add a
 *     custom header without a CORS preflight, and this server never approves cross-site preflights;
 *  2. when the browser sends an Origin header, it must be this app's own address.
 */
// Blocks CSRF attacks
export function csrfGuard(config) {
  // The middleware itself
  return (req, res, next) => {
    // Read-only request: continue
    if (SAFE_METHODS.includes(req.method)) return next();
    // Which site sent the request
    const origin = req.get("origin");
    // Our custom header
    const header = req.get("x-requested-with");
    // Header missing, or request from another site?
    if (header !== "TuniBudget" || (origin && origin !== config.appOrigin)) {
      // Log it
      audit(req, "csrf_blocked", { level: "warn", details: { origin: origin || null } });
      // Refuse with 403
      return sendError(res, "FORBIDDEN", "This request was blocked for your safety. Reload the page and try again.");
    }
    // Everything is fine: continue
    next();
  };
}

/**
 * NoSQL injection guard. MongoDB queries are built only from validated plain values (the
 * equivalent of parameterized SQL queries), and as a second barrier any key that looks like a
 * MongoDB operator ($gt, $where…), a dotted path, or a prototype key is refused outright.
 */
// Keys that are not allowed: $ . [ ] or prototype names
const FORBIDDEN_KEY = /[$.[\]]|^(__proto__|constructor|prototype)$/;
// Looks inside a value for a forbidden key
function findForbiddenKey(value, depth = 0) {
  // Too deeply nested: treat as forbidden
  if (depth > 6) return "too deep";
  // For an array...
  if (Array.isArray(value)) {
    // ...check each item
    for (const item of value) {
      // Look inside the item
      const found = findForbiddenKey(item, depth + 1);
      // Found one: return it
      if (found) return found;
    }
    // Nothing found
    return null;
  }
  // For an object...
  if (value && typeof value === "object") {
    // ...check each key
    for (const key of Object.keys(value)) {
      // Forbidden key: return it
      if (FORBIDDEN_KEY.test(key)) return key;
      // Look inside its value
      const found = findForbiddenKey(value[key], depth + 1);
      // Found one: return it
      if (found) return found;
    }
  }
  // Nothing found
  return null;
}

// Blocks NoSQL injection
export function injectionGuard(req, res, next) {
  // Check the body, the URL query and the URL params
  const key = findForbiddenKey(req.body) || findForbiddenKey(req.query) || findForbiddenKey(req.params);
  // A forbidden key was found
  if (key) {
    // Log it
    audit(req, "injection_blocked", { level: "warn", details: { key: String(key).slice(0, 40) } });
    // Refuse with 400
    return sendError(res, "INVALID_REQUEST", "The request contains forbidden characters.");
  }
  // Clean: continue
  next();
}

/** Loads the logged-in user from the session cookie. */
// Lets only logged-in users through
export async function requireAuth(req, res, next) {
  // Find the session from the cookie
  const session = await readSession(req);
  // No session: 401
  if (!session) return sendError(res, "UNAUTHENTICATED", "Your session has ended. Please log in again.");
  // Load the user, without the password hash
  const user = await collections.users.findOne({ _id: session.userId }, { projection: { passwordHash: 0 } });
  // User deleted or disabled: 401
  if (!user || user.disabled) return sendError(res, "UNAUTHENTICATED", "Your session has ended. Please log in again.");
  // Keep the session on the request
  req.session = session;
  // Premium is read from the subscriptions collection on every request (never from the browser).
  // Read the Premium state from the database
  const state = await subscriptionState(user._id);
  // Save the user (with isPremium) for the routes
  req.user = { ...user, isPremium: state.isPremium };
  // Save the subscription too
  req.subscription = state.subscription;
  // Continue to the route
  next();
}

/**
 * Premium routes. Access is read from the subscriptions collection on every request, so an
 * expired, cancelled (past its end date) or suspended subscription loses premium at once, even
 * if the browser still shows the premium buttons.
 */
// Lets only Premium users (and admins) through
export async function requirePremium(req, res, next) {
  // Read the Premium state again from the database
  const state = await subscriptionState(req.user._id);
  // Admins have every Premium feature without a subscription.
  // Not Premium and not admin?
  if (!state.isPremium && req.user.role !== "admin") {
    // Log it
    audit(req, "premium_denied", { level: "warn" });
    // Refuse with 403
    return sendError(res, "PREMIUM_REQUIRED", "This feature needs an active Premium subscription.");
  }
  // Save the subscription
  req.subscription = state.subscription;
  // Continue
  next();
}

/**
 * Admin routes. The role is read from the database on every request (never from the browser).
 * Non-admins get a 404, so they cannot even learn that the route exists. An optional IP
 * allowlist (ADMIN_IP_ALLOWLIST) adds a network barrier.
 */
// Lets only admins through
export function requireAdmin(config) {
  // The middleware itself
  return (req, res, next) => {
    // IP allowed? (any IP if the list is empty)
    const ipAllowed = config.adminIpAllowlist.length === 0 || config.adminIpAllowlist.includes(req.ip);
    // Not logged in, not admin, or IP not allowed?
    if (!req.user || req.user.role !== "admin" || !ipAllowed) {
      // Log it
      audit(req, "admin_denied", { level: "warn", details: { ipAllowed } });
      // Answer 404 to hide that the route exists
      return sendError(res, "NOT_FOUND", "Not found.");
    }
    // Log the admin access
    audit(req, "admin_access", { level: "info" });
    // Continue
    next();
  };
}
