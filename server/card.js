// Checks a card typed into the SIMULATED checkout. No real payment network is contacted and no
// money moves. The full card number and the CVC are only checked here, in memory: they are never
// stored, logged or sent back. What is kept is the brand and the last 4 digits, like a receipt.
//
// Test cards (the same numbers payment companies use for testing):
//   4242 4242 4242 4242   payment succeeds
//   4000 0000 0000 0002   declined by the bank
//   4000 0000 0000 9995   declined: insufficient funds
//   9788 0000 0000 0009   e-DINAR (Tunisian card; in this simulation e-DINAR numbers start with 9788)
// Any other valid card number succeeds too, so the demo also works with a made-up Visa or Mastercard.
// Error with a code
import { ApiError } from "./errors.js";

// Test cards that are refused, with their message
const DECLINED = {
  // Refused by the bank
  "4000000000000002": "Your card was declined by the bank. Try another card.",
  // Not enough money
  "4000000000009995": "Your card has insufficient funds. Try another card.",
};

/** Luhn checksum: catches typos in a card number (every real card number passes it). */
// Luhn check: catches typos in a card number
export function luhn(digits) {
  // Running total
  let sum = 0;
  // Go through the digits
  for (let i = 0; i < digits.length; i += 1) {
    // Take digits from right to left
    let d = Number(digits[digits.length - 1 - i]);
    // Every second digit...
    if (i % 2 === 1) {
      // ...is doubled
      d *= 2;
      // If over 9, subtract 9
      if (d > 9) d -= 9;
    }
    // Add it to the total
    sum += d;
  }
  // Valid if the total ends with 0
  return sum % 10 === 0;
}

// Finds the card brand from the first digits
export function brandOf(digits) {
  // 9788...: e-DINAR (Tunisian card, in this simulation)
  if (/^9788/.test(digits)) return "e-DINAR";
  // 4...: Visa
  if (/^4/.test(digits)) return "Visa";
  // 51-55 or 22-27...: Mastercard
  if (/^(5[1-5]|2[2-7])/.test(digits)) return "Mastercard";
  // 34 or 37...: American Express
  if (/^3[47]/.test(digits)) return "American Express";
  // Anything else
  return "Card";
}

// Shortcut to create an INVALID_CARD error
const invalid = (message) => new ApiError("INVALID_CARD", message);

/**
 * Validates the card fields and returns only what may be kept: { brand, last4, holder }.
 * Throws INVALID_CARD for a typo, PAYMENT_DECLINED for a test card that is refused.
 */
// Checks the card and returns only what may be kept
export function checkCard(card, now = new Date()) {
  // No card object: refuse
  if (!card || typeof card !== "object" || Array.isArray(card)) throw invalid("Enter your card details.");
  // Find fields that are not allowed
  const extra = Object.keys(card).filter((k) => !["number", "expMonth", "expYear", "cvc", "holder"].includes(k));
  // Unexpected field: refuse
  if (extra.length) throw invalid("Unexpected card field.");

  // Clean the card holder name
  const holder = typeof card.holder === "string" ? card.holder.trim().replace(/\s+/g, " ") : "";
  // Name too short, too long or with < >: refuse
  if (holder.length < 2 || holder.length > 60 || /[<>\u0000-\u001F]/.test(holder)) throw invalid("Enter the name on the card.");

  // Card number without spaces or dashes
  const digits = typeof card.number === "string" ? card.number.replace(/[\s-]/g, "") : "";
  // Not 13-19 digits or fails Luhn: refuse
  if (!/^\d{13,19}$/.test(digits) || !luhn(digits)) throw invalid("This card number is not valid. Check it and try again.");

  // Expiry month as a number
  const month = Number(card.expMonth);
  // Expiry year as a number
  let year = Number(card.expYear);
  // "27" becomes 2027
  if (year < 100) year += 2000;
  // Bad month or year: refuse
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year)) throw invalid("Enter the expiry date as MM/YY.");
  // Last second of the expiry month
  const lastDayOfExpiry = new Date(year, month, 0, 23, 59, 59);
  // Already expired: refuse
  if (lastDayOfExpiry < now) throw invalid("This card has expired.");
  // More than 20 years ahead: refuse
  if (year > now.getFullYear() + 20) throw invalid("Enter the expiry date as MM/YY.");

  // Card brand
  const brand = brandOf(digits);
  // Amex CVC has 4 digits, others 3
  const cvcLength = brand === "American Express" ? 4 : 3;
  // CVC missing or wrong length?
  if (typeof card.cvc !== "string" || !new RegExp(`^\\d{${cvcLength}}$`).test(card.cvc)) {
    // Refuse
    throw invalid(`Enter the ${cvcLength}-digit security code (CVC).`);
  }

  // Keep only brand, last 4 digits and holder (never the full number or CVC)
  const kept = { brand, last4: digits.slice(-4), holder };
  // Test card that is refused: payment declined (402)
  if (DECLINED[digits]) throw new ApiError("PAYMENT_DECLINED", DECLINED[digits], { card: { brand, last4: kept.last4 } });
  // Card accepted
  return kept;
}
