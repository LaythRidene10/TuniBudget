// Subscription helpers shared by the routes, the auth layer and the admin panel.
// The subscriptions collection is the single source of truth for premium access: the role sent to
// the browser is only a display value, and every premium route checks the database again.
// Access to the MongoDB tables
import { collections } from "./db.js";
// Error helpers
import { ApiError, validationError } from "./errors.js";
// Creates ids like "sev_..."
import { newId } from "./security/tokens.js";
// Input checks
import * as v from "./validate.js";

// Statuses that still give Premium (until the end date)
export const ACTIVE_STATUSES = ["active", "cancelled"];
// Allowed billing periods
export const PLAN_INTERVALS = ["month", "year"];

// The two plans created by default
export const DEFAULT_PLANS = [
  // Monthly plan
  {
    // Fixed id
    _id: "plan_monthly",
    // Short code
    code: "monthly",
    // Name shown to users
    name: "Monthly Premium",
    // 12.000 TND in millimes
    price: 12000,
    // Currency
    currency: "TND",
    // Billed every month
    interval: "month",
    // Lasts 30 days
    days: 30,
    // Short description
    description: "All premium tools, billed every month.",
    // No badge
    badge: "",
    // Benefits shown on the plan card
    features: [
      "Advanced analytics and monthly comparisons",
      "Detailed spending reports and CSV downloads",
      "Savings goals with progress tracking",
      "Advanced transaction search",
      "Financial insights and recommendations",
    ],
    // Available
    active: true,
    // Shown first
    sortOrder: 1,
  },
  // Yearly plan
  {
    // Fixed id
    _id: "plan_yearly",
    // Short code
    code: "yearly",
    // Name shown to users
    name: "Yearly Premium",
    // 120.000 TND in millimes
    price: 120000,
    // Currency
    currency: "TND",
    // Billed every year
    interval: "year",
    // Lasts 365 days
    days: 365,
    // Short description
    description: "Two months free compared with the monthly plan.",
    // Badge on the card
    badge: "Best value",
    // Benefits shown on the plan card
    features: [
      "Everything in Monthly Premium",
      "Two months free",
      "Yearly financial comparison",
      "Priority access to new premium tools",
    ],
    // Available
    active: true,
    // Shown second
    sortOrder: 2,
  },
];

// True if a subscription still gives Premium
export function isSubscriptionActive(subscription, now = new Date()) {
  // Exists, active or cancelled, and not past its end date
  return Boolean(subscription) && ACTIVE_STATUSES.includes(subscription.status) && subscription.expiresAt > now;
}

// Plan fields sent to the browser
export function publicPlan(plan) {
  // No plan: null
  if (!plan) return null;
  // Return a clean object
  return {
    // Plan id
    _id: plan._id,
    // Code
    code: plan.code,
    // Name
    name: plan.name,
    // Price in millimes
    price: plan.price,
    // Currency (TND by default)
    currency: plan.currency || "TND",
    // month or year
    interval: plan.interval,
    // Duration in days
    days: plan.days,
    // Description
    description: plan.description || "",
    // Badge
    badge: plan.badge || "",
    // Benefits
    features: plan.features || [],
    // Available unless set to false
    active: plan.active !== false,
    // Display order
    sortOrder: plan.sortOrder || 0,
  };
}

// Subscription fields sent to the browser
export function publicSubscription(subscription, plan = null) {
  // No subscription: null
  if (!subscription) return null;
  // Return a clean object
  return {
    // Subscription id
    _id: subscription._id,
    // Plan id
    planId: subscription.planId,
    // Plan code
    planCode: subscription.planCode,
    // Plan name
    planName: subscription.planName,
    // Price
    price: subscription.price,
    // Currency
    currency: subscription.currency || "TND",
    // month or year
    interval: subscription.interval,
    // active, cancelled, expired or suspended
    status: subscription.status,
    // Start date
    startedAt: subscription.startedAt,
    // End date
    expiresAt: subscription.expiresAt,
    // Renews automatically unless set to false
    autoRenew: subscription.autoRenew !== false,
    // Cancel date
    cancelledAt: subscription.cancelledAt || null,
    // Suspend date
    suspendedAt: subscription.suspendedAt || null,
    // Gives Premium right now?
    isPremium: isSubscriptionActive(subscription),
    // Plan details
    plan: plan ? publicPlan(plan) : null,
  };
}

// Payments come from the card checkout (routes/subscriptions.js), from the demo seeders and from
// older versions of the app, so a few words and fields differ: they are shown in one shape here
// so no page breaks on an older record. Only the card brand and last 4 digits are ever stored.
// Status words that mean "paid" (old and new records)
export const PAID_STATUSES = ["succeeded", "paid", "success", "completed"];

// Turns any status into "paid" or "declined"
export function paymentStatus(status) {
  // In the list: paid, otherwise declined
  return PAID_STATUSES.includes(status) ? "paid" : "declined";
}

// Turns month/monthly or year/yearly into one word
function intervalName(value) {
  // Monthly
  if (value === "monthly" || value === "month") return "monthly";
  // Yearly
  if (value === "yearly" || value === "year") return "yearly";
  // Unknown
  return null;
}

// Payment fields sent to the browser
export function publicPayment(payment) {
  // No payment: null
  if (!payment) return null;
  // Keep only the card brand and last 4 digits
  const card = payment.card && typeof payment.card.last4 === "string" ? { brand: payment.card.brand || "Card", last4: payment.card.last4 } : null;
  // Amount (0 if invalid)
  const amount = Number.isSafeInteger(payment.amount) ? payment.amount : 0;
  // Return a clean object
  return {
    // Payment id
    _id: payment._id,
    // Plan id
    planId: payment.planId || null,
    // Plan name
    planName: payment.planName || null,
    // Subscription id
    subscriptionId: payment.subscriptionId || null,
    // monthly or yearly
    interval: intervalName(payment.interval),
    // Amount paid
    amount,
    // Price before discount
    originalAmount: Number.isSafeInteger(payment.originalAmount) ? payment.originalAmount : amount,
    // Offer used
    offer: payment.offer || null,
    // Currency
    currency: payment.currency || "TND",
    // Payment provider (test)
    provider: payment.provider || "test",
    // paid or declined
    status: paymentStatus(payment.status),
    // Brand and last 4 digits
    card,
    // Why it was declined
    reason: payment.reason || null,
    // Simulated payment?
    testMode: Boolean(payment.testMode),
    // Payment reference
    reference: payment.providerRef || payment.reference || null,
    // End of the paid period
    periodEnd: payment.periodEnd || null,
    // When it was paid
    paidAt: payment.paidAt || null,
    // When it was created
    createdAt: payment.createdAt || payment.paidAt || null,
  };
}

/** Creates the two default plans if they are missing. Never overwrites an admin's price change. */
// Creates the default plans if missing (never overwrites)
export async function ensureDefaultPlans() {
  // For each default plan
  for (const plan of DEFAULT_PLANS) {
    // Insert only if missing
    await collections.subscriptionPlans.updateOne(
      // Same id
      { _id: plan._id },
      // Fields set only when created
      { $setOnInsert: { ...plan, createdAt: new Date(), updatedAt: new Date() } },
      // Create if missing
      { upsert: true }
    );
  }
}

/**
 * Marks every subscription whose expiry date has passed as expired and records it once.
 * Called on each premium check, so access disappears at the first request after expiry even
 * without a background job.
 */
// Marks subscriptions past their end date as expired
export async function expireDueSubscriptions(userId = null) {
  // Current date
  const now = new Date();
  // Active or cancelled, with an end date in the past
  const filter = { status: { $in: ACTIVE_STATUSES }, expiresAt: { $lte: now } };
  // Only for one user if given
  if (userId) filter.userId = userId;
  // Find them
  const due = await collections.subscriptions.find(filter, { projection: { _id: 1, userId: 1, planId: 1 } }).toArray();
  // For each one
  for (const subscription of due) {
    // Set it to expired (only if still due)
    const result = await collections.subscriptions.updateOne(
      // Same conditions, checked in the write
      { _id: subscription._id, status: { $in: ACTIVE_STATUSES }, expiresAt: { $lte: now } },
      // New status
      { $set: { status: "expired", updatedAt: now } }
    );
    // This call changed it (not a parallel one)
    if (result.modifiedCount === 1) {
      // Add an "expired" event to the history
      await collections.subscriptionEvents.insertOne({
        // Event id
        _id: newId("sev"),
        // User
        userId: subscription.userId,
        // Subscription
        subscriptionId: subscription._id,
        // Type
        type: "expired",
        // When
        at: now,
        // Done by the system
        actorId: null,
        // Plan
        details: { planId: subscription.planId },
      });
    }
  }
  // Return how many were due
  return due.length;
}

/** Current subscription and premium state of one user. */
// Returns the Premium state of a user
export async function subscriptionState(userId) {
  // First expire old subscriptions
  await expireDueSubscriptions(userId);
  // Current date
  const now = new Date();
  // Find a subscription that gives Premium now
  const active = await collections.subscriptions.findOne(
    // Active or cancelled, end date in the future
    { userId, status: { $in: ACTIVE_STATUSES }, expiresAt: { $gt: now } },
    // The one that ends last
    { sort: { expiresAt: -1 } }
  );
  // Otherwise the latest subscription (to show its status)
  const latest = active || (await collections.subscriptions.findOne({ userId }, { sort: { createdAt: -1 } }));
  // Load its plan
  const plan = latest ? await collections.subscriptionPlans.findOne({ _id: latest.planId }) : null;
  // Return the state
  return {
    // Premium only if an active one exists
    isPremium: Boolean(active),
    // Subscription details
    subscription: publicSubscription(latest, plan),
    // Plan details
    plan: plan ? publicPlan(plan) : null,
  };
}

// Adds a number of days to a date
export function addDays(date, days) {
  // days x 24 h in ms
  return new Date(date.getTime() + days * 24 * 3600 * 1000);
}

/** Validates a plan body. `partial` is used by PATCH: missing fields keep their value. */
// Checks the fields of a plan (admin form)
export function validatePlanInput(body, { partial = false } = {}) {
  // Accept only these fields
  const data = v.onlyFields(body, ["code", "name", "price", "interval", "days", "features", "description", "badge", "active", "sortOrder"]);
  // The clean result
  const out = {};
  // Helper: refuse if a required field is missing
  const required = (field) => {
    // Missing and not a partial update: refuse
    if (!partial && data[field] === undefined) throw validationError("This field is required.");
  };

  // Code is required
  required("code");
  // Name is required
  required("name");
  // Price is required
  required("price");
  // Interval is required
  required("interval");
  // Duration is required
  required("days");

  // Code given?
  if (data.code !== undefined) {
    // Wrong shape?
    if (typeof data.code !== "string" || !/^[a-z][a-z0-9_]{2,20}$/.test(data.code)) {
      // Refuse
      throw validationError("The plan code must be 3 to 21 lowercase letters, digits or _.");
    }
    // Keep it
    out.code = data.code;
  }
  // Check the name
  if (data.name !== undefined) out.name = v.text(data.name, { min: 2, max: 60, message: "The plan name needs 2 to 60 characters." });
  // Check the price
  if (data.price !== undefined) out.price = v.millimes(data.price, { message: "The price must be greater than 0." });
  // Check the interval
  if (data.interval !== undefined) out.interval = v.oneOf(data.interval, PLAN_INTERVALS, "Choose month or year.");
  // Check the duration
  if (data.days !== undefined) out.days = v.integer(data.days, { min: 1, max: 4000, message: "The duration must be 1 to 4000 days." });
  // Check the benefits
  if (data.features !== undefined) out.features = v.featureList(data.features);
  // Check the description
  if (data.description !== undefined) out.description = v.text(data.description, { min: 0, max: 200, message: "The description can have at most 200 characters." });
  // Check the badge
  if (data.badge !== undefined) out.badge = v.text(data.badge, { min: 0, max: 24, message: "The badge can have at most 24 characters." });
  // Check active
  if (data.active !== undefined) out.active = v.bool(data.active);
  // Check the display order
  if (data.sortOrder !== undefined) out.sortOrder = v.integer(data.sortOrder, { min: 0, max: 999, message: "The order must be 0 to 999." });
  // Return the clean fields
  return out;
}

// Finds a plan by id (404 if missing)
export async function findPlan(planId) {
  // Look it up
  const plan = await collections.subscriptionPlans.findOne({ _id: planId });
  // Not found: refuse
  if (!plan) throw new ApiError("PLAN_NOT_FOUND", "This subscription plan does not exist.");
  // Return it
  return plan;
}
