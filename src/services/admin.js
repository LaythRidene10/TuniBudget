// Admin API. The server checks the admin role on every call: hiding the page is only for comfort.
// The function that calls the API
import { request } from "./api.js";

// Gets the security summary
export function getSecuritySummary() {
  // GET /api/admin/security-summary
  return request("GET", "/admin/security-summary");
}

// Gets all users
export function getAdminUsers() {
  // GET /api/admin/users
  return request("GET", "/admin/users");
}

/** level: "" (all), "info", "warn" or "alert". */
// Gets the security log
export function getAuditLogs({ level = "", page = 1, limit = 25 } = {}) {
  // GET /api/admin/audit-logs
  return request("GET", "/admin/audit-logs", { query: { level, page, limit } });
}

/** Every payment (paid and declined) with the payer, and the total paid. */
// Gets the last payments
export function getAdminPayments() {
  // GET /api/admin/payments
  return request("GET", "/admin/payments");
}

// Gets all offers
export function getAdminOffers() {
  // GET /api/admin/offers
  return request("GET", "/admin/offers");
}

/** { name, code?, percentOff, intervals, endsAt?, maxUses?, targetEmail? } */
// Creates an offer
export function createOffer(offer) {
  // POST /api/admin/offers
  return request("POST", "/admin/offers", { body: offer });
}

// Pauses or restarts an offer
export function setOfferActive(offerId, active) {
  // POST /api/admin/offers/:id/active
  return request("POST", "/admin/offers/" + encodeURIComponent(offerId) + "/active", { body: { active } });
}

// Logs a user out everywhere
export function revokeUserSessions(userId) {
  // POST /api/admin/users/:id/revoke-sessions
  return request("POST", "/admin/users/" + encodeURIComponent(userId) + "/revoke-sessions");
}

// Disables or enables a user
export function setUserDisabled(userId, disabled) {
  // POST /api/admin/users/:id/disable
  return request("POST", "/admin/users/" + encodeURIComponent(userId) + "/disable", { body: { disabled } });
}

// ---------- subscriptions and plans ----------

// Gets subscription numbers
export function getAdminSubscriptionStats() {
  // GET /api/admin/subscriptions/stats
  return request("GET", "/admin/subscriptions/stats");
}

// Gets the list of subscriptions
export function getAdminSubscriptions({ status = "", page = 1, limit = 100 } = {}) {
  // GET /api/admin/subscriptions
  return request("GET", "/admin/subscriptions", { query: { status, page, limit } });
}

// Suspends a subscription
export function suspendAdminSubscription(subscriptionId) {
  // POST /api/admin/subscriptions/:id/suspend
  return request("POST", "/admin/subscriptions/" + encodeURIComponent(subscriptionId) + "/suspend");
}

// Reactivates a subscription
export function activateAdminSubscription(subscriptionId) {
  // POST /api/admin/subscriptions/:id/activate
  return request("POST", "/admin/subscriptions/" + encodeURIComponent(subscriptionId) + "/activate");
}

// Ends a subscription now
export function deactivateAdminSubscription(subscriptionId) {
  // POST /api/admin/subscriptions/:id/deactivate
  return request("POST", "/admin/subscriptions/" + encodeURIComponent(subscriptionId) + "/deactivate");
}

/** Gives a user a plan without a payment (support gesture, demo, refund compensation). */
// Gives a user Premium for free
export function grantSubscription(userId, planId) {
  // POST /api/admin/users/:id/subscription
  return request("POST", "/admin/users/" + encodeURIComponent(userId) + "/subscription", { body: { planId } });
}

// Gets all plans
export function getAdminPlans() {
  // GET /api/admin/plans
  return request("GET", "/admin/plans");
}

// Creates a plan
export function createAdminPlan(plan) {
  // POST /api/admin/plans
  return request("POST", "/admin/plans", { body: plan });
}

// Changes a plan
export function updateAdminPlan(planId, changes) {
  // PATCH /api/admin/plans/:id
  return request("PATCH", "/admin/plans/" + encodeURIComponent(planId), { body: changes });
}
