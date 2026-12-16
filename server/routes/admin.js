// Admin routes: security monitoring and user support. Mounted behind requireAuth + requireAdmin,
// so they need a logged-in admin (role read from the database) and, optionally, an allowed IP.
// Every admin action is written to the security log. Admins never see password hashes.
// Express: the web framework
import express from "express";
// Access to the MongoDB tables
import { collections } from "../db.js";
// Error with a code
import { ApiError } from "../errors.js";
// Writes to the security log
import { audit } from "../security/audit.js";
// Logs a user out everywhere
import { endAllSessions } from "../security/sessions.js";
// Id and SHA-256 helpers
import { newId, sha256 } from "../security/tokens.js";
// Input checks
import * as v from "../validate.js";
// Tells free or premium
import { planOf } from "../plans.js";
// Shape of a promo code
import { CODE_PATTERN } from "../offers.js";
// Subscription helpers:
import {
  // Statuses that give Premium
  ACTIVE_STATUSES,
  // Status words that mean paid
  PAID_STATUSES as PAID,
  // Adds days to a date
  addDays,
  // Marks old subscriptions as expired
  expireDueSubscriptions,
  // Payment fields for the browser
  publicPayment,
  // Plan fields for the browser
  publicPlan,
  // Subscription fields for the browser
  publicSubscription,
  // Checks plan form fields
  validatePlanInput,
} from "../subscriptions.js";

// Offer fields an admin sees
function publicAdminOffer(o) {
  // Return a clean object
  return {
    // Offer id
    _id: o._id,
    // Name
    name: o.name,
    // Promo code (or null)
    code: o.code,
    // Discount in %
    percentOff: o.percentOff,
    // monthly and/or yearly
    intervals: o.intervals,
    // Start date
    startsAt: o.startsAt,
    // End date
    endsAt: o.endsAt,
    // Max uses
    maxUses: o.maxUses,
    // Uses so far
    uses: o.uses,
    // On or paused
    active: o.active,
    // Target user's email
    target: o.targetEmail || null,
    // Created on
    createdAt: o.createdAt,
  };
}

// Allowed log levels
const LEVELS = ["info", "warn", "alert"];

// Builds the router for /api/admin (admins only)
export function adminRoutes() {
  // Creates an empty router
  const router = express.Router();

  // Counts of security events over the last 24 hours, and the latest alerts.
  // GET /security-summary: last 24 h of security events
  router.get("/security-summary", async (req, res) => {
    // 24 hours ago
    const since = new Date(Date.now() - 24 * 3600 * 1000);
    // Load at the same time:
    const [byEvent, alerts, activeSessions] = await Promise.all([
      // Count events by type since then
      collections.auditLogs.aggregate([{ $match: { at: { $gte: since } } }, { $group: { _id: "$event", count: { $sum: 1 } } }, { $sort: { count: -1 } }]).toArray(),
      // The last 20 alerts
      collections.auditLogs.find({ level: "alert" }).sort({ at: -1 }).limit(20).toArray(),
      // Number of active sessions
      collections.sessions.countDocuments({ expiresAt: { $gt: new Date() } }),
    ]);
    // Send the summary
    res.json({ since, events: byEvent.map((e) => ({ event: e._id, count: e.count })), alerts, activeSessions });
  });

  // GET /audit-logs: security log with filters
  router.get("/audit-logs", async (req, res) => {
    // Filter
    const filter = {};
    // Filter by level
    if (req.query.level) filter.level = v.oneOf(req.query.level, LEVELS, "Unknown level.");
    // Filter by event name
    if (req.query.event) {
      // Wrong shape: refuse
      if (typeof req.query.event !== "string" || !/^[a-z_]{3,40}$/.test(req.query.event)) throw new ApiError("VALIDATION_ERROR", "Unknown event.");
      // Use it
      filter.event = req.query.event;
    }
    // Page number
    const page = v.intParam(req.query.page, { fallback: 1, min: 1, max: 10000 });
    // Lines per page (max 200)
    const limit = v.intParam(req.query.limit, { fallback: 50, min: 1, max: 200 });
    // Load the page, newest first
    const items = await collections.auditLogs.find(filter).sort({ at: -1 }).skip((page - 1) * limit).limit(limit).toArray();
    // Send it
    res.json({ items, page, limit });
  });

  // GET /users: all users with their payments and plan
  router.get("/users", async (req, res) => {
    // Load users
    const users = await collections.users
      // Never the password hash
      .find({}, { projection: { passwordHash: 0 } })
      // Newest first
      .sort({ createdAt: -1 })
      // Max 500
      .limit(500)
      // As an array
      .toArray();
    // Payment summary per user: how many paid / declined, total paid, last payment.
    // Payment summary per user
    const sums = await collections.payments
      // Aggregation pipeline
      .aggregate([
        {
          // Group the payments
          $group: {
            // By user
            _id: "$userId",
            // Number of paid payments
            paidCount: { $sum: { $cond: [{ $in: ["$status", PAID] }, 1, 0] } },
            // Number of declined payments
            declinedCount: { $sum: { $cond: [{ $in: ["$status", PAID] }, 0, 1] } },
            // Total paid
            paidTotal: { $sum: { $cond: [{ $in: ["$status", PAID] }, "$amount", 0] } },
            // Date of the last payment
            lastPaymentAt: { $max: "$createdAt" },
          },
        },
      ])
      // As an array
      .toArray();
    // { userId: summary }
    const byUser = Object.fromEntries(sums.map((s) => [s._id, s]));
    // Summary for users with no payment
    const none = { paidCount: 0, declinedCount: 0, paidTotal: 0, lastPaymentAt: null };
    // The running subscription of each user (Premium comes from the subscriptions collection).
    // Expire old subscriptions first
    await expireDueSubscriptions();
    // Load running subscriptions
    const running = await collections.subscriptions
      // Active or cancelled, not ended
      .find({ status: { $in: ACTIVE_STATUSES }, expiresAt: { $gt: new Date() } }, { projection: { userId: 1, expiresAt: 1, status: 1 } })
      // As an array
      .toArray();
    // { userId: subscription }
    const subByUser = Object.fromEntries(running.map((s) => [s.userId, s]));
    // Send the users
    res.json(
      // For each user
      users.map((u) => {
        // Their payment summary
        const { _id, ...billing } = byUser[u._id] || { _id: null, ...none };
        // Their running subscription
        const sub = subByUser[u._id];
        // User + plan + Premium end date + status + payments
        return { ...u, plan: planOf({ ...u, isPremium: Boolean(sub) }), premiumUntil: sub ? sub.expiresAt : null, subscriptionStatus: sub ? sub.status : null, billing };
      })
    );
  });

  // ----- Discounts and special offers -----
  // GET /offers: all offers
  router.get("/offers", async (req, res) => {
    // Load them, newest first (max 200)
    const offers = await collections.offers.find({}).sort({ createdAt: -1 }).limit(200).toArray();
    // Send them
    res.json(offers.map(publicAdminOffer));
  });

  // Creates an offer: a promo code, or an automatic discount for everyone or for one user (by email).
  // POST /offers: create a discount
  router.post("/offers", async (req, res) => {
    // Accept only these fields
    const body = v.onlyFields(req.body, ["name", "code", "percentOff", "intervals", "endsAt", "maxUses", "targetEmail"]);
    // Check the name
    const name = v.text(body.name, { min: 3, max: 50, message: "Give the offer a name (3 to 50 characters)." });
    // No code by default (automatic offer)
    let code = null;
    // A code was given?
    if (body.code !== undefined && body.code !== null && body.code !== "") {
      // Trim and uppercase
      code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
      // Wrong shape: refuse
      if (!CODE_PATTERN.test(code)) throw new ApiError("VALIDATION_ERROR", "A promo code uses 3 to 20 letters or digits, without spaces.");
    }
    // The discount
    const percentOff = body.percentOff;
    // Must be a whole number from 1 to 100
    if (!Number.isInteger(percentOff) || percentOff < 1 || percentOff > 100) {
      // Refuse
      throw new ApiError("VALIDATION_ERROR", "The discount must be a whole number from 1 to 100 %.");
    }
    // Billing periods, without duplicates
    const intervals = Array.isArray(body.intervals) ? [...new Set(body.intervals)] : [];
    // Empty or not monthly/yearly?
    if (intervals.length === 0 || intervals.some((i) => !["monthly", "yearly"].includes(i))) {
      // Refuse
      throw new ApiError("VALIDATION_ERROR", "Choose monthly, yearly or both.");
    }
    // Optional end day
    const endDay = v.optionalDay(body.endsAt);
    // End at 23:59:59 that day
    const endsAt = endDay ? new Date(endDay + "T23:59:59") : null;
    // End date in the past: refuse
    if (endsAt && endsAt < new Date()) throw new ApiError("VALIDATION_ERROR", "The end date is already past.");
    // No use limit by default
    let maxUses = null;
    // A limit was given?
    if (body.maxUses !== undefined && body.maxUses !== null && body.maxUses !== "") {
      // Must be a whole number from 1
      if (!Number.isInteger(body.maxUses) || body.maxUses < 1 || body.maxUses > 1000000) {
        // Refuse
        throw new ApiError("VALIDATION_ERROR", "The number of uses must be a whole number from 1.");
      }
      // Use it
      maxUses = body.maxUses;
    }
    // For everyone by default
    let userId = null;
    // No target email
    let targetEmail = null;
    // A target email was given?
    if (body.targetEmail) {
      // Check it
      targetEmail = v.email(body.targetEmail);
      // Find that user
      const target = await collections.users.findOne({ email: targetEmail }, { projection: { _id: 1 } });
      // No such user: refuse
      if (!target) throw new ApiError("VALIDATION_ERROR", "No user has this email.");
      // Keep the user id
      userId = target._id;
    }
    // Code already used: refuse
    if (code && (await collections.offers.findOne({ code }))) throw new ApiError("VALIDATION_ERROR", "This promo code already exists.");

    // The new offer
    const offer = {
      // New id
      _id: newId("off"),
      // Name
      name,
      // Code
      code,
      // Discount
      percentOff,
      // Billing periods
      intervals,
      // Starts now
      startsAt: new Date(),
      // End date
      endsAt,
      // Max uses
      maxUses,
      // No uses yet
      uses: 0,
      // Target user
      userId,
      // Target email
      targetEmail,
      // On
      active: true,
      // Created on
      createdAt: new Date(),
      // Created by this admin
      createdBy: req.user._id,
    };
    // Save it
    await collections.offers.insertOne(offer);
    // Log it
    await audit(req, "admin_created_offer", { level: "warn", details: { offerId: offer._id, code, percentOff, targetEmail } });
    // Send 201 with the offer
    res.status(201).json(publicAdminOffer(offer));
  });

  // Pauses or restarts an offer.
  // POST /offers/:offerId/active: pause or restart an offer
  router.post("/offers/:offerId/active", async (req, res) => {
    // Check the offer id
    const offerId = v.id(req.params.offerId, { prefix: "off", code: "NOT_FOUND", message: "This offer does not exist." });
    // Accept only active
    const body = v.onlyFields(req.body, ["active"]);
    // true or false
    const active = v.bool(body.active);
    // Save the new state
    const offer = await collections.offers.findOneAndUpdate({ _id: offerId }, { $set: { active } }, { returnDocument: "after" });
    // Not found: 404
    if (!offer) throw new ApiError("NOT_FOUND", "This offer does not exist.");
    // Log it
    await audit(req, active ? "admin_started_offer" : "admin_paused_offer", { level: "warn", details: { offerId } });
    // Send the offer
    res.json(publicAdminOffer(offer));
  });

  // Every payment (paid and declined), newest first, with the payer's name and email.
  // GET /payments: last payments of all users
  router.get("/payments", async (req, res) => {
    // Load the last 200 payments
    const payments = await collections.payments.find({}).sort({ createdAt: -1 }).limit(200).toArray();
    // Ids of their users (no duplicates)
    const ids = [...new Set(payments.map((p) => p.userId))];
    // Load those users' names and emails
    const users = await collections.users.find({ _id: { $in: ids } }, { projection: { fullName: 1, email: 1 } }).toArray();
    // { userId: user }
    const byId = Object.fromEntries(users.map((u) => [u._id, u]));
    // Total paid in these payments
    const paidTotal = payments.filter((p) => PAID.includes(p.status) && Number.isSafeInteger(p.amount)).reduce((sum, p) => sum + p.amount, 0);
    // Send them
    res.json({
      // Total
      paidTotal,
      // Each payment with its user
      items: payments.map((p) => ({ ...publicPayment(p), userId: p.userId, user: byId[p.userId] ? { fullName: byId[p.userId].fullName, email: byId[p.userId].email } : null })),
    });
  });

  // Logs a user out of every device (for example after a suspected account takeover).
  // POST /users/:userId/revoke-sessions: log a user out everywhere
  router.post("/users/:userId/revoke-sessions", async (req, res) => {
    // Check the user id
    const userId = v.id(req.params.userId, { prefix: "usr", code: "NOT_FOUND", message: "This user does not exist." });
    // Delete all their sessions
    const closed = await endAllSessions(userId);
    // Log it
    await audit(req, "admin_revoked_sessions", { level: "warn", details: { targetUserId: userId, sessionsClosed: closed } });
    // Send how many were closed
    res.json({ sessionsClosed: closed });
  });

  // Blocks or unblocks a user. A disabled user cannot log in and all their sessions end.
  // POST /users/:userId/disable: disable or enable a user
  router.post("/users/:userId/disable", async (req, res) => {
    // Check the user id
    const userId = v.id(req.params.userId, { prefix: "usr", code: "NOT_FOUND", message: "This user does not exist." });
    // Accept only disabled
    const body = v.onlyFields(req.body, ["disabled"]);
    // true or false
    const disabled = v.bool(body.disabled);
    // An admin cannot disable himself
    if (userId === req.user._id) throw new ApiError("VALIDATION_ERROR", "You cannot disable your own account.");
    // Save it
    const result = await collections.users.updateOne({ _id: userId }, { $set: { disabled } });
    // User not found: 404
    if (result.matchedCount === 0) throw new ApiError("NOT_FOUND", "This user does not exist.");
    // Disabled: log them out everywhere
    if (disabled) await endAllSessions(userId);
    // Log it
    await audit(req, disabled ? "admin_disabled_user" : "admin_enabled_user", { level: "warn", details: { targetUserId: userId } });
    // Confirm
    res.json({ _id: userId, disabled });
  });

  // Lifts a login lock (5 failed attempts) for one email.
  // POST /unlock-login: remove a login lock
  router.post("/unlock-login", async (req, res) => {
    // Accept only email
    const body = v.onlyFields(req.body, ["email"]);
    // Check the email
    const mail = v.email(body.email);
    // Delete its failure counter
    await collections.loginThrottle.deleteOne({ _id: sha256(mail) });
    // Log it
    await audit(req, "admin_unlocked_login", { level: "warn" });
    // Confirm
    res.json({ unlocked: true });
  });

  // ---------- subscription statistics and management ----------

  // GET /subscriptions/stats: subscription numbers
  router.get("/subscriptions/stats", async (req, res) => {
    // Expire old subscriptions first
    await expireDueSubscriptions();
    // Now
    const now = new Date();
    // In 7 days
    const soon = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
    // 30 days ago
    const monthAgo = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
    // Filter for subscriptions giving Premium now
    const activeFilter = { status: { $in: ACTIVE_STATUSES }, expiresAt: { $gt: now } };

    // Run many counts at the same time:
    const [totalUsers, admins, premiumUserIds, active, cancelled, suspended, expired, expiringSoon, revenue, recentRevenue, byPlan] =
      await Promise.all([
        // All users
        collections.users.countDocuments(),
        // Admins
        collections.users.countDocuments({ role: "admin" }),
        // Users with Premium now
        collections.subscriptions.distinct("userId", activeFilter),
        // Active subscriptions
        collections.subscriptions.countDocuments(activeFilter),
        // Cancelled but still running
        collections.subscriptions.countDocuments({ status: "cancelled", expiresAt: { $gt: now } }),
        // Suspended
        collections.subscriptions.countDocuments({ status: "suspended" }),
        // Expired
        collections.subscriptions.countDocuments({ status: "expired" }),
        // Ending in the next 7 days
        collections.subscriptions.countDocuments({ status: { $in: ACTIVE_STATUSES }, expiresAt: { $gt: now, $lte: soon } }),
        // Total money paid
        collections.payments.aggregate([{ $match: { status: { $in: PAID } } }, { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } }]).toArray(),
        // Money paid in the last 30 days
        collections.payments.aggregate([{ $match: { status: { $in: PAID }, paidAt: { $gte: monthAgo } } }, { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } }]).toArray(),
        // Money paid per plan
        collections.payments
          .aggregate([
            // Only paid payments
            { $match: { status: { $in: PAID } } },
            // Group by plan: total and count
            { $group: { _id: "$planId", total: { $sum: "$amount" }, count: { $sum: 1 } } },
            // Biggest first
            { $sort: { total: -1 } },
          ])
          // As an array
          .toArray(),
      ]);

    // Load all plans
    const plans = await collections.subscriptionPlans.find({}).toArray();
    // { planId: name }
    const planNames = Object.fromEntries(plans.map((plan) => [plan._id, plan.name]));
    // Load the last paid payments
    const recentPayments = await collections.payments.find({ status: { $in: PAID } }).sort({ paidAt: -1 }).limit(10).toArray();
    // Their users (no duplicates)
    const userIds = [...new Set(recentPayments.map((payment) => payment.userId))];
    // Load those users' names and emails
    const users = await collections.users.find({ _id: { $in: userIds } }, { projection: { fullName: 1, email: 1 } }).toArray();
    // { userId: user }
    const userNames = Object.fromEntries(users.map((user) => [user._id, user]));

    // Send the stats
    res.json({
      // User counts
      users: { total: totalUsers, admins, premium: premiumUserIds.length, free: totalUsers - admins - premiumUserIds.length },
      // Subscription counts
      subscriptions: { active, cancelled, suspended, expired, expiringSoon },
      // Money
      revenue: {
        // Total paid
        total: (revenue[0] && revenue[0].total) || 0,
        // Number of payments
        payments: (revenue[0] && revenue[0].count) || 0,
        // Paid in the last 30 days
        last30Days: (recentRevenue[0] && recentRevenue[0].total) || 0,
        // Payments in the last 30 days
        last30DaysPayments: (recentRevenue[0] && recentRevenue[0].count) || 0,
        // Money per plan
        byPlan: byPlan.map((row) => ({ planId: row._id, planName: planNames[row._id] || row._id, total: row.total, count: row.count })),
      },
      // Recent payments
      recentPayments: recentPayments.map((payment) => ({
        // Id
        _id: payment._id,
        // Amount
        amount: payment.amount,
        // Currency
        currency: payment.currency,
        // Plan id
        planId: payment.planId,
        // Plan name
        planName: planNames[payment.planId] || payment.planId,
        // Simulated?
        testMode: Boolean(payment.testMode),
        // Paid on
        paidAt: payment.paidAt,
        // Who paid
        user: userNames[payment.userId] || { fullName: "Unknown", email: "" },
      })),
    });
  });

  // GET /subscriptions: list subscriptions
  router.get("/subscriptions", async (req, res) => {
    // Expire old subscriptions first
    await expireDueSubscriptions();
    // Optional status filter
    const status = req.query.status ? v.oneOf(req.query.status, ["active", "cancelled", "suspended", "expired"], "Unknown status.") : "";
    // Page number
    const page = v.intParam(req.query.page, { fallback: 1, min: 1, max: 10000 });
    // Lines per page (max 200)
    const limit = v.intParam(req.query.limit, { fallback: 100, min: 1, max: 200 });
    // Filter on status if given
    const filter = status ? { status } : {};
    // Count them
    const total = await collections.subscriptions.countDocuments(filter);
    // Load one page
    const subscriptions = await collections.subscriptions
      // Matching ones
      .find(filter)
      // Newest first
      .sort({ createdAt: -1 })
      // Skip previous pages
      .skip((page - 1) * limit)
      // Take one page
      .limit(limit)
      // As an array
      .toArray();
    // Their users (no duplicates)
    const userIds = [...new Set(subscriptions.map((subscription) => subscription.userId))];
    // Their plans (no duplicates)
    const planIds = [...new Set(subscriptions.map((subscription) => subscription.planId))];
    // Load at the same time:
    const [users, plans] = await Promise.all([
      // Users' names, emails and roles
      collections.users.find({ _id: { $in: userIds } }, { projection: { fullName: 1, email: 1, role: 1 } }).toArray(),
      // Plans
      collections.subscriptionPlans.find({ _id: { $in: planIds } }).toArray(),
    ]);
    // { userId: user }
    const userById = Object.fromEntries(users.map((user) => [user._id, user]));
    // { planId: plan }
    const planById = Object.fromEntries(plans.map((plan) => [plan._id, plan]));
    // Send the list
    res.json({
      // Each subscription
      items: subscriptions.map((subscription) => ({
        // Subscription fields with its plan
        ...publicSubscription(subscription, planById[subscription.planId]),
        // Its user
        user: userById[subscription.userId] || { fullName: "Unknown", email: "", role: "user" },
      })),
      // Total
      total,
      // Page
      page,
      // Lines per page
      limit,
    });
  });

  // POST /subscriptions/:id/suspend: suspend a subscription
  router.post("/subscriptions/:subscriptionId/suspend", async (req, res) => {
    // Check the id
    const subscriptionId = v.id(req.params.subscriptionId, { prefix: "sub", code: "SUBSCRIPTION_NOT_FOUND", message: "This subscription does not exist." });
    // Now
    const now = new Date();
    // Mark it suspended
    const subscription = await collections.subscriptions.findOneAndUpdate(
      // This subscription
      { _id: subscriptionId },
      // Status and dates
      { $set: { status: "suspended", suspendedAt: now, updatedAt: now } },
      // Return it after
      { returnDocument: "after" }
    );
    // Not found: 404
    if (!subscription) throw new ApiError("SUBSCRIPTION_NOT_FOUND", "This subscription does not exist.");
    // Add a history event
    await collections.subscriptionEvents.insertOne({
      // Id
      _id: newId("sev"),
      // User
      userId: subscription.userId,
      // Subscription
      subscriptionId,
      // Type
      type: "admin_suspended",
      // Date
      at: now,
      // Done by this admin
      actorId: req.user._id,
      // Plan
      details: { planId: subscription.planId },
    });
    // Log it
    await audit(req, "admin_suspended_subscription", { level: "warn", details: { targetUserId: subscription.userId } });
    // Send it
    res.json(publicSubscription(subscription));
  });

  // POST /subscriptions/:id/activate: reactivate a subscription
  router.post("/subscriptions/:subscriptionId/activate", async (req, res) => {
    // Check the id
    const subscriptionId = v.id(req.params.subscriptionId, { prefix: "sub", code: "SUBSCRIPTION_NOT_FOUND", message: "This subscription does not exist." });
    // Load it
    const subscription = await collections.subscriptions.findOne({ _id: subscriptionId });
    // Not found: 404
    if (!subscription) throw new ApiError("SUBSCRIPTION_NOT_FOUND", "This subscription does not exist.");
    // Load its plan
    const plan = await collections.subscriptionPlans.findOne({ _id: subscription.planId });
    // Now
    const now = new Date();
    // Keep the end date if still in the future, else give a new period
    const expiresAt = subscription.expiresAt > now ? subscription.expiresAt : addDays(now, plan ? plan.days : subscription.days || 30);
    // Save it
    const updated = await collections.subscriptions.findOneAndUpdate(
      // This subscription
      { _id: subscriptionId },
      // Active again
      { $set: { status: "active", expiresAt, autoRenew: true, cancelledAt: null, suspendedAt: null, updatedAt: now } },
      // Return it after
      { returnDocument: "after" }
    );
    // Add a history event
    await collections.subscriptionEvents.insertOne({
      // Id
      _id: newId("sev"),
      // User
      userId: subscription.userId,
      // Subscription
      subscriptionId,
      // Type
      type: "admin_activated",
      // Date
      at: now,
      // Done by this admin
      actorId: req.user._id,
      // Plan and end date
      details: { planId: subscription.planId, expiresAt },
    });
    // Log it
    await audit(req, "admin_activated_subscription", { level: "warn", details: { targetUserId: subscription.userId } });
    // Send it
    res.json(publicSubscription(updated, plan));
  });

  // POST /subscriptions/:id/deactivate: end a subscription now
  router.post("/subscriptions/:subscriptionId/deactivate", async (req, res) => {
    // Check the id
    const subscriptionId = v.id(req.params.subscriptionId, { prefix: "sub", code: "SUBSCRIPTION_NOT_FOUND", message: "This subscription does not exist." });
    // Now
    const now = new Date();
    // Save it
    const subscription = await collections.subscriptions.findOneAndUpdate(
      // This subscription
      { _id: subscriptionId },
      // Expired now, no renewal
      { $set: { status: "expired", expiresAt: now, autoRenew: false, updatedAt: now } },
      // Return it after
      { returnDocument: "after" }
    );
    // Not found: 404
    if (!subscription) throw new ApiError("SUBSCRIPTION_NOT_FOUND", "This subscription does not exist.");
    // Add a history event
    await collections.subscriptionEvents.insertOne({
      // Id
      _id: newId("sev"),
      // User
      userId: subscription.userId,
      // Subscription
      subscriptionId,
      // Type
      type: "admin_deactivated",
      // Date
      at: now,
      // Done by this admin
      actorId: req.user._id,
      // Plan
      details: { planId: subscription.planId },
    });
    // Log it
    await audit(req, "admin_deactivated_subscription", { level: "warn", details: { targetUserId: subscription.userId } });
    // Send it
    res.json(publicSubscription(subscription));
  });

  // Gives a user a subscription without a payment (support gesture, demo, refund compensation).
  // POST /users/:userId/subscription: give a user Premium for free
  router.post("/users/:userId/subscription", async (req, res) => {
    // Check the user id
    const userId = v.id(req.params.userId, { prefix: "usr", code: "NOT_FOUND", message: "This user does not exist." });
    // Accept only planId
    const body = v.onlyFields(req.body, ["planId"]);
    // Check the plan id
    const planId = v.id(body.planId, { prefix: "plan", code: "PLAN_NOT_FOUND", message: "Choose a subscription plan." });
    // Load at the same time:
    const [user, plan] = await Promise.all([
      // The user
      collections.users.findOne({ _id: userId }),
      // The plan
      collections.subscriptionPlans.findOne({ _id: planId }),
    ]);
    // No user: 404
    if (!user) throw new ApiError("NOT_FOUND", "This user does not exist.");
    // No plan: 404
    if (!plan) throw new ApiError("PLAN_NOT_FOUND", "This subscription plan does not exist.");
    // Now
    const now = new Date();
    // The user's latest subscription
    const latest = await collections.subscriptions.findOne({ userId }, { sort: { createdAt: -1 } });
    // Fields to save
    const fields = {
      // Plan
      planId: plan._id,
      // Plan code
      planCode: plan.code,
      // Plan name
      planName: plan.name,
      // Price
      price: plan.price,
      // Currency
      currency: plan.currency || "TND",
      // Billing period
      interval: plan.interval,
      // Duration
      days: plan.days,
      // Active
      status: "active",
      // Starts now
      startedAt: now,
      // Ends after the plan's days
      expiresAt: addDays(now, plan.days),
      // No renewal
      autoRenew: false,
      // Not cancelled
      cancelledAt: null,
      // Not suspended
      suspendedAt: null,
      // Updated on
      updatedAt: now,
    };
    // Will hold the result
    let subscription;
    // Already had one?
    if (latest) {
      // Update it
      subscription = await collections.subscriptions.findOneAndUpdate({ _id: latest._id }, { $set: fields }, { returnDocument: "after" });
    // First one
    } else {
      // New subscription
      subscription = { _id: newId("sub"), userId, createdAt: now, ...fields };
      // Save it
      await collections.subscriptions.insertOne(subscription);
    }
    // Add a history event
    await collections.subscriptionEvents.insertOne({
      // Id
      _id: newId("sev"),
      // User
      userId,
      // Subscription
      subscriptionId: subscription._id,
      // Type
      type: "admin_granted",
      // Date
      at: now,
      // Done by this admin
      actorId: req.user._id,
      // Plan and end date
      details: { planId: plan._id, expiresAt: fields.expiresAt },
    });
    // Log it
    await audit(req, "admin_granted_subscription", { level: "warn", details: { targetUserId: userId, planId: plan._id } });
    // Send it
    res.json(publicSubscription(subscription, plan));
  });

  // GET /plans: all plans
  router.get("/plans", async (req, res) => {
    // Load them in display order
    const plans = await collections.subscriptionPlans.find({}).sort({ sortOrder: 1, price: 1 }).toArray();
    // Send them
    res.json(plans.map(publicPlan));
  });

  // POST /plans: create a plan
  router.post("/plans", async (req, res) => {
    // Check the fields
    const data = validatePlanInput(req.body);
    // Code already used?
    if (await collections.subscriptionPlans.findOne({ code: data.code })) {
      // Refuse
      throw new ApiError("VALIDATION_ERROR", "A plan with this code already exists.");
    }
    // Now
    const now = new Date();
    // The new plan
    const plan = {
      // New id
      _id: newId("plan"),
      // Default currency
      currency: "TND",
      // Default description
      description: "",
      // Default badge
      badge: "",
      // Active by default
      active: true,
      // Default order
      sortOrder: 0,
      // The checked fields
      ...data,
      // Created on
      createdAt: now,
      // Updated on
      updatedAt: now,
    };
    // Save it
    await collections.subscriptionPlans.insertOne(plan);
    // Log it
    await audit(req, "admin_created_plan", { level: "warn", details: { planId: plan._id } });
    // Send 201 with the plan
    res.status(201).json(publicPlan(plan));
  });

  // PATCH /plans/:planId: change a plan (e.g. its price)
  router.patch("/plans/:planId", async (req, res) => {
    // Check the plan id
    const planId = v.id(req.params.planId, { prefix: "plan", code: "PLAN_NOT_FOUND", message: "This plan does not exist." });
    // Check the given fields only
    const data = validatePlanInput(req.body, { partial: true });
    // Nothing to change: refuse
    if (Object.keys(data).length === 0) throw new ApiError("VALIDATION_ERROR", "Nothing to change.");
    // Code changed?
    if (data.code) {
      // Another plan with this code?
      const other = await collections.subscriptionPlans.findOne({ code: data.code, _id: { $ne: planId } });
      // Refuse
      if (other) throw new ApiError("VALIDATION_ERROR", "A plan with this code already exists.");
    }
    // Save the changes
    const plan = await collections.subscriptionPlans.findOneAndUpdate(
      // This plan
      { _id: planId },
      // New values and date
      { $set: { ...data, updatedAt: new Date() } },
      // Return it after
      { returnDocument: "after" }
    );
    // Not found: 404
    if (!plan) throw new ApiError("PLAN_NOT_FOUND", "This plan does not exist.");
    // Log it
    await audit(req, "admin_updated_plan", { level: "warn", details: { planId } });
    // Send it
    res.json(publicPlan(plan));
  });

  // Give the router to app.js
  return router;
}
