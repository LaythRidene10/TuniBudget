// Discounts and special offers, created by admins (routes/admin.js) and applied at checkout.
//
// An offer is a percentage off the Premium price:
//   - with a code (e.g. RAMADAN30): the user types it at checkout;
//   - without a code ("automatic"): applied by itself to everyone, or to one chosen user.
// It can be limited to monthly or yearly plans, to a date range and to a number of uses.
// The price it applies to is the subscription plan's price (admin-editable, server/subscriptions.js).
// The discount is always computed here, on the server, from the stored offer.
// Access to the MongoDB tables
import { collections } from "./db.js";
// Error with a code
import { ApiError } from "./errors.js";

// Shape of a promo code: 3-20 capital letters or digits
export const CODE_PATTERN = /^[A-Z0-9]{3,20}$/;

// Checks if an offer can be used now
function isUsable(offer, interval, userId, now) {
  // All of these must be true
  return (
    // The offer is switched on
    offer.active &&
    // It applies to this billing period (monthly/yearly)
    offer.intervals.includes(interval) &&
    // It has started
    (!offer.startsAt || offer.startsAt <= now) &&
    // It has not ended
    (!offer.endsAt || offer.endsAt > now) &&
    // It still has uses left
    (offer.maxUses === null || offer.uses < offer.maxUses) &&
    // It is for everyone, or for this user
    (!offer.userId || offer.userId === userId)
  );
}

/** The price after a discount, in whole millimes (never below 0). */
// Applies a percentage discount (whole millimes, never below 0)
export function discounted(amount, percentOff) {
  // price x (100 - percent) / 100, rounded
  return Math.max(0, Math.round((amount * (100 - percentOff)) / 100));
}

/**
 * Finds the offer for this checkout: the typed code if there is one (an unknown or expired code is
 * an error), otherwise the best automatic offer for this user. Returns null when nothing applies.
 */
// Finds the offer for a checkout
export async function findOffer({ code, interval, userId, now = new Date(), session }) {
  // The user typed a code
  if (code) {
    // Find the offer with this code
    const offer = await collections.offers.findOne({ code }, { session });
    // Not found or not usable?
    if (!offer || !isUsable(offer, interval, userId, now)) {
      // Refuse the code
      throw new ApiError("INVALID_PROMO", "This promo code is not valid for this plan.");
    }
    // Return the offer
    return offer;
  }
  // No code: look for automatic offers
  const automatic = await collections.offers
    // No code, active, for everyone or for this user
    .find({ code: null, active: true, $or: [{ userId: null }, { userId }] }, { session })
    // Get them as an array
    .toArray();
  // Keep the usable ones
  const usable = automatic.filter((o) => isUsable(o, interval, userId, now));
  // Biggest discount first
  usable.sort((a, b) => b.percentOff - a.percentOff);
  // Return the best one, or null
  return usable[0] || null;
}

/** "monthly" or "yearly": how an offer names a plan's billing period. */
// Turns a plan's interval into "monthly" or "yearly"
export function intervalOf(plan) {
  // year: yearly, otherwise monthly
  return plan.interval === "year" ? "yearly" : "monthly";
}

/** { planId, interval, originalAmount, amount, offer } — the price the user will pay for this plan. */
// Computes the price the user will pay
export async function quote({ plan, code, userId, session }) {
  // monthly or yearly
  const interval = intervalOf(plan);
  // Price of the plan in the database
  const originalAmount = plan.price;
  // Find an offer (error if the code is bad)
  const offer = await findOffer({ code, interval, userId, session });
  // Return the quote
  return {
    // Plan id
    planId: plan._id,
    // Billing period
    interval,
    // Price before discount
    originalAmount,
    // Price after discount
    amount: offer ? discounted(originalAmount, offer.percentOff) : originalAmount,
    // Offer details (or null)
    offer: offer ? publicOffer(offer) : null,
  };
}

/** What a user may see of an offer (no usage counters, no target user). */
// Offer fields a user may see
export function publicOffer(offer) {
  // No usage counters, no target user
  return { _id: offer._id, name: offer.name, code: offer.code, percentOff: offer.percentOff, endsAt: offer.endsAt };
}

/**
 * Inside the checkout transaction: counts one use. The condition is checked by MongoDB in the same
 * write, so two people cannot both take the last use of a limited offer.
 */
// Counts one use of the offer, inside the payment transaction
export async function useOffer(offer, session) {
  // Increase the counter only if conditions are true
  const result = await collections.offers.updateOne(
    // Active and still has uses left (checked in the same write)
    { _id: offer._id, active: true, $or: [{ maxUses: null }, { $expr: { $lt: ["$uses", "$maxUses"] } }] },
    // Add 1 use
    { $inc: { uses: 1 } },
    // Inside the transaction
    { session }
  );
  // Nothing changed: the last use was just taken
  if (result.modifiedCount !== 1) throw new ApiError("INVALID_PROMO", "This offer has just run out. Please try again.");
}
