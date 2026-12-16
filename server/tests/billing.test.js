// Unit tests of the plans, the card checks of the simulated checkout and the CSV export: `npm test`.
// Node's built-in test runner
import { test } from "node:test";
// Assertion helpers (strict)
import assert from "node:assert/strict";
// Card functions to test
import { checkCard, luhn } from "../card.js";
// Plan functions to test
import { historyStart, perksOf, planOf } from "../plans.js";
// Payment display functions to test
import { paymentStatus, publicPayment } from "../subscriptions.js";
// CSV cell function to test
import { csvCell } from "../routes/transactions.js";
// Discount function to test
import { discounted } from "../offers.js";

// Test: discounts in whole millimes
test("offers: the discount is computed in whole millimes", () => {
  // 20 % off 99.000
  assert.equal(discounted(99_000, 20), 79_200);
  // Rounded to a whole millime
  assert.equal(discounted(9_900, 33), 6_633);
  // 100 % off = 0
  assert.equal(discounted(9_900, 100), 0);
});

const now = new Date(2026, 10, 27); // 27 Nov 2026
// Builds a test card (Visa 4242), with optional changes
const card = (extra = {}) => ({ number: "4242 4242 4242 4242", expMonth: "12", expYear: "30", cvc: "123", holder: "Amine Ben Ali", ...extra });

// Test: who is Premium
test("plan: free by default, premium while paid, admins always premium", () => {
  // Normal user: free
  assert.equal(planOf({ role: "user" }), "free");
  assert.equal(planOf({ role: "user", isPremium: true }), "premium"); // an active subscription
  // Not paid: free
  assert.equal(planOf({ role: "user", isPremium: false }), "free");
  // Admin: premium
  assert.equal(planOf({ role: "admin" }), "premium");
  // Free: 3 accounts
  assert.equal(perksOf({ role: "user" }).maxOpenAccounts, 3);
  // Admin: 365-day chart
  assert.deepEqual(perksOf({ role: "admin" }).chartDays, [30, 90, 365]);
});

// Test: free history start
test("plan: free history starts on the 1st of the month two months back", () => {
  // Free: from Sep 1
  assert.deepEqual(historyStart(perksOf({ role: "user" }, now), now), new Date(2026, 8, 1));
  // Premium: no limit
  assert.equal(historyStart(perksOf({ role: "admin" }, now), now), null);
});

// Test: payments shown safely
test("payments: older records are shown safely, never with the full card", () => {
  // succeeded = paid
  assert.equal(paymentStatus("succeeded"), "paid");
  // declined = declined
  assert.equal(paymentStatus("declined"), "declined");
  // Old record without card
  const old = publicPayment({ _id: "pay_x", amount: 120000, status: "succeeded" });
  // Card shown as null
  assert.equal(old.card, null);
  // Status paid
  assert.equal(old.status, "paid");
  // Record with a card
  const p = publicPayment({ _id: "pay_y", amount: 9000, interval: "year", status: "succeeded", card: { brand: "Visa", last4: "4242" }, holder: "A" });
  // Interval name
  assert.equal(p.interval, "yearly");
  // Holder name is never sent
  assert.equal("holder" in p, false);
});

// Test: Luhn check
test("card: Luhn catches a typo", () => {
  // Valid number
  assert.equal(luhn("4242424242424242"), true);
  // One digit wrong
  assert.equal(luhn("4242424242424241"), false);
});

// Test: what is kept from a card
test("card: a valid card keeps only brand, last 4 and holder", () => {
  // Check the test card
  const kept = checkCard(card(), now);
  // Only brand, last 4 and holder
  assert.deepEqual(kept, { brand: "Visa", last4: "4242", holder: "Amine Ben Ali" });
  assert.equal(JSON.stringify(kept).includes("123"), false); // the CVC is never kept
  // e-DINAR brand detected
  assert.equal(checkCard(card({ number: "9788 0000 0000 0009" }), now).brand, "e-DINAR");
});

// Test: bad cards are refused
test("card: bad number, expired, bad CVC and extra fields are refused", () => {
  // Helper: returns "ok" or the error code
  const code = (c) => {
    // Try
    try {
      // Check the card
      checkCard(c, now);
      // Valid
      return "ok";
    // Refused
    } catch (err) {
      // Error code
      return err.code;
    }
  };
  // Bad number
  assert.equal(code(card({ number: "4242424242424241" })), "INVALID_CARD");
  // Expired
  assert.equal(code(card({ expMonth: "10", expYear: "26" })), "INVALID_CARD");
  // CVC too short
  assert.equal(code(card({ cvc: "12" })), "INVALID_CARD");
  assert.equal(code(card({ amount: 1 })), "INVALID_CARD"); // the price never comes from the browser
  // HTML in the name
  assert.equal(code(card({ holder: "<script>" })), "INVALID_CARD");
  // Declined test card
  assert.equal(code(card({ number: "4000000000000002" })), "PAYMENT_DECLINED");
  // Insufficient funds test card
  assert.equal(code(card({ number: "4000000000009995" })), "PAYMENT_DECLINED");
});

// Test: CSV cells
test("csv: formulas are neutralised, commas and quotes are escaped", () => {
  // Formula neutralised and quoted
  assert.equal(csvCell("=HYPERLINK(\"http://evil\")"), "\"'=HYPERLINK(\"\"http://evil\"\")\"");
  // + neutralised
  assert.equal(csvCell("+1"), "'+1");
  // Comma: quoted
  assert.equal(csvCell("Rent, May"), "\"Rent, May\"");
  assert.equal(csvCell("-12.500", true), "-12.500"); // real numbers stay numbers
});
