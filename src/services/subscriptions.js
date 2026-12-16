// Plans, the card checkout, renewal and cancellation. The server decides the price (the stored
// plan minus any offer) and checks the card; this file only sends the plan, the card fields and
// the promo code. Before sign-up (no session yet) the public routes are used: loggedIn: false.
// The function that calls the API
import { request } from "./api.js";

/** Active plans with their price after the automatic offer, and the payment mode. */
// Gets the plans and prices
export function getSubscriptionPlans({ loggedIn = true } = {}) {
  // Logged in: private route, otherwise the public one
  return request("GET", loggedIn ? "/subscriptions/plans" : "/subscriptions/public/plans");
}

/** Checks a promo code for a plan: { amount, originalAmount, offer } or an INVALID_PROMO error. */
// Gets the price with a promo code
export function getQuote({ planId, code = "", loggedIn = true }) {
  // Logged in: private route, otherwise the public one
  return request("GET", loggedIn ? "/subscriptions/quote" : "/subscriptions/public/quote", { query: { planId, code } });
}

/** The logged-in user's subscription, payments and subscription events. */
// Gets my subscription, history and payments
export function getMySubscription() {
  // GET /api/subscriptions/me
  return request("GET", "/subscriptions/me");
}

/**
 * Pays for a plan with a card. Starts Premium, or extends the running subscription.
 * card: { number, expMonth, expYear, cvc, holder }.
 */
// Buys Premium with a card
export function checkout({ planId, card, promoCode = "" }) {
  // POST /api/subscriptions/checkout (promo code only if given), with an Idempotency-Key
  return request("POST", "/subscriptions/checkout", { body: { planId, card, ...(promoCode ? { promoCode } : {}) }, idempotent: true });
}

/** Same as checkout, for a running subscription (kept as its own route for clarity). */
// Renews Premium with a card
export function renewSubscription({ planId, card, promoCode = "" }) {
  // POST /api/subscriptions/renew, with an Idempotency-Key
  return request("POST", "/subscriptions/renew", { body: { planId, card, ...(promoCode ? { promoCode } : {}) }, idempotent: true });
}

// Cancels the renewal
export function cancelSubscription() {
  // POST /api/subscriptions/cancel
  return request("POST", "/subscriptions/cancel");
}
