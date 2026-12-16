// Register, log in, log out, current user, and password reset.
// Express: the web framework
import express from "express";
// Access to the MongoDB tables
import { collections } from "../db.js";
// Error with a code
import { ApiError } from "../errors.js";
// Sends the reset email
import { sendPasswordResetEmail } from "../mailer.js";
// Writes to the security log
import { audit } from "../security/audit.js";
// Password tools: hash, check, upgrade, fake check
import { burnTime, hashPassword, needsRehash, verifyPassword } from "../security/password.js";
// Rate limits for login, sign-up and reset
import { loginLimiter, registerLimiter, resetLimiter } from "../security/rateLimits.js";
// Session tools: start, end, end everywhere
import { endAllSessions, endSession, startSession } from "../security/sessions.js";
// Middleware that needs a logged-in user
import { requireAuth } from "../security/middleware.js";
// Token tools: ids, random tokens, SHA-256
import { newId, randomToken, sha256 } from "../security/tokens.js";
// Tells if the user is Premium
import { subscriptionState } from "../subscriptions.js";
// Input checks
import * as v from "../validate.js";
// Plan helpers
import { perksOf, planOf } from "../plans.js";

// 5 failed logins lock the email
const MAX_FAILURES = 5;
// Lock lasts 15 minutes
const LOCK_MINUTES = 15;

// The role sent to the browser is a display value derived from the database on every call:
// admins keep the admin role, a user with an active subscription is "premium", the others "user".
// `plan` and `perks` say what the user may do (free-plan limits, see server/plans.js); admins
// have every Premium feature without a subscription.
// Builds the user object sent to the browser
export async function publicUser(user) {
  // Read the Premium state from the database
  const state = await subscriptionState(user._id);
  // Real role: admin or user
  const baseRole = user.role === "admin" ? "admin" : "user";
  // User with the Premium flag added
  const withState = { ...user, isPremium: state.isPremium };
  // Return only safe fields (no password hash)
  return {
    // User id
    _id: user._id,
    // Full name
    fullName: user.fullName,
    // Email
    email: user.email,
    // Display role: admin, premium or user
    role: baseRole === "admin" ? "admin" : state.isPremium ? "premium" : "user",
    // Real role
    baseRole,
    // Premium or not
    isPremium: state.isPremium,
    // Subscription details
    subscription: state.subscription,
    plan: planOf(withState), // "free" or "premium"
    // What the plan allows
    perks: perksOf(withState),
  };
}

// Failed logins are counted per email (even for emails that do not exist, so the lock does not
// reveal which emails are registered). After 5 failures the email is locked for 15 minutes.
// Returns the lock end date if this email is locked, else null
async function lockedUntil(mail) {
  // Find the counter for this email (stored as a SHA-256)
  const entry = await collections.loginThrottle.findOne({ _id: sha256(mail) });
  // Locked and the lock is not over yet?
  return entry && entry.lockedUntil && entry.lockedUntil > new Date() ? entry.lockedUntil : null;
}

// Counts a failed login and locks the email after 5
async function recordFailure(req, mail, userId) {
  // Current date
  const now = new Date();
  // Add 1 to the failure counter (create it if missing)
  const entry = await collections.loginThrottle.findOneAndUpdate(
    // Counter id: SHA-256 of the email
    { _id: sha256(mail) },
    // +1 failure; the counter is deleted after 24 h
    { $inc: { failures: 1 }, $set: { expiresAt: new Date(now.getTime() + 24 * 3600 * 1000) } },
    // Create if missing; return the new value
    { upsert: true, returnDocument: "after" }
  );
  // Log the failed login
  await audit(req, "login_failed", { level: "warn", userId, details: { failures: entry.failures } });
  // 5 failures reached?
  if (entry.failures >= MAX_FAILURES) {
    // Lock the email
    await collections.loginThrottle.updateOne(
      // Same counter
      { _id: sha256(mail) },
      // Reset the counter and lock for 15 minutes
      { $set: { failures: 0, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60 * 1000) } }
    );
    // Log the lock
    await audit(req, "account_locked", { level: "warn", userId, details: { minutes: LOCK_MINUTES } });
  }
}

// Builds the router for /api/auth
export function authRoutes(config) {
  // Creates an empty router
  const router = express.Router();

  // POST /api/auth/register: create an account
  router.post("/register", registerLimiter, async (req, res) => {
    // Accept only these 3 fields
    const body = v.onlyFields(req.body, ["fullName", "email", "password"]);
    // Check the full name
    const fullName = v.text(body.fullName, { min: 2, max: 80, message: "Enter your full name (2 to 80 characters)." });
    // Check the email
    const mail = v.email(body.email);
    // Check the password rules
    const password = v.newPassword(body.password, { email: mail });

    // Current date
    const now = new Date();
    // The new user document
    const user = {
      // New id like "usr_..."
      _id: newId("usr"),
      // Full name
      fullName,
      // Email
      email: mail,
      // Hashed password (never the real one)
      passwordHash: await hashPassword(password),
      role: "user", // never taken from the request: admins are made with `npm run make-admin`
      // Created on
      createdAt: now,
      // Password set on
      passwordChangedAt: now,
      lastLoginAt: now, // registering logs the new user in
    };
    // Try to save the user
    try {
      // Insert in MongoDB
      await collections.users.insertOne(user);
    // Insert failed
    } catch (err) {
      // Error 11000 = email already used (unique index)
      if (err.code === 11000) throw new ApiError("EMAIL_TAKEN", "An account with this email already exists.");
      // Other error: pass it on
      throw err;
    }
    // Create a first checking account at 0
    await collections.accounts.insertOne({
      // New id
      _id: newId("acc"),
      // Owner
      userId: user._id,
      // Name
      name: "Checking account",
      // Type
      type: "checking",
      // Opening balance
      openingBalance: 0,
      // Current balance
      balance: 0,
      // Currency
      currency: "TND",
      // Open
      status: "active",
      // Not closed
      closedAt: null,
      // Created on
      createdAt: now,
    });
    // Log the sign-up
    await audit(req, "user_registered", { userId: user._id });
    // Log the user in (cookie)
    await startSession(req, res, user);
    // Send 201 with the user
    res.status(201).json({ user: await publicUser(user) });
  });

  // POST /api/auth/login: log in
  router.post("/login", loginLimiter, async (req, res) => {
    // Accept only email and password
    const body = v.onlyFields(req.body, ["email", "password"]);
    // Check the password type and size
    const password = v.loginPassword(body.password);
    // Will hold the clean email
    let mail;
    // Try to check the email
    try {
      // Clean email
      mail = v.email(body.email);
    // Bad email
    } catch {
      // Same error as a wrong password (reveals nothing)
      throw new ApiError("INVALID_CREDENTIALS", "Incorrect email or password.");
    }

    // Is this email locked?
    const until = await lockedUntil(mail);
    // Yes
    if (until) {
      // Log it
      await audit(req, "login_failed", { level: "warn", details: { reason: "locked" } });
      // Minutes left on the lock
      const minutes = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60000));
      // Refuse with 429
      throw new ApiError("ACCOUNT_LOCKED", `Too many failed attempts. Try again in ${minutes} minute${minutes > 1 ? "s" : ""}.`);
    }

    // Find the user by email
    const user = await collections.users.findOne({ email: mail });
    // Check the password; if no user, waste the same time and fail
    const ok = user && !user.disabled ? await verifyPassword(password, user.passwordHash) : (await burnTime(password), false);
    // Wrong email or password
    if (!ok) {
      // Count the failure
      await recordFailure(req, mail, user ? user._id : null);
      // Refuse with 401 (same message in every case)
      throw new ApiError("INVALID_CREDENTIALS", "Incorrect email or password.");
    }

    // Login worked: clear the failure counter
    await collections.loginThrottle.deleteOne({ _id: sha256(mail) });
    // Hash made with old settings?
    if (needsRehash(user.passwordHash)) {
      // Re-hash with today's settings
      await collections.users.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(password) } });
    }
    // Save the login date
    await collections.users.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
    // Start a new session (cookie)
    await startSession(req, res, user);
    // Log the login
    await audit(req, "login_succeeded", { userId: user._id });
    // Send the user
    res.json({ user: await publicUser(user) });
  });

  // POST /api/auth/logout: log out
  router.post("/logout", async (req, res) => {
    // Delete the session and clear the cookie
    await endSession(req, res);
    // Send 204 No Content
    res.status(204).end();
  });

  // GET /api/auth/me: who is logged in (needs a session)
  router.get("/me", requireAuth, async (req, res) => {
    // Send the current user
    res.json({ user: await publicUser(req.user) });
  });

  // Step 1: ask for a link. The answer is always the same, so nobody can test which emails exist.
  // POST /api/auth/password-reset/request: ask for a reset link
  router.post("/password-reset/request", resetLimiter, async (req, res) => {
    // Accept only the email
    const body = v.onlyFields(req.body, ["email"]);
    // Check the email
    const mail = v.email(body.email);
    // Find the user
    const user = await collections.users.findOne({ email: mail });
    // User exists and is not disabled
    if (user && !user.disabled) {
      // Random token for the link
      const token = randomToken(32);
      // Current date
      const now = new Date();
      await collections.passwordResets.deleteMany({ userId: user._id }); // only the newest link works
      // Save the reset request
      await collections.passwordResets.insertOne({
        _id: sha256(token), // only the fingerprint is stored
        // For this user
        userId: user._id,
        // Created on
        createdAt: now,
        // Expires in 15 minutes
        expiresAt: new Date(now.getTime() + config.resetTokenMinutes * 60 * 1000),
        // Not used yet
        usedAt: null,
        // IP of the request
        ip: req.ip,
      });
      // Send the email
      await sendPasswordResetEmail({
        // To the user's email
        to: user.email,
        // With their name
        fullName: user.fullName,
        // The link with the token
        link: `${config.appUrl}/?reset=${token}`,
        // How long it works
        minutes: config.resetTokenMinutes,
      });
      // Log the request
      await audit(req, "password_reset_requested", { userId: user._id });
    // Unknown email
    } else {
      // Log it, but send nothing
      await audit(req, "password_reset_requested", { details: { unknownEmail: true } });
    }
    // Same answer in every case (nobody can test which emails exist)
    res.json({ message: "If an account exists for this email, a reset link is on its way. It expires in " + config.resetTokenMinutes + " minutes." });
  });

  // Step 2: use the link. It works once, before it expires, then every session of the user is closed.
  // POST /api/auth/password-reset/confirm: set the new password
  router.post("/password-reset/confirm", resetLimiter, async (req, res) => {
    // Accept only token and password
    const body = v.onlyFields(req.body, ["token", "password"]);
    // Check the token shape
    const token = v.token(body.token);
    const password = v.newPassword(body.password); // checked first, so a weak password does not burn the link
    // Current date
    const now = new Date();
    // Atomic "check and mark used": two clicks on the same link cannot both succeed.
    // Find the link and mark it used, in one atomic write
    const reset = await collections.passwordResets.findOneAndUpdate(
      // This token, not used, not expired
      { _id: sha256(token), usedAt: null, expiresAt: { $gt: now } },
      // Mark it used now
      { $set: { usedAt: now } }
    );
    // Not found: invalid, used or expired
    if (!reset) {
      // Log it
      await audit(req, "reset_link_invalid", { level: "warn" });
      // Refuse
      throw new ApiError("RESET_LINK_INVALID", "This reset link is invalid or has expired. Ask for a new one.");
    }
    // Load the user of this link
    const user = await collections.users.findOne({ _id: reset.userId });
    // User deleted: refuse
    if (!user) throw new ApiError("RESET_LINK_INVALID", "This reset link is invalid or has expired. Ask for a new one.");

    // Save the new password
    await collections.users.updateOne(
      // For this user
      { _id: user._id },
      // New hash and change date
      { $set: { passwordHash: await hashPassword(password), passwordChangedAt: now } }
    );
    // Delete all reset links of this user
    await collections.passwordResets.deleteMany({ userId: user._id });
    // Remove any login lock
    await collections.loginThrottle.deleteOne({ _id: sha256(user.email) });
    // Log the user out on every device
    const closed = await endAllSessions(user._id);
    // Log the reset
    await audit(req, "password_reset_completed", { userId: user._id, details: { sessionsClosed: closed } });
    // Confirm the change
    res.json({ message: "Your password has been changed. Log in with your new password." });
  });

  // Give the router to app.js
  return router;
}
