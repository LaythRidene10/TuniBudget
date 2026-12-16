// Subscription plans, the card checkout, renewal, cancellation and the user's own history.
//
// No real payment provider is connected (PAYMENT_MODE=test): the card is checked by server/card.js
// (number, expiry, CVC; test cards can be declined) and no money moves. Every payment record is
// marked testMode:true, so a real provider can replace the simulation later.
//
// Security rules:
//   - The price comes from the plan stored in the database, minus an offer found by the server
//     (server/offers.js). The browser only sends a planId, the card and an optional promo code.
//   - The card number and the CVC are checked in memory and thrown away: only the brand and the
//     last 4 digits are stored, like on a receipt.
//   - The payment, the subscription and its history event are written in one ACID transaction.
//   - An Idempotency-Key makes a double click charge once.
// Express: the web framework
import express from "express";
// MongoDB tables and the transaction helper
import { collections, inTransaction } from "../db.js";
// Error with a code
import { ApiError } from "../errors.js";
// Checks a card (simulated payment)
import { checkCard } from "../card.js";
// Helpers that stop a double payment
import { claim, previousResponse, remember } from "../idempotency.js";
// Promo code shape, price quote, offer use counter
import { CODE_PATTERN, quote, useOffer } from "../offers.js";
// Writes to the security log
import { audit } from "../security/audit.js";
// At most 30 money operations per minute
import { moneyLimiter } from "../security/rateLimits.js";
// Id and random token helpers
import { newId, randomToken } from "../security/tokens.js";
// Input checks
import * as v from "../validate.js";
// Subscription helpers
import { addDays, findPlan, publicPayment, publicPlan, subscriptionState } from "../subscriptions.js";
// Builds the user object sent to the browser
import { publicUser } from "./auth.js";

// Builds a subscription history event
function eventRecord({ userId, subscriptionId, type, planId, actorId = null, details = {}, now }) {
  // Event with id, user, subscription, type, date, who did it and details
  return { _id: newId("sev"), userId, subscriptionId, type, at: now, actorId, details: { planId, ...details } };
}

// "ramadan30 " -> "RAMADAN30". Empty means no code.
// Cleans a promo code: "ramadan30 " becomes "RAMADAN30"
function promoCode(value) {
  // Empty: no code
  if (value === undefined || value === null || value === "") return null;
  // Trim and uppercase
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  // Wrong shape: refuse
  if (!CODE_PATTERN.test(code)) throw new ApiError("INVALID_PROMO", "This promo code is not valid for this plan.");
  // Return the clean code
  return code;
}

// Loads a plan that can be bought
async function activePlan(planIdValue) {
  // Check the plan id
  const planId = v.id(planIdValue, { prefix: "plan", code: "PLAN_NOT_FOUND", message: "Choose a subscription plan." });
  // Load it (404 if missing)
  const plan = await findPlan(planId);
  // Switched off: refuse
  if (plan.active === false) throw new ApiError("PLAN_NOT_FOUND", "This subscription plan is not available.");
  // Return it
  return plan;
}

/** The active plans, each with the price after the automatic offer for this user (or for everyone). */
// Active plans with the price after automatic offers
async function plansWithPrices(userId) {
  // Load active plans, in display order
  const plans = await collections.subscriptionPlans.find({ active: true }).sort({ sortOrder: 1, price: 1 }).toArray();
  // Result list
  const out = [];
  // For each plan
  for (const plan of plans) {
    // Compute its price for this user
    const q = await quote({ plan, userId });
    // Add the plan with its prices
    out.push({ ...publicPlan(plan), originalAmount: q.originalAmount, amount: q.amount, offer: q.offer, period: q.interval });
  }
  // Return the list
  return out;
}

/** Before sign-up (no session): the prices with the offer for everyone, and promo code checks. */
// Router for /api/subscriptions/public (no login needed)
export function publicSubscriptionRoutes(config) {
  // Creates an empty router
  const router = express.Router();
  // GET /plans: prices before sign-up
  router.get("/plans", async (req, res) => {
    // Send the plans and the payment mode
    res.json({ plans: await plansWithPrices(null), paymentMode: config.paymentMode });
  });
  // GET /quote: price with a promo code
  router.get("/quote", async (req, res) => {
    // Load the plan
    const plan = await activePlan(req.query.planId);
    // Send the quote
    res.json(await quote({ plan, code: promoCode(req.query.code), userId: null }));
  });
  // Give the router to app.js
  return router;
}

// Router for /api/subscriptions (login needed)
export function subscriptionRoutes(config) {
  // Creates an empty router
  const router = express.Router();

  // GET /plans: prices for this user
  router.get("/plans", async (req, res) => {
    // Send the plans and the payment mode
    res.json({ plans: await plansWithPrices(req.user._id), paymentMode: config.paymentMode });
  });

  // Checks a promo code and returns the price with it (shown before paying).
  // GET /quote: price with a promo code for this user
  router.get("/quote", async (req, res) => {
    // Load the plan
    const plan = await activePlan(req.query.planId);
    // Send the quote
    res.json(await quote({ plan, code: promoCode(req.query.code), userId: req.user._id }));
  });

  // GET /me: my subscription, history and payments
  router.get("/me", async (req, res) => {
    // Current Premium state
    const state = await subscriptionState(req.user._id);
    // Load at the same time:
    const [events, payments] = await Promise.all([
      // The last 20 history events
      collections.subscriptionEvents.find({ userId: req.user._id }).sort({ at: -1 }).limit(20).toArray(),
      // The last 50 payments
      collections.payments.find({ userId: req.user._id }).sort({ createdAt: -1, paidAt: -1 }).limit(50).toArray(),
    ]);
    // Send everything
    res.json({
      // State and subscription
      ...state,
      // Payment mode
      paymentMode: config.paymentMode,
      // History events
      history: events.map((event) => ({ _id: event._id, type: event.type, at: event.at, details: event.details || {} })),
      // Payments (brand + last 4 digits only)
      payments: payments.map(publicPayment),
    });
  });

  // Pays for a plan with a card. Without an active subscription it starts one; with one it extends
  // it from its end date (so paying early never loses days). Used by /checkout and /renew.
  // Pays for a plan (used by checkout and renew)
  async function pay(req, res) {
    // Payments switched off: refuse
    if (config.paymentMode !== "test") throw new ApiError("PAYMENT_FAILED", "Payments are currently disabled.");
    // Was this exact request already done?
    const earlier = await previousResponse(req);
    // Yes: send the saved answer
    if (earlier) return res.status(earlier.status).json(earlier.body);

    // Accept only these 3 fields
    const body = v.onlyFields(req.body, ["planId", "card", "promoCode"]);
    // Load the plan
    const plan = await activePlan(body.planId);
    // Clean the promo code
    const code = promoCode(body.promoCode);
    // The logged-in user's id
    const userId = req.user._id;
    // Admins already have Premium
    if (req.user.role === "admin") throw new ApiError("VALIDATION_ERROR", "Admins already have every Premium feature.");

    // State before paying
    const before = await subscriptionState(userId);
    // Suspended by an admin?
    if (before.subscription && before.subscription.status === "suspended") {
      // Refuse
      throw new ApiError("FORBIDDEN", "This subscription was suspended by an administrator.");
    }
    const planned = await quote({ plan, code, userId }); // a bad code fails before the card is used

    // Will hold the checked card
    let card;
    // Try to check the card
    try {
      // Validate the card (keeps only brand, last 4, holder)
      card = checkCard(body.card);
    // The card was refused or invalid
    } catch (err) {
      // Refused test card?
      if (err.code === "PAYMENT_DECLINED") {
        // A refused payment is stored too, like a bank statement shows a declined attempt.
        // Current date
        const now = new Date();
        // Save the declined payment (like a bank statement)
        await collections.payments.insertOne({
          // New id
          _id: newId("pay"),
          // User
          userId,
          // Subscription
          subscriptionId: before.subscription ? before.subscription._id : null,
          // Plan
          planId: plan._id,
          // Plan name
          planName: plan.name,
          // Billing period
          interval: plan.interval,
          // Amount
          amount: planned.amount,
          // Price before discount
          originalAmount: planned.originalAmount,
          // Offer
          offer: planned.offer,
          // Currency
          currency: plan.currency || "TND",
          // Simulated provider
          provider: "test",
          // Fake reference
          providerRef: "test_" + randomToken(6),
          // Declined
          status: "declined",
          // Why
          reason: err.message,
          // Brand and last 4 digits
          card: err.extra.card,
          // Test payment
          testMode: true,
          // Never paid
          paidAt: null,
          // Created on
          createdAt: now,
        });
        // Log it
        await audit(req, "payment_declined", { level: "warn", details: { planId: plan._id, last4: err.extra.card.last4 } });
      // Typo in the card
      } else {
        // Log it
        await audit(req, "payment_invalid_card", { level: "info" });
      }
      // Pass the error on
      throw err;
    }

    // Payment + subscription + event as one transaction
    const result = await inTransaction(async (session) => {
      // Save the Idempotency-Key
      const key = await claim(req, session);
      // Current date
      const now = new Date();
      // The price and the subscription state are read again inside the transaction.
      // Compute the price again inside the transaction
      const final = await quote({ plan, code, userId, session });
      // Count one use of the offer
      if (final.offer) await useOffer(final.offer, session);
      // Find a subscription that gives Premium now
      const current = await collections.subscriptions.findOne(
        // Active or cancelled, end date in the future
        { userId, status: { $in: ["active", "cancelled"] }, expiresAt: { $gt: now } },
        // Inside the transaction; the one ending last
        { session, sort: { expiresAt: -1 } }
      );
      // Otherwise the latest subscription
      const latest = current || (await collections.subscriptions.findOne({ userId }, { session, sort: { createdAt: -1 } }));
      // Extending an active one?
      const extending = Boolean(current);
      // New end date: from the old end date (or now) + plan days
      const expiresAt = addDays(extending ? new Date(current.expiresAt) : now, plan.days);
      // Reuse the subscription id or make a new one
      const subscriptionId = latest ? latest._id : newId("sub");

      // The payment record
      const payment = {
        // New id
        _id: newId("pay"),
        // User
        userId,
        // Subscription
        subscriptionId,
        // Plan
        planId: plan._id,
        // Plan name
        planName: plan.name,
        // Billing period
        interval: plan.interval,
        amount: final.amount, // from the stored plan and offer, never from the browser
        // Price before discount
        originalAmount: final.originalAmount,
        // Offer
        offer: final.offer,
        // Currency
        currency: plan.currency || "TND",
        // Simulated provider
        provider: "test",
        // Fake reference
        providerRef: "test_" + randomToken(6),
        // Paid
        status: "succeeded",
        // Only brand and last 4 digits
        card: { brand: card.brand, last4: card.last4 },
        // Card holder name
        holder: card.holder,
        // Test payment
        testMode: true,
        // End of the paid period
        periodEnd: expiresAt,
        // Paid on
        paidAt: now,
        // Created on
        createdAt: now,
      };
      // Save the payment
      await collections.payments.insertOne(payment, { session });

      // Subscription fields to save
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
        // New end date
        expiresAt,
        // Renews automatically
        autoRenew: true,
        // Not cancelled
        cancelledAt: null,
        // Not suspended
        suspendedAt: null,
        // Last payment
        lastPaymentId: payment._id,
        // Updated on
        updatedAt: now,
      };
      // The user already had a subscription
      if (latest) {
        // Update it
        await collections.subscriptions.updateOne(
          // This subscription of this user
          { _id: latest._id, userId },
          // New fields (new start date if it was not active)
          { $set: extending ? fields : { ...fields, startedAt: now } },
          // Inside the transaction
          { session }
        );
      // First subscription
      } else {
        // Create it
        await collections.subscriptions.insertOne({ _id: subscriptionId, userId, startedAt: now, createdAt: now, ...fields }, { session });
      }
      // Add a history event
      await collections.subscriptionEvents.insertOne(
        // The event
        eventRecord({
          // User
          userId,
          // Subscription
          subscriptionId,
          // renewed or purchased
          type: extending ? "renewed" : "purchased",
          // Plan
          planId: plan._id,
          // Payment, end date, test mode, offer name
          details: { paymentId: payment._id, expiresAt, testMode: true, offer: final.offer && final.offer.name },
          // Date
          now,
        }),
        // Inside the transaction
        { session }
      );
      // Answer: 200 if extended, 201 if new
      const response = { status: extending ? 200 : 201, body: { payment: publicPayment(payment) } };
      // Save the answer with the key
      await remember(key, response, session);
      // Return it (commit happens here)
      return { response, extending };
    });

    // Log the purchase or renewal
    await audit(req, result.extending ? "subscription_renewed" : "subscription_purchased", {
      // Plan, amount, test mode
      details: { planId: plan._id, amount: result.response.body.payment.amount, testMode: true },
    });
    // New Premium state
    const state = await subscriptionState(userId);
    // Updated user for the browser
    const user = await publicUser({ ...req.user, isPremium: state.isPremium });
    // Send the answer
    res.status(result.response.status).json({ ...state, ...result.response.body, user });
  }

  // POST /checkout: buy Premium
  router.post("/checkout", moneyLimiter, pay);
  // POST /renew: renew Premium
  router.post("/renew", moneyLimiter, pay);

  // Cancellation stops the renewal: premium access remains until expiresAt, then expires by itself.
  // POST /cancel: stop the renewal
  router.post("/cancel", async (req, res) => {
    // Current state
    const state = await subscriptionState(req.user._id);
    // No active subscription: refuse
    if (!state.isPremium) throw new ApiError("SUBSCRIPTION_NOT_FOUND", "You do not have an active subscription.");
    // Already cancelled?
    if (state.subscription.status === "cancelled") {
      // Refuse
      throw new ApiError("VALIDATION_ERROR", "This subscription is already cancelled.");
    }
    // Current date
    const now = new Date();
    // Mark it cancelled
    await collections.subscriptions.updateOne(
      // This user's active subscription
      { _id: state.subscription._id, userId: req.user._id, status: "active" },
      // Cancelled, no renewal, with dates
      { $set: { status: "cancelled", autoRenew: false, cancelledAt: now, updatedAt: now } }
    );
    // Add a history event
    await collections.subscriptionEvents.insertOne(
      // The event
      eventRecord({
        // User
        userId: req.user._id,
        // Subscription
        subscriptionId: state.subscription._id,
        // Cancelled
        type: "cancelled",
        // Plan
        planId: state.subscription.planId,
        // Access stays until the end date
        details: { accessUntil: state.subscription.expiresAt },
        // Date
        now,
      })
    );
    // Log it
    await audit(req, "subscription_cancelled", { level: "warn" });
    // New state
    const next = await subscriptionState(req.user._id);
    // Send the state and the updated user
    res.json({ ...next, user: await publicUser({ ...req.user, isPremium: next.isPremium }) });
  });

  // Give the router to app.js
  return router;
}
