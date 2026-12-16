// Rate limiting per IP address. Limits are kept in memory: with several server instances, plug a
// shared store into express-rate-limit (for example rate-limit-mongo or a Redis store).
// The express-rate-limit library
import { rateLimit } from "express-rate-limit";
// audit writes to the security log
import { audit } from "./audit.js";

// Creates a limiter with our settings
function limiter({ name, windowMinutes, limit, message, skipSuccessfulRequests = false }) {
  // Build the limiter
  return rateLimit({
    // Time window in ms
    windowMs: windowMinutes * 60 * 1000,
    // Max requests in that window
    limit,
    // Send standard RateLimit headers
    standardHeaders: "draft-7",
    // Do not send the old X-RateLimit headers
    legacyHeaders: false,
    // If true, only failed requests count
    skipSuccessfulRequests,
    // What to do when the limit is reached
    handler: (req, res) => {
      // Write it in the security log
      audit(req, "rate_limited", { level: "warn", details: { limiter: name } });
      // Answer 429 Too Many Requests
      res.status(429).json({ error: { code: "RATE_LIMITED", message } });
    },
  });
}

/** Every API call: generous, it only stops floods and scrapers. */
// Limit for every API call
export const apiLimiter = limiter({
  // Name in the logs
  name: "api",
  // Window of 15 minutes
  windowMinutes: 15,
  // 900 requests
  limit: 900,
  // Message shown to the user
  message: "Too many requests. Please wait a few minutes and try again.",
});

/** Log in: only failed attempts count. Stops password guessing from one IP. */
// Limit for log in
export const loginLimiter = limiter({
  // Name in the logs
  name: "login",
  // Window of 15 minutes
  windowMinutes: 15,
  // 10 attempts
  limit: 10,
  // Only failed logins count
  skipSuccessfulRequests: true,
  // Message shown to the user
  message: "Too many failed log-in attempts. Please wait 15 minutes and try again.",
});

/** Account creation. */
// Limit for sign-up
export const registerLimiter = limiter({
  // Name in the logs
  name: "register",
  // Window of 1 hour
  windowMinutes: 60,
  // 5 sign-ups
  limit: 5,
  // Message shown to the user
  message: "Too many accounts created from this network. Please try again later.",
});

/** Password reset emails and reset attempts. */
// Limit for password resets
export const resetLimiter = limiter({
  // Name in the logs
  name: "password-reset",
  // Window of 1 hour
  windowMinutes: 60,
  // 5 requests
  limit: 5,
  // Message shown to the user
  message: "Too many password reset requests. Please try again in an hour.",
});

/** Money movements: no legitimate user makes 30 transfers a minute. */
// Limit for money operations
export const moneyLimiter = limiter({
  // Name in the logs
  name: "money",
  // Window of 1 minute
  windowMinutes: 1,
  // 30 operations
  limit: 30,
  // Message shown to the user
  message: "Too many operations in a short time. Please wait a minute.",
});
