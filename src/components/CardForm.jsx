// The payment pieces shared by the sign-up form and the Premium pages, laid out like the checkout of
// a streaming service: the chosen plan with a "Change" link, the card, a promo code and the terms.
//   Checkout       the whole payment block (controlled: the page keeps its value)
//   PaymentResult  the "Payment successful" / "Payment failed" screen
// The plans and their prices come from the server (admins can edit them). The server checks the
// card and decides the price, with any discount; nothing here is trusted by it.
// The two allowed hooks
import { useEffect, useState } from "react";
// API: price quote and plans
import { getQuote, getSubscriptionPlans } from "../services/index.js";
// SVG icons
import Icon from "./Icon.jsx";
// Date formatting
import { formatDayYear } from "../utils/dates.js";
// Money formatting
import { formatTnd } from "../utils/money.js";

// An empty card form
export const EMPTY_CARD = { holder: "", number: "", expiry: "", cvc: "" };
// An empty checkout (no plan, empty card, no promo)
export const EMPTY_CHECKOUT = { planId: "", card: EMPTY_CARD, promo: null }; // promo: { code, percentOff, name }

// Text after the price: "/ month" or "/ year"
const PER = { month: "month", year: "year" };
// Name of each billing period
const INTERVAL_LABEL = { monthly: "Premium monthly", yearly: "Premium yearly" };

// "4242424242424242" -> "4242 4242 4242 4242" while typing.
// Formats a card number as "1234 5678 ..."
function groupDigits(value) {
  // Keep digits only (max 19), add a space every 4
  return value.replace(/\D/g, "").slice(0, 19).replace(/(\d{4})(?=\d)/g, "$1 ");
}
// Expiry typed or pasted as MM/YY: the "/" appears by itself after the month, a month written with
// one digit ("5", "1/30") becomes "05" / "01", and Backspace deletes normally. `deleting` comes
// from the browser (Backspace / Delete), so fast typing and pasting work too.
// Formats the expiry as "MM/YY" while typing
export function formatExpiry(next, deleting = false) {
  // Keep digits and /
  const text = next.replace(/[^\d/]/g, "");
  // Where is the slash?
  const slash = text.indexOf("/");
  // Month part
  let month;
  // Year part
  let year;
  // There is a slash
  if (slash >= 0) {
    // Month = before the slash
    month = text.slice(0, slash).replace(/\//g, "");
    // Year = after the slash
    year = text.slice(slash + 1).replace(/\//g, "");
    // "5" becomes "05"
    if (month.length === 1) month = "0" + month;
  // First digit 2-9: it must be a single-digit month
  } else if (/^[2-9]/.test(text)) {
    month = "0" + text[0]; // no month starts with 2 to 9
    // The rest is the year
    year = text.slice(1);
  // Otherwise
  } else {
    // First two digits are the month
    month = text.slice(0, 2);
    // The rest is the year
    year = text.slice(2);
  }
  // Max 2 digits
  month = month.slice(0, 2);
  // Max 2 digits
  year = year.slice(0, 2);
  // Year typed: "MM/YY"
  if (year) return month + "/" + year;
  // Add the slash after 2 month digits (not while deleting)
  return month.length === 2 && (!deleting || slash >= 0) ? month + "/" : month;
}

/** A message when a complete MM/YY can't be right (bad month, or already past), else "". */
// Returns an error text if the expiry is wrong or past
export function expiryProblem(expiry, now = new Date()) {
  // Must look like MM/YY
  const match = /^(\d{2})\/(\d{2})$/.exec(expiry);
  // Not complete yet: no error
  if (!match) return "";
  // Month
  const month = Number(match[1]);
  // Full year
  const year = 2000 + Number(match[2]);
  // Bad month
  if (month < 1 || month > 12) return "The month must be from 01 to 12.";
  // Already expired
  if (new Date(year, month, 0, 23, 59, 59) < now) return "This card expired in " + match[1] + "/" + year + ". Check the date on your card.";
  // No problem
  return "";
}
// Finds the card brand to light up its logo
function brandOf(number) {
  // Digits only
  const digits = number.replace(/\D/g, "");
  // 9788...: e-DINAR
  if (/^9788/.test(digits)) return "edinar";
  // 4...: Visa
  if (/^4/.test(digits)) return "visa";
  // 51-55 or 22-27...: Mastercard
  if (/^(5[1-5]|2[2-7])/.test(digits)) return "mastercard";
  // Unknown
  return "";
}

/** What the API expects: { holder, number, expMonth, expYear, cvc }. */
// Builds what is sent to the server
export function cardPayload(card) {
  // Split "MM/YY"
  const [expMonth = "", expYear = ""] = card.expiry.split("/");
  // Holder, number, month, year, CVC
  return { holder: card.holder, number: card.number, expMonth, expYear, cvc: card.cvc };
}

/** True when every card box has something in it (the server does the real checks). */
// True when every card field is filled
export function cardFilled(card) {
  // All four fields not empty
  return Boolean(card.holder.trim() && card.number.trim() && card.expiry.trim() && card.cvc.trim());
}

/** The yearly plan with a badge if there is one, otherwise the first plan. */
// Plan chosen by default
export function defaultPlanId(plans) {
  // The one with a badge, else yearly, else the first
  const pick = plans.find((p) => p.badge) || plans.find((p) => p.interval === "year") || plans[0];
  // Its id
  return pick ? pick._id : "";
}

/**
 * The chosen plan with the price to show: the promo code wins over the automatic offer.
 * Same rounding as the server (server/offers.js).
 */
// Price to show for the chosen plan and promo
export function priceFor(plans, value) {
  // The chosen plan (or the first)
  const plan = plans.find((p) => p._id === value.planId) || plans[0];
  // No plan: null
  if (!plan) return null;
  // A promo code is applied?
  if (value.promo) {
    // Compute the discounted price
    return { ...plan, amount: Math.max(0, Math.round((plan.originalAmount * (100 - value.promo.percentOff)) / 100)), offer: value.promo };
  }
  // Otherwise the plan as it is
  return plan;
}

// Logos of accepted cards; the typed brand stays bright
function CardLogos({ active }) {
  // What is shown
  return (
    // Logo row
    <div className="card-logos" aria-label="Accepted cards: Visa, Mastercard, e-DINAR">
      {/* For each brand: */}
      {[
        // Visa
        ["visa", "VISA"],
        // Mastercard
        ["mastercard", "Mastercard"],
        // e-DINAR
        ["edinar", "e-DINAR"],
      // Show its logo
      ].map(([id, label]) => (
        // Dim the others when a brand is typed
        <span key={id} className={"card-logo card-logo--" + id + (active && active !== id ? " card-logo--dim" : "")} aria-hidden="true">
          {/* Brand name */}
          {label}
        </span>
      ))}
    </div>
  );
}

/**
 * The checkout block. value: { planId, card, promo }; onChange(nextValue).
 * loggedIn: false before sign-up (uses the public price list).
 * onPlans: receives the loaded plans, so the page can show the total on its button.
 */
// Card checkout form (used at sign-up and on the plan page)
export function Checkout({ value, onChange, loggedIn = true, idPrefix = "card", step = null, onPlans }) {
  // Plans from the server
  const [plans, setPlans] = useState(null);
  // Error while loading the plans
  const [loadError, setLoadError] = useState("");
  // Is the plan picker open?
  const [changing, setChanging] = useState(false);
  // Is the promo field open?
  const [promoOpen, setPromoOpen] = useState(false);
  // Promo code typed
  const [promoInput, setPromoInput] = useState("");
  // Promo error
  const [promoError, setPromoError] = useState("");
  // True while checking a promo code
  const [checking, setChecking] = useState(false);

  // Load the plans
  useEffect(() => {
    // Ignore the answer if the component is gone
    let cancelled = false;
    // Ask the server (public or private route)
    getSubscriptionPlans({ loggedIn })
      // Got them
      .then((res) => {
        // Too late: stop
        if (cancelled) return;
        // Save the plans
        setPlans(res.plans);
        // Give them to the parent if it wants them
        if (onPlans) onPlans(res.plans);
        // No valid plan chosen: pick the default one
        if (!res.plans.some((p) => p._id === value.planId)) onChange({ ...value, planId: defaultPlanId(res.plans), promo: null });
      })
      // Error
      .catch((err) => {
        // Show it
        if (!cancelled) setLoadError(err.message);
      });
    // When the component goes away
    return () => {
      // Ignore the late answer
      cancelled = true;
    };
  // Run again if logged-in state changes
  }, [loggedIn]);

  // Loading failed
  if (loadError) {
    // Show the error
    return (
      // Error text
      <p className="form-error" role="alert">
        {/* Warning icon */}
        <Icon name="warning" />
        {loadError}
      </p>
    );
  }
  // Still loading
  if (!plans) return <p className="muted">Loading the plans…</p>;
  // No plan available
  if (plans.length === 0) return <p className="muted">No plan is available right now.</p>;

  // Changes one card field
  const setCard = (field, v) => onChange({ ...value, card: { ...value.card, [field]: v } });
  // Price to show
  const shown = priceFor(plans, value);
  // Brand of the typed number
  const brand = brandOf(value.card.number);
  // "month", "year" or "N days"
  const per = PER[shown.interval] || shown.days + " days";

  // Checks a promo code with the server
  async function applyPromo(code, planId = value.planId) {
    // Clear the old error
    setPromoError("");
    // Show "Checking…"
    setChecking(true);
    // Try
    try {
      // Ask the server for the price with this code
      const q = await getQuote({ planId, code, loggedIn });
      // Valid: save the promo
      onChange({ ...value, planId, promo: { code: q.offer.code, percentOff: q.offer.percentOff, name: q.offer.name } });
      // Close the promo field
      setPromoOpen(false);
      // Clear the input
      setPromoInput("");
    // Invalid code
    } catch (err) {
      // Show the error
      setPromoError(err.message);
      // Still switch plan, without the promo
      if (planId !== value.planId) onChange({ ...value, planId, promo: null });
    // Always
    } finally {
      // Stop "Checking…"
      setChecking(false);
    }
  }

  // Chooses another plan
  function choosePlan(planId) {
    // Close the plan picker
    setChanging(false);
    // Promo applied: check it again for the new plan
    if (value.promo) applyPromo(value.promo.code, planId); // the code may only cover some plans
    // Otherwise just change the plan
    else onChange({ ...value, planId });
  }

  // What is shown
  return (
    // Checkout box
    <div className="checkout">
      {/* Step text if given */}
      {step && <p className="checkout__step">{step}</p>}
      {/* Title */}
      <h3 className="checkout__title">Set up your credit or debit card</h3>
      {/* Card logos */}
      <CardLogos active={brand} />

      {/* Card fields */}
      <div className="card-fields">
        {/* Card number label */}
        <label className="field" htmlFor={idPrefix + "-number"}>
          Card number
          {/* Number with a lock icon */}
          <span className="card-number">
            {/* Card number input */}
            <input
              // Id
              id={idPrefix + "-number"}
              // CSS class
              className="input num"
              // Number keyboard on phones
              inputMode="numeric"
              // Browser autofill
              autoComplete="cc-number"
              // Current value
              value={value.card.number}
              // Format while typing
              onChange={(e) => setCard("number", groupDigits(e.target.value))}
              // Example
              placeholder="1234 5678 9012 3456"
            />
            {/* Lock icon */}
            <Icon name="lock" size={14} />
          </span>
        </label>
        {/* Expiry and CVV on one row */}
        <div className="card-fields__row">
          {/* Expiry label */}
          <label className="field" htmlFor={idPrefix + "-exp"}>
            Expiration date
            {/* Expiry input (formatted MM/YY) */}
            <input id={idPrefix + "-exp"} className="input num" inputMode="numeric" autoComplete="cc-exp" value={value.card.expiry} onChange={(e) => setCard("expiry", formatExpiry(e.target.value, String(e.nativeEvent.inputType || "").startsWith("delete")))} placeholder="MM/YY" aria-invalid={expiryProblem(value.card.expiry) ? "true" : "false"} maxLength={5} />
            {/* Show an error if the expiry is wrong */}
            {expiryProblem(value.card.expiry) && <span className="field-error">{expiryProblem(value.card.expiry)}</span>}
          </label>
          {/* CVV label */}
          <label className="field" htmlFor={idPrefix + "-cvc"}>
            CVV
            {/* CVV input */}
            <input
              // Id
              id={idPrefix + "-cvc"}
              // CSS class
              className="input num"
              // Number keyboard
              inputMode="numeric"
              // Browser autofill
              autoComplete="cc-csc"
              // Current value
              value={value.card.cvc}
              // Digits only, max 4
              onChange={(e) => setCard("cvc", e.target.value.replace(/\D/g, "").slice(0, 4))}
              // Hint
              placeholder="3 digits on the back"
            />
          </label>
        </div>
        {/* Name label */}
        <label className="field" htmlFor={idPrefix + "-holder"}>
          Name on card
          {/* Name input */}
          <input id={idPrefix + "-holder"} className="input" autoComplete="cc-name" value={value.card.holder} onChange={(e) => setCard("holder", e.target.value)} placeholder="As written on the card" />
        </label>
      </div>

      {/* Price summary */}
      <div className="plan-summary">
        {/* Main part */}
        <div className="plan-summary__main">
          {/* Price */}
          <p className="plan-summary__price">
            {/* Old price crossed out if discounted */}
            {shown.amount !== shown.originalAmount && <s className="muted">{formatTnd(shown.originalAmount)}</s>} <span className="num">{formatTnd(shown.amount)}</span>/{per}
          </p>
          {/* Plan name */}
          <p className="plan-summary__name">{shown.name}</p>
          {/* Offer applied? */}
          {shown.offer && (
            // Offer line
            <p className="plan-summary__offer">
              {/* Check icon and offer details */}
              <Icon name="check" size={12} /> {shown.offer.name}: −{shown.offer.percentOff}%{shown.offer.code ? " with " + shown.offer.code : ""}
              {/* A typed promo can be removed */}
              {value.promo && (
                // Remove button
                <button type="button" className="link-button small" onClick={() => onChange({ ...value, promo: null })}>
                  Remove
                </button>
              )}
            </p>
          )}
        </div>
        {/* More than one plan: allow changing */}
        {plans.length > 1 && (
          // Change button
          <button type="button" className="link-button plan-summary__change" onClick={() => setChanging(!changing)} aria-expanded={changing}>
            Change
          </button>
        )}
      </div>
      {/* Plan picker */}
      {changing && (
        // Group of options
        <div className="interval-pick" role="group" aria-label="Choose a plan">
          {/* One button per plan */}
          {plans.map((p) => (
            // Plan option
            <button key={p._id} type="button" className="interval-pick__option" aria-pressed={value.planId === p._id} onClick={() => choosePlan(p._id)}>
              {/* Label */}
              <span className="interval-pick__label">
                {/* Plan name */}
                {p.name}
                {/* Badge if any */}
                {p.badge && <span className="plan-save">{p.badge}</span>}
              </span>
              {/* Price */}
              <span className="interval-pick__price num">
                {/* Price per period */}
                {formatTnd(p.amount)} / {PER[p.interval] || p.days + " days"}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Promo field open? */}
      {promoOpen ? (
        // Promo box
        <div className="promo">
          {/* Promo label */}
          <label className="field" htmlFor={idPrefix + "-promo"}>
            Promo code
            {/* Input + button */}
            <span className="promo__row">
              {/* Promo input */}
              <input
                // Id
                id={idPrefix + "-promo"}
                // CSS class
                className="input"
                // Value
                value={promoInput}
                // When typing:
                onChange={(e) => {
                  // Capitals and digits only, max 20
                  setPromoInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20));
                  // Clear the error
                  setPromoError("");
                }}
                // Example
                placeholder="WELCOME20"
              />
              {/* Apply button (needs 3 characters) */}
              <button type="button" className="btn btn--small" disabled={checking || promoInput.length < 3} onClick={() => applyPromo(promoInput)}>
                {/* Text while checking */}
                {checking ? "Checking…" : "Apply"}
              </button>
            </span>
          </label>
          {/* Promo error? */}
          {promoError && (
            // Error text
            <p className="form-error" role="alert">
              {/* Warning icon */}
              <Icon name="warning" />
              {promoError}
            </p>
          )}
        </div>
      // Promo field closed
      ) : (
        // No promo applied yet:
        !value.promo && (
          // Link to open the promo field
          <button type="button" className="link-button promo__open" onClick={() => setPromoOpen(true)}>
            Have a promo code?
          </button>
        )
      )}

      {/* Terms text */}
      <p className="checkout__terms">
        By clicking the button below, you agree that TuniBudget will charge <strong>{formatTnd(shown.amount)}</strong> for {shown.days} days of Premium. You can cancel the
        renewal at any time from <em>My plan</em>; Premium then stays until the end of the period.
      </p>
      {/* Security note */}
      <p className="checkout__secure">
        {/* Lock icon */}
        <Icon name="lock" size={12} /> Secure, encrypted payment. Your full card number is never stored.
      </p>
    </div>
  );
}

/**
 * result: { ok: true, payment } or { ok: false, message, card }.
 * The buttons are given by the page: onPrimary / onSecondary.
 */
// Shows the result of a payment (success or failure)
export function PaymentResult({ result, primaryLabel, onPrimary, secondaryLabel, onSecondary }) {
  // The payment
  const p = result.payment;
  // What is shown
  return (
    // Green box if ok, red if failed
    <section className={"panel payment-result" + (result.ok ? " payment-result--ok" : " payment-result--failed")} role="status" aria-live="polite">
      {/* Big icon */}
      <span className="payment-result__icon" aria-hidden="true">
        {/* Check or cross */}
        <Icon name={result.ok ? "check" : "cross"} size={34} />
      </span>
      {/* Title */}
      <h1 className="payment-result__title">{result.ok ? "Payment successful" : "Payment failed"}</h1>
      {/* Message */}
      <p className="payment-result__text">{result.ok ? "Welcome to TuniBudget Premium! Every Premium feature is unlocked." : result.message}</p>

      {/* Success? */}
      {result.ok ? (
        // Receipt
        <dl className="payment-result__receipt">
          {/* Row */}
          <div>
            {/* Label */}
            <dt>Plan</dt>
            {/* Plan name */}
            <dd>{p.planName || INTERVAL_LABEL[p.interval] || "Premium"}</dd>
          </div>
          {/* Offer used? */}
          {p.offer && (
            // Row
            <div>
              {/* Label */}
              <dt>Offer</dt>
              <dd>
                {p.offer.name} (−{p.offer.percentOff}%)
              </dd>
            </div>
          )}
          {/* Row */}
          <div>
            {/* Label */}
            <dt>Amount paid</dt>
            {/* Amount paid */}
            <dd className="num">{formatTnd(p.amount)}</dd>
          </div>
          {/* Card info? */}
          {p.card && (
            // Row
            <div>
              {/* Label */}
              <dt>Card</dt>
              <dd>
                {p.card.brand} •••• <span className="num">{p.card.last4}</span>
              </dd>
            </div>
          )}
          {/* End date? */}
          {p.periodEnd && (
            // Row
            <div>
              {/* Label */}
              <dt>Premium until</dt>
              {/* End date */}
              <dd>{formatDayYear(p.periodEnd)}</dd>
            </div>
          )}
          {/* Row */}
          <div>
            {/* Label */}
            <dt>Receipt</dt>
            {/* Payment id */}
            <dd className="num small">{p._id}</dd>
          </div>
        </dl>
      // Failure
      ) : (
        // Card info?
        result.card && (
          // Card brand and last 4 digits
          <p className="muted small">
            {result.card.brand} •••• <span className="num">{result.card.last4}</span> · no money was taken
          </p>
        )
      )}

      {/* Buttons */}
      <div className="payment-result__actions">
        {/* Main button */}
        <button type="button" className="btn btn--primary" onClick={onPrimary}>
          {/* Its text */}
          {primaryLabel}
        </button>
        {/* Second button if given */}
        {secondaryLabel && (
          // The button
          <button type="button" className="btn" onClick={onSecondary}>
            {/* Its text */}
            {secondaryLabel}
          </button>
        )}
      </div>
    </section>
  );
}
