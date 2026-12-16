// The two allowed hooks
import { useEffect, useState } from "react";
// API: cancel, checkout, my subscription, renew
import { cancelSubscription, checkout, getMySubscription, renewSubscription } from "../services/index.js";
// Date formatting
import { formatDayYear } from "../utils/dates.js";
// Money helpers
import { formatMillimes, formatTnd } from "../utils/money.js";
// SVG icons
import Icon from "../components/Icon.jsx";
// Card checkout form, payment result and helpers
import { Checkout, EMPTY_CHECKOUT, PaymentResult, cardPayload, priceFor } from "../components/CardForm.jsx";
// Error and loading messages
import { ErrorState, Loading } from "../components/StateMessage.jsx";

// Free vs Premium features (for the cards and the table)
const FEATURES = [
  // Accounts
  { label: "Open accounts", free: "Up to 3", premium: "Unlimited" },
  // History
  { label: "History", free: "Last 3 months", premium: "Full history" },
  // CSV export
  { label: "Export to CSV", free: false, premium: true },
  // Budgets
  { label: "Budgets", free: "Current month", premium: "Any month" },
  // Copy budgets
  { label: "Copy last month's budgets", free: false, premium: true },
  // Chart ranges
  { label: "Balance chart", free: "30 / 90 days", premium: "30 / 90 / 365 days" },
  // Analytics
  { label: "Advanced analytics and insights", free: false, premium: true },
  // Goals
  { label: "Savings goals", free: false, premium: true },
  // Reports and search
  { label: "Reports and advanced search", free: false, premium: true },
  // Badge
  { label: "Premium badge", free: false, premium: true },
];

// Shows a table cell: check, dash or text
function Cell({ value }) {
  // true: check icon
  if (value === true) return <Icon name="check" />;
  // false: dash
  if (value === false) return <span className="muted">—</span>;
  // Otherwise the text
  return value;
}

// Title of a payment in the history
function paymentTitle(p) {
  // Plan name
  const plan = p.planName || (p.interval ? "Premium " + p.interval : "Premium");
  // Add brand and last 4 digits if known
  return p.card ? plan + " · " + p.card.brand + " •••• " + p.card.last4 : plan;
}

// "Go Premium" for free users (plans, comparison and the card checkout) and "My plan" for
// subscribers (end date, payments, renew with a card, cancel the renewal).
// initialResult: the payment made during sign-up, shown first as the result screen.
// Plan page: "Go Premium" for free users, "My plan" for Premium users
export default function PlanPage({ user, version, onChange, onUserChange, goTo, initialResult = null, preferredPlanId = "" }) {
  const [mine, setMine] = useState(null); // { isPremium, subscription, payments }
  // Loading error
  const [error, setError] = useState("");
  // Retry counter
  const [attempt, setAttempt] = useState(0);

  const [pay, setPay] = useState({ ...EMPTY_CHECKOUT, planId: preferredPlanId }); // { planId, card, promo }
  // Plans loaded by the checkout
  const [plans, setPlans] = useState(null);
  // Form error
  const [formError, setFormError] = useState("");
  // True while paying
  const [paying, setPaying] = useState(false);
  const [result, setResult] = useState(initialResult); // { ok, payment } or { ok: false, message, card }

  // Show the result screen from its top (the pay button is far down the page).
  // After a payment result, scroll to the top
  useEffect(() => {
    // Scroll up smoothly
    if (result) window.scrollTo({ top: 0, behavior: "smooth" });
  // Run when the result changes
  }, [result]);

  // Load my subscription
  useEffect(() => {
    // Ignore late answers
    let cancelled = false;
    // Clear the error
    setError("");
    // Ask the server
    getMySubscription()
      // Got it
      .then((data) => {
        // Save it
        if (!cancelled) setMine(data);
      })
      // Error
      .catch((err) => {
        // Show it
        if (!cancelled) setError(err.message);
      });
    // When leaving
    return () => {
      // Ignore late answers
      cancelled = true;
    };
  // Reload when data changes or on retry
  }, [version, attempt]);

  // A payment result to show?
  if (result) {
    // Show it instead of the page
    return (
      // Wrapper
      <div className="payment-result-wrap">
        {/* Success? */}
        {result.ok ? (
          // Success screen
          <PaymentResult
            // The result
            result={result}
            // Main button text
            primaryLabel="Open Premium tools"
            // Go to Premium tools
            onPrimary={() => goTo("premium")}
            // Second button text
            secondaryLabel="See my plan"
            // Back to the plan page
            onSecondary={() => setResult(null)}
          />
        // Failure
        ) : (
          // Failure screen
          <PaymentResult
            // The result
            result={result}
            // Main button text
            primaryLabel="Try again"
            // Back to the form
            onPrimary={() => setResult(null)}
            // Second button text
            secondaryLabel="Use another card"
            // Use another card:
            onSecondary={() => {
              // Empty the card
              setPay({ ...pay, card: EMPTY_CHECKOUT.card });
              // Back to the form
              setResult(null);
            }}
          />
        )}
      </div>
    );
  }

  // Error: show it with a retry button
  if (error && !mine) return <ErrorState message={error} onRetry={() => setAttempt(attempt + 1)} />;
  // Still loading
  if (!mine) return <Loading label="Loading your plan" />;

  // Admin?
  const isAdmin = user.role === "admin";
  // Premium now?
  const isPremium = mine.isPremium;
  // Subscription details
  const subscription = mine.subscription;
  // Payments (empty list if none)
  const payments = mine.payments || [];
  // Price to show
  const price = plans ? priceFor(plans, pay) : null;

  // Pays (buy or extend)
  async function submitPayment(event) {
    // Do not reload the page
    event.preventDefault();
    // Clear the old error
    setFormError("");
    // Show "Processing payment"
    setPaying(true);
    // Try
    try {
      // Premium already: renew, otherwise checkout
      const send = isPremium ? renewSubscription : checkout;
      // Send the payment
      const paid = await send({ planId: pay.planId, card: cardPayload(pay.card), promoCode: pay.promo ? pay.promo.code : "" });
      // Empty the card, keep the plan
      setPay({ ...EMPTY_CHECKOUT, planId: pay.planId });
      // Update the user (now Premium)
      onUserChange(paid.user);
      // Show the success screen
      setResult({ ok: true, payment: paid.payment });
      // Reload data
      onChange();
    // Failed
    } catch (err) {
      // Form problem?
      if (["INVALID_CARD", "VALIDATION_ERROR", "INVALID_PROMO", "PLAN_NOT_FOUND"].includes(err.code)) {
        setFormError(err.message); // fix it in the form
      // Payment problem
      } else {
        // Clear the CVC
        setPay({ ...pay, card: { ...pay.card, cvc: "" } });
        // Show the failure screen
        setResult({ ok: false, message: err.message, card: err.card || null });
        // Declined: reload so it shows in the list
        if (err.code === "PAYMENT_DECLINED") onChange(); // the refused attempt appears in the list
      }
    // Always
    } finally {
      // Enable the button again
      setPaying(false);
    }
  }

  // Cancels the renewal
  async function handleCancel() {
    // Clear the error
    setFormError("");
    // Try
    try {
      // Ask the server
      const res = await cancelSubscription();
      // Update the user
      onUserChange(res.user);
      // Reload data
      onChange();
    // Failed
    } catch (err) {
      // Show the error
      setFormError(err.message);
    }
  }

  // The pay button
  const payButton = (
    // Disabled while paying or without a price
    <button type="submit" className="btn btn--primary btn--block" disabled={paying || !price}>
      {/* Paying? */}
      {paying ? (
        // Animated text
        <span className="paying">
          Processing payment<span className="paying__dots" aria-hidden="true" />
        </span>
      // Not paying
      ) : (
        // "Start Premium · 120.000 TND"
        (isPremium ? "Extend Premium" : "Start Premium") + (price ? " · " + formatTnd(price.amount) : "")
      )}
    </button>
  );

  // Error line under the form
  const errorLine = formError && (
    // Error text
    <p className="form-error" role="alert">
      {/* Warning icon */}
      <Icon name="warning" />
      {formError}
    </p>
  );

  // Payment history panel
  const paymentList = (
    // Panel
    <section className="panel" aria-labelledby="payments-title">
      {/* Title */}
      <h2 className="panel__title" id="payments-title">
        Payment history
      </h2>
      {/* No payment? */}
      {payments.length === 0 ? (
        // Message
        <p className="muted" style={{ marginTop: 10 }}>
          No payment yet.
        </p>
      // Otherwise a list
      ) : (
        // List
        <ul className="closed-list">
          {/* One row per payment */}
          {payments.map((p) => (
            // Row
            <li key={p._id} className="closed-list__row">
              {/* Text */}
              <div>
                {/* Title */}
                <p style={{ fontWeight: 600 }}>{paymentTitle(p)}</p>
                {/* Details: date, end date, offer */}
                <p className="muted small">
                  {p.createdAt ? formatDayYear(p.createdAt) : ""}
                  {p.status === "paid" && p.periodEnd ? " · until " + formatDayYear(p.periodEnd) : ""}
                  {p.offer ? " · " + p.offer.name + " −" + p.offer.percentOff + "%" : ""}
                </p>
              </div>
              {/* Right side */}
              <div className="row">
                {/* Paid or declined badge */}
                <span className={"badge " + (p.status === "paid" ? "badge--ok" : "badge--exceeded")}>{p.status === "paid" ? "Paid" : "Declined"}</span>
                {/* Amount */}
                <p className="num neutral">{formatTnd(p.amount)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  // ----- Premium users and admins: "My plan" -----
  // Premium user or admin: "My plan" view
  if (isPremium || isAdmin) {
    // Renewal cancelled?
    const cancelled = subscription && subscription.status === "cancelled";
    // What is shown
    return (
      <>
        {/* Page header */}
        <div className="page-header">
          {/* Title block */}
          <div>
            {/* Title */}
            <h1 className="page-title">My plan</h1>
          </div>
          {/* Go to Premium tools */}
          <button type="button" className="btn" onClick={() => goTo("premium")}>
            Open Premium tools
          </button>
        </div>
        {/* Two columns */}
        <div className="columns">
          {/* Left column */}
          <div className="grow-wide stack">
            {/* Plan card */}
            <article className="panel tb-plan-card tb-plan-card--premium" aria-labelledby="my-plan">
              {/* Header */}
              <div className="tb-plan-card__head">
                {/* Plan name */}
                <h2 className="panel__title" id="my-plan">
                  {isPremium && subscription ? subscription.planName : "Premium"}
                </h2>
                {/* Admin, Cancelled or Active badge */}
                <span className="premium-badge">{isAdmin ? "Admin" : cancelled ? "Cancelled" : "Active"}</span>
              </div>
              {/* Status text */}
              <p className="tb-plan-card__price">
                {/* Admin without subscription? */}
                {isAdmin && !isPremium
                  ? "Included with your admin account"
                  // Cancelled?
                  : cancelled
                    ? "Renewal cancelled · Premium until " + formatDayYear(subscription.expiresAt)
                    : "Active until " + formatDayYear(subscription.expiresAt)}
              </p>
              {/* Features */}
              <ul className="tb-plan-card__list">
                {/* One item per feature */}
                {FEATURES.map((f) => (
                  // Item
                  <li key={f.label}>
                    {/* Check icon */}
                    <Icon name="check" />
                    {f.premium === true ? f.label : f.label + ": " + f.premium}
                  </li>
                ))}
              </ul>
            </article>
            {/* Payment history (not for admins) */}
            {!isAdmin && paymentList}
          </div>
          {/* Not admin: extend form */}
          {!isAdmin && (
            // Form
            <form className="panel side-form" onSubmit={submitPayment} noValidate aria-labelledby="extend-title">
              {/* Title */}
              <h2 className="panel__title" id="extend-title">
                Extend Premium
              </h2>
              {/* Card checkout */}
              <Checkout value={pay} onChange={setPay} onPlans={setPlans} idPrefix="extend" />
              {/* Error line */}
              {errorLine}
              {/* Pay button */}
              {payButton}
              {/* Not cancelled yet: show the cancel link */}
              {!cancelled && (
                // Cancel link
                <button type="button" className="link-button muted small" onClick={handleCancel}>
                  Cancel the renewal
                </button>
              )}
            </form>
          )}
        </div>
      </>
    );
  }

  // ----- Free users: plans, comparison and checkout -----
  // Free user: "Go Premium" view
  return (
    <>
      {/* Page header */}
      <div className="page-header">
        {/* Title block */}
        <div>
          {/* Title */}
          <h1 className="page-title">Go Premium</h1>
        </div>
      </div>

      {/* Two columns */}
      <div className="columns">
        {/* Left column */}
        <div className="grow-wide stack">
          {/* Two plan cards */}
          <div className="cards-grid">
            {/* Free card */}
            <article className="panel tb-plan-card tb-plan-card--current" aria-labelledby="plan-free">
              {/* Header */}
              <div className="tb-plan-card__head">
                {/* Title */}
                <h2 className="panel__title" id="plan-free">
                  Free
                </h2>
                {/* Current plan tag */}
                <span className="tag">Your plan</span>
              </div>
              {/* Price */}
              <p className="tb-plan-card__price">
                <span className="tb-plan-card__amount">0</span> TND
              </p>
              {/* Free features */}
              <ul className="tb-plan-card__list">
                {/* Features the free plan has */}
                {FEATURES.filter((f) => f.free).map((f) => (
                  // Item
                  <li key={f.label}>
                    {/* Check icon */}
                    <Icon name="check" />
                    {f.label}: <Cell value={f.free} />
                  </li>
                ))}
              </ul>
            </article>

            {/* Premium card */}
            <article className="panel tb-plan-card tb-plan-card--premium" aria-labelledby="plan-premium">
              {/* Header */}
              <div className="tb-plan-card__head">
                {/* Title */}
                <h2 className="panel__title" id="plan-premium">
                  {/* Plan name */}
                  {price ? price.name : "Premium"}
                </h2>
                {/* Badge */}
                <span className="premium-badge">{price && price.badge ? price.badge : "Premium"}</span>
              </div>
              {/* Price */}
              <p className="tb-plan-card__price">
                {/* Amount */}
                <span className="tb-plan-card__amount">{price ? formatMillimes(price.amount) : "…"}</span> TND{" "}
                {price ? "/ " + (price.interval === "year" ? "year" : price.interval === "month" ? "month" : price.days + " days") : ""}
              </p>
              {/* Premium features */}
              <ul className="tb-plan-card__list">
                {/* Every feature */}
                {FEATURES.map((f) => (
                  // Item
                  <li key={f.label}>
                    {/* Check icon */}
                    <Icon name="check" />
                    {f.premium === true ? f.label : f.label + ": " + f.premium}
                  </li>
                ))}
              </ul>
            </article>
          </div>

          {/* Compare table panel */}
          <section className="panel panel--fit" aria-labelledby="compare-title">
            {/* Title */}
            <h2 className="panel__title" id="compare-title">
              Compare
            </h2>
            {/* Scrollable box */}
            <div className="table-wrap">
              {/* Table */}
              <table className="plan-table">
                {/* Header */}
                <thead>
                  {/* Header row */}
                  <tr>
                    {/* Feature */}
                    <th scope="col">Feature</th>
                    {/* Free */}
                    <th scope="col">Free</th>
                    {/* Premium */}
                    <th scope="col">Premium</th>
                  </tr>
                </thead>
                {/* Body */}
                <tbody>
                  {/* One row per feature */}
                  {FEATURES.map((f) => (
                    // Row
                    <tr key={f.label}>
                      {/* Feature name */}
                      <th scope="row">{f.label}</th>
                      {/* Free cell */}
                      <td>
                        {/* Value */}
                        <Cell value={f.free} />
                      </td>
                      {/* Premium cell */}
                      <td>
                        {/* Value */}
                        <Cell value={f.premium} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Past payments if any */}
          {payments.length > 0 && paymentList}
        </div>

        {/* Payment form */}
        <form className="panel side-form" onSubmit={submitPayment} noValidate aria-label="Payment">
          {/* Card checkout */}
          <Checkout value={pay} onChange={setPay} onPlans={setPlans} idPrefix="pay" />
          {/* Error line */}
          {errorLine}
          {/* Pay button */}
          {payButton}
        </form>
      </div>
    </>
  );
}
