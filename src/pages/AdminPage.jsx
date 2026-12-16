// The two allowed hooks
import { useEffect, useState } from "react";
// Admin API functions
import { createOffer, getAdminOffers, getAdminPayments, getAdminUsers, getAuditLogs, setOfferActive, getSecuritySummary, revokeUserSessions, setUserDisabled } from "../services/index.js";
// Date formatting
import { formatDayYear } from "../utils/dates.js";
// Money formatting
import { formatTnd } from "../utils/money.js";
// Premium badge
import { PremiumBadge } from "../components/PremiumHint.jsx";
// Custom date picker
import DatePicker from "../components/DatePicker.jsx";

// Empty new-offer form
const EMPTY_OFFER = { name: "", code: "", percentOff: "20", monthly: true, yearly: true, endsAt: "", maxUses: "", targetEmail: "" };

// Status of an offer for display
function offerStatus(o) {
  // Paused
  if (!o.active) return { label: "Paused", badge: "badge--near" };
  // Past its end date
  if (o.endsAt && new Date(o.endsAt) < new Date()) return { label: "Ended", badge: "badge--exceeded" };
  // No uses left
  if (o.maxUses !== null && o.uses >= o.maxUses) return { label: "Used up", badge: "badge--exceeded" };
  // Otherwise live
  return { label: "Live", badge: "badge--ok" };
}
// SVG icons
import Icon from "../components/Icon.jsx";
// Subscriptions admin section
import AdminSubscriptions from "../components/AdminSubscriptions.jsx";
// Empty, error and loading messages
import { EmptyState, ErrorState, Loading } from "../components/StateMessage.jsx";

// Security log filters
const LEVELS = [
  // Everything
  { id: "", label: "All" },
  // Blocked events
  { id: "warn", label: "Blocked" },
  // Alerts
  { id: "alert", label: "Alerts" },
];

// Badge color per log level
const LEVEL_BADGES = { info: "badge--ok", warn: "badge--near", alert: "badge--exceeded" };

// Formats a date with the time
function when(date) {
  // No date
  if (!date) return "Never";
  // Make a Date
  const d = new Date(date);
  // "Dec 16, 2026, 09:30 AM"
  return formatDayYear(d) + ", " + d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
}

// "login_failed" becomes "Login failed"
function eventLabel(event) {
  // Replace _ with spaces
  const text = event.replace(/_/g, " ");
  // Capital first letter
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Only shown to admins. The server checks the role again on every call. */
// Admin page
export default function AdminPage({ user, version, onChange, notify }) {
  const [data, setData] = useState(null); // { summary, users, payments, offers }
  const [payer, setPayer] = useState(""); // userId whose payments are shown ("" = everyone)
  // New offer form values
  const [offerForm, setOfferForm] = useState(EMPTY_OFFER);
  // Offer form error
  const [offerError, setOfferError] = useState("");
  // True while creating an offer
  const [savingOffer, setSavingOffer] = useState(false);
  // Loading error
  const [error, setError] = useState("");
  // Retry counter
  const [attempt, setAttempt] = useState(0);
  // Chosen log level filter
  const [level, setLevel] = useState("");
  // Security log rows
  const [logs, setLogs] = useState(null);
  // Id of the item being changed
  const [busyId, setBusyId] = useState("");

  // Load summary, users, payments and offers
  useEffect(() => {
    // Ignore late answers
    let cancelled = false;
    // Clear the error
    setError("");
    // Load all four at the same time
    Promise.all([getSecuritySummary(), getAdminUsers(), getAdminPayments(), getAdminOffers()])
      // Got them
      .then(([summary, users, payments, offers]) => {
        // Save them
        if (!cancelled) setData({ summary, users, payments, offers });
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

  // Load the security log
  useEffect(() => {
    // Ignore late answers
    let cancelled = false;
    // Ask the server with the level filter
    getAuditLogs({ level })
      // Got it
      .then((result) => {
        // Save the rows
        if (!cancelled) setLogs(result.items);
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
  // Reload when the level, data or retry changes
  }, [level, version, attempt]);

  // Error: show it with a retry button
  if (error && !data) return <ErrorState message={error} onRetry={() => setAttempt(attempt + 1)} />;
  // Still loading
  if (!data) return <Loading label="Loading the admin data" />;

  // Unpack
  const { summary, users, payments, offers } = data;
  // Payments to show (one user or everyone)
  const shownPayments = payer ? payments.items.filter((p) => p.userId === payer) : payments.items;
  // Name of the chosen user
  const payerName = payer ? (users.find((u) => u._id === payer) || {}).fullName : "";

  // Shows one user's payments and scrolls to them
  function showPaymentsOf(userId) {
    // Choose the user
    setPayer(userId);
    // After the next screen update:
    window.requestAnimationFrame(() => {
      // Find the payments title
      const el = document.getElementById("admin-payments-title");
      // Scroll to it
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  // Creates an offer
  async function submitOffer(event) {
    // Do not reload the page
    event.preventDefault();
    // Clear the old error
    setOfferError("");
    // Short name
    const f = offerForm;
    // Chosen billing periods
    const intervals = [f.monthly && "monthly", f.yearly && "yearly"].filter(Boolean);
    // Discount as a number
    const percentOff = Number(f.percentOff);
    // Bad discount: error
    if (!Number.isInteger(percentOff) || percentOff < 1 || percentOff > 100) return setOfferError("The discount must be a whole number from 1 to 100.");
    // No period: error
    if (intervals.length === 0) return setOfferError("Choose monthly, yearly or both.");
    // Max uses (null = no limit)
    const maxUses = f.maxUses.trim() === "" ? null : Number(f.maxUses);
    // Bad max uses: error
    if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) return setOfferError("The number of uses must be a whole number from 1.");
    // Show "Creating…"
    setSavingOffer(true);
    // Try
    try {
      // Send the offer
      const offer = await createOffer({
        // Name
        name: f.name,
        // Code (null = automatic)
        code: f.code || null,
        // Discount
        percentOff,
        // Periods
        intervals,
        // End date
        endsAt: f.endsAt,
        // Max uses
        maxUses,
        // Target email (null = everyone)
        targetEmail: f.targetEmail.trim() || null,
      });
      // Success message
      notify("success", "Offer \"" + offer.name + "\" is live" + (offer.code ? " with the code " + offer.code : "") + ".");
      // Empty the form
      setOfferForm(EMPTY_OFFER);
      // Reload data
      onChange();
    // Failed
    } catch (err) {
      // Show the error
      setOfferError(err.message);
    // Always
    } finally {
      // Enable the button again
      setSavingOffer(false);
    }
  }
  // Number of Premium users (not admins)
  const premiumCount = users.filter((u) => u.plan === "premium" && u.role !== "admin").length;
  // Events that are blocks or failures
  const blocked = summary.events.filter((e) => !/succeeded|registered|access|committed|requested|completed|payment|premium|offer/.test(e.event));
  // Their total
  const blockedTotal = blocked.reduce((sum, e) => sum + e.count, 0);

  // Runs an admin action on one item
  async function run(target, action, successMessage) {
    // Mark it as busy
    setBusyId(target._id);
    // Try
    try {
      // Do the action
      await action();
      // Success message
      notify("success", successMessage);
      // Reload data
      onChange();
    // Failed
    } catch (err) {
      // Show the error
      notify("error", err.message);
    // Always
    } finally {
      // Not busy anymore
      setBusyId("");
    }
  }

  // What is shown
  return (
    <>
      {/* Page header */}
      <div className="page-header">
        {/* Title block */}
        <div>
          {/* Title */}
          <h1 className="page-title">Admin</h1>
        </div>
      </div>

      {/* First row */}
      <div className="columns columns--stretch">
        {/* Numbers panel */}
        <section className="panel summary" aria-labelledby="admin-summary-title">
          {/* Title */}
          <h2 className="panel__title" id="admin-summary-title">
            Last 24 hours
          </h2>
          {/* List */}
          <dl className="summary__list">
            {/* Users row */}
            <div className="summary__row">
              {/* Label */}
              <dt>Users</dt>
              {/* Count */}
              <dd className="summary__value num">{users.length}</dd>
            </div>
            {/* Premium row */}
            <div className="summary__row">
              {/* Label */}
              <dt>Premium users</dt>
              {/* Count */}
              <dd className="summary__value num">{premiumCount}</dd>
            </div>
            {/* Money row */}
            <div className="summary__row">
              {/* Label */}
              <dt>Paid in total</dt>
              {/* Total paid */}
              <dd className="summary__value num">{formatTnd(payments.paidTotal)}</dd>
            </div>
            {/* Sessions row */}
            <div className="summary__row">
              {/* Label */}
              <dt>Active sessions</dt>
              {/* Count */}
              <dd className="summary__value num">{summary.activeSessions}</dd>
            </div>
            {/* Blocked row */}
            <div className="summary__row">
              {/* Label */}
              <dt>Blocked requests</dt>
              {/* Count */}
              <dd className="summary__value num">{blockedTotal}</dd>
            </div>
            {/* Alerts row */}
            <div className="summary__row summary__row--total">
              {/* Label */}
              <dt>Alerts</dt>
              {/* Count */}
              <dd className="summary__total num">{summary.alerts.length}</dd>
            </div>
          </dl>
        </section>

        {/* Events panel */}
        <section className="panel grow-wide" aria-labelledby="admin-events-title">
          {/* Title */}
          <h2 className="panel__title" id="admin-events-title">
            Events by type
          </h2>
          {/* No event? */}
          {summary.events.length === 0 ? (
            // Empty message
            <EmptyState title="Nothing happened in the last 24 hours" />
          // Otherwise a list
          ) : (
            // List
            <ul className="closed-list">
              {/* One row per event type */}
              {summary.events.map((e) => (
                // Row
                <li key={e.event} className="closed-list__row">
                  {/* Event name */}
                  <span>{eventLabel(e.event)}</span>
                  {/* Count */}
                  <span className="num">{e.count}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Any alert? */}
      {summary.alerts.length > 0 && (
        // Red notice
        <p className="notice notice--error columns--gap-top" role="alert">
          {/* Warning icon */}
          <Icon name="warning" />
          Latest alert: {summary.alerts[0].details.blockedEventsInLast15Minutes} blocked requests from {summary.alerts[0].ip} ({when(summary.alerts[0].at)}).
        </p>
      )}

      {/* Users panel */}
      <section className="panel columns--gap-top" aria-labelledby="admin-users-title">
        {/* Title */}
        <h2 className="panel__title" id="admin-users-title">
          Users
        </h2>
        {/* Scrollable box */}
        <div className="table-wrap columns--gap-top">
          {/* Table */}
          <table>
            {/* Header */}
            <thead>
              {/* Header row */}
              <tr>
                {/* Name */}
                <th>Name</th>
                {/* Email */}
                <th>Email</th>
                {/* Role */}
                <th>Role</th>
                {/* Plan */}
                <th>Plan</th>
                {/* Payments */}
                <th>Payments</th>
                {/* Last login */}
                <th>Last log-in</th>
                {/* Actions */}
                <th className="right">Actions</th>
              </tr>
            </thead>
            {/* Body */}
            <tbody>
              {/* One row per user */}
              {users.map((u) => {
                // Is it me?
                const isMe = u._id === user._id;
                // The row
                return (
                  // Row
                  <tr key={u._id}>
                    {/* Name cell */}
                    <td>
                      {u.fullName}
                      {u.disabled && <span className="badge badge--exceeded admin__inline-badge">Disabled</span>}
                    </td>
                    {/* Email */}
                    <td>{u.email}</td>
                    {/* Role cell */}
                    <td>
                      {/* Admin or User tag */}
                      <span className="tag">{u.role === "admin" ? "Admin" : "User"}</span>
                    </td>
                    {/* Plan cell */}
                    <td className="nowrap">
                      {/* Admin? */}
                      {u.role === "admin" ? (
                        // Included
                        <span className="muted small">Included</span>
                      // Premium?
                      ) : u.plan === "premium" ? (
                        // Badge button: show their payments
                        <button type="button" className="premium-badge-button" onClick={() => showPaymentsOf(u._id)} title={"See the payments of " + u.fullName}>
                          {/* Premium badge */}
                          <PremiumBadge />
                          {/* End date */}
                          <span className="muted small"> until {formatDayYear(u.premiumUntil)}</span>
                        </button>
                      // Free
                      ) : (
                        // Free tag
                        <span className="tag">Free</span>
                      )}
                    </td>
                    {/* Payments cell */}
                    <td className="nowrap">
                      {/* Never paid? */}
                      {u.billing.paidCount + u.billing.declinedCount === 0 ? (
                        // Text
                        <span className="muted small">Never paid</span>
                      // Otherwise
                      ) : (
                        // Link: show their payments
                        <button type="button" className="link-button" onClick={() => showPaymentsOf(u._id)}>
                          {u.billing.paidCount} paid · {formatTnd(u.billing.paidTotal)}
                          {u.billing.declinedCount > 0 ? " · " + u.billing.declinedCount + " declined" : ""}
                        </button>
                      )}
                    </td>
                    {/* Last login */}
                    <td className="nowrap muted">{when(u.lastLoginAt)}</td>
                    {/* Actions cell */}
                    <td className="right">
                      {/* Me? */}
                      {isMe ? (
                        // No actions on myself
                        <span className="muted small">You</span>
                      // Others
                      ) : (
                        // Buttons
                        <div className="row admin__actions">
                          {/* Log out everywhere button */}
                          <button
                            // Not a submit button
                            type="button"
                            // CSS class
                            className="btn btn--small"
                            // Disabled while busy
                            disabled={busyId === u._id}
                            // Click: revoke sessions
                            onClick={() => run(u, () => revokeUserSessions(u._id), u.fullName + " was logged out of every device.")}
                          >
                            Log out everywhere
                          </button>
                          {/* Disable / enable button */}
                          <button
                            // Not a submit button
                            type="button"
                            // CSS class
                            className="btn btn--small"
                            // Disabled while busy
                            disabled={busyId === u._id}
                            // Click: switch disabled
                            onClick={() => run(u, () => setUserDisabled(u._id, !u.disabled), u.fullName + (u.disabled ? " can log in again." : " can no longer log in."))}
                          >
                            {/* Button text */}
                            {u.disabled ? "Enable" : "Disable"}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Offers row */}
      <div className="columns columns--gap-top">
        {/* Offers panel */}
        <section className="panel grow-wide" aria-labelledby="admin-offers-title">
          {/* Title */}
          <h2 className="panel__title" id="admin-offers-title">
            Discounts and offers
          </h2>
          {/* No offer? */}
          {offers.length === 0 ? (
            // Empty message
            <EmptyState title="No offer yet" />
          // Otherwise a table
          ) : (
            // Scrollable box
            <div className="table-wrap columns--gap-top">
              {/* Table */}
              <table>
                {/* Header */}
                <thead>
                  {/* Header row */}
                  <tr>
                    {/* Offer */}
                    <th>Offer</th>
                    {/* Code */}
                    <th>Code</th>
                    {/* Discount */}
                    <th>Discount</th>
                    {/* For */}
                    <th>For</th>
                    {/* Used */}
                    <th>Used</th>
                    {/* Status */}
                    <th>Status</th>
                    {/* Action */}
                    <th className="right">Action</th>
                  </tr>
                </thead>
                {/* Body */}
                <tbody>
                  {/* One row per offer */}
                  {offers.map((o) => {
                    // Its status
                    const status = offerStatus(o);
                    // The row
                    return (
                      // Row
                      <tr key={o._id}>
                        {/* Name cell */}
                        <td>
                          {o.name}
                          <span className="muted small">{o.endsAt ? " · until " + formatDayYear(o.endsAt) : " · no end date"}</span>
                        </td>
                        {/* Code, or Automatic */}
                        <td className="num">{o.code || <span className="muted small">Automatic</span>}</td>
                        {/* Discount cell */}
                        <td className="num">
                          −{o.percentOff}% <span className="muted small">{o.intervals.length === 2 ? "both plans" : o.intervals[0]}</span>
                        </td>
                        {/* Target email, or Everyone */}
                        <td>{o.target || <span className="muted small">Everyone</span>}</td>
                        {/* Uses cell */}
                        <td className="num">
                          {o.uses}
                          {o.maxUses !== null ? " / " + o.maxUses : ""}
                        </td>
                        {/* Status cell */}
                        <td>
                          {/* Status badge */}
                          <span className={"badge " + status.badge}>{status.label}</span>
                        </td>
                        {/* Action cell */}
                        <td className="right">
                          {/* Pause / restart button */}
                          <button
                            // Not a submit button
                            type="button"
                            // CSS class
                            className="btn btn--small"
                            // Disabled while busy
                            disabled={busyId === o._id}
                            // Click: switch active
                            onClick={() => run(o, () => setOfferActive(o._id, !o.active), "\"" + o.name + "\" is now " + (o.active ? "paused." : "live again."))}
                          >
                            {/* Button text */}
                            {o.active ? "Pause" : "Restart"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* New offer form */}
        <form className="panel side-form" onSubmit={submitOffer} noValidate aria-labelledby="new-offer-title">
          {/* Title */}
          <h2 className="panel__title" id="new-offer-title">
            New offer
          </h2>
          {/* Name label */}
          <label className="field">
            Name
            {/* Name input */}
            <input className="input" value={offerForm.name} onChange={(e) => setOfferForm({ ...offerForm, name: e.target.value })} placeholder="For example: Ramadan offer" />
          </label>
          {/* Discount and code on one row */}
          <div className="card-fields__row">
            {/* Discount label */}
            <label className="field">
              Discount
              {/* Input with % unit */}
              <span className="input-money">
                {/* Discount input */}
                <input className="input num" inputMode="numeric" value={offerForm.percentOff} onChange={(e) => setOfferForm({ ...offerForm, percentOff: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
                {/* % */}
                <span className="input-money__unit">%</span>
              </span>
            </label>
            {/* Code label */}
            <label className="field">
              Promo code
              {/* Code input */}
              <input
                // CSS class
                className="input"
                // Value
                value={offerForm.code}
                // Capitals and digits only
                onChange={(e) => setOfferForm({ ...offerForm, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20) })}
                // Hint
                placeholder="Empty = automatic"
              />
            </label>
          </div>
          {/* Plans field */}
          <div className="field">
            {/* Label */}
            <span>Plans</span>
            {/* Switch */}
            <div className="segmented" role="group" aria-label="Plans">
              {/* Monthly button */}
              <button type="button" className="segmented__option" aria-pressed={offerForm.monthly} onClick={() => setOfferForm({ ...offerForm, monthly: !offerForm.monthly })}>
                Monthly
              </button>
              {/* Yearly button */}
              <button type="button" className="segmented__option" aria-pressed={offerForm.yearly} onClick={() => setOfferForm({ ...offerForm, yearly: !offerForm.yearly })}>
                Yearly
              </button>
            </div>
          </div>
          {/* End date field */}
          <div className="field">
            {/* Label */}
            <span id="offer-end-label">Ends on, optional</span>
            {/* Date picker */}
            <DatePicker id="offer-end" labelledBy="offer-end-label" value={offerForm.endsAt} onChange={(value) => setOfferForm({ ...offerForm, endsAt: value })} />
          </div>
          {/* Max uses and target on one row */}
          <div className="card-fields__row">
            {/* Max uses label */}
            <label className="field">
              Max uses
              {/* Max uses input */}
              <input className="input num" inputMode="numeric" value={offerForm.maxUses} onChange={(e) => setOfferForm({ ...offerForm, maxUses: e.target.value.replace(/\D/g, "").slice(0, 7) })} placeholder="No limit" />
            </label>
            {/* Target label */}
            <label className="field">
              Only for (email)
              {/* Target email input */}
              <input className="input" type="email" value={offerForm.targetEmail} onChange={(e) => setOfferForm({ ...offerForm, targetEmail: e.target.value })} placeholder="Everyone" />
            </label>
          </div>
          {/* Offer error? */}
          {offerError && (
            // Error text
            <p className="form-error" role="alert">
              {/* Warning icon */}
              <Icon name="warning" />
              {offerError}
            </p>
          )}
          {/* Create button */}
          <button type="submit" className="btn btn--primary btn--block" disabled={savingOffer}>
            {/* Button text */}
            {savingOffer ? "Creating…" : "Create the offer"}
          </button>
        </form>
      </div>

      {/* Payments panel */}
      <section className="panel columns--gap-top" aria-labelledby="admin-payments-title">
        {/* Header */}
        <div className="panel__head">
          {/* Title */}
          <h2 className="panel__title" id="admin-payments-title">
            {/* "Payments of Jad" or "Payments" */}
            {payer ? "Payments of " + payerName : "Payments"}
          </h2>
          {/* User filter */}
          <label className="field admin__payer">
            {/* Hidden label for screen readers */}
            <span className="sr-only">Show the payments of</span>
            {/* User list */}
            <select className="input" value={payer} onChange={(e) => setPayer(e.target.value)}>
              {/* Everyone */}
              <option value="">Every user</option>
              {/* Users who made a payment */}
              {users
                // Keep users with payments
                .filter((u) => u.billing.paidCount + u.billing.declinedCount > 0)
                // One option each
                .map((u) => (
                  // Option
                  <option key={u._id} value={u._id}>
                    {u.fullName}
                  </option>
                ))}
            </select>
          </label>
        </div>
        {/* No payment? */}
        {shownPayments.length === 0 ? (
          // Empty message
          <EmptyState title="No payment yet" />
        // Otherwise a table
        ) : (
          // Scrollable box
          <div className="table-wrap columns--gap-top">
            {/* Table */}
            <table>
              {/* Header */}
              <thead>
                {/* Header row */}
                <tr>
                  {/* When */}
                  <th>When</th>
                  {/* User */}
                  <th>User</th>
                  {/* Plan */}
                  <th>Plan</th>
                  {/* Card */}
                  <th>Card</th>
                  {/* Offer */}
                  <th>Offer</th>
                  {/* Status */}
                  <th>Status</th>
                  {/* Amount */}
                  <th className="right">Amount</th>
                </tr>
              </thead>
              {/* Body */}
              <tbody>
                {/* One row per payment */}
                {shownPayments.map((p) => (
                  // Row
                  <tr key={p._id}>
                    {/* Date */}
                    <td className="nowrap muted">{when(p.createdAt)}</td>
                    {/* User cell */}
                    <td>
                      {p.user ? p.user.fullName : "Deleted user"}
                      {p.user && <span className="muted small"> · {p.user.email}</span>}
                    </td>
                    {/* Plan */}
                    <td>{p.planName || (p.interval ? "Premium " + p.interval : "Premium")}</td>
                    {/* Card cell */}
                    <td className="nowrap">
                      {/* Card known? */}
                      {p.card ? (
                        <>
                          {p.card.brand} •••• <span className="num">{p.card.last4}</span>
                        </>
                      // Otherwise
                      ) : (
                        // Dash
                        <span className="muted">—</span>
                      )}
                    </td>
                    {/* Offer used */}
                    <td className="nowrap">{p.offer ? p.offer.name + " −" + p.offer.percentOff + "%" : <span className="muted">—</span>}</td>
                    {/* Status cell */}
                    <td>
                      {/* Paid or declined badge */}
                      <span className={"badge " + (p.status === "paid" ? "badge--ok" : "badge--exceeded")}>{p.status === "paid" ? "Paid" : "Declined"}</span>
                    </td>
                    {/* Amount cell */}
                    <td className="right num nowrap">
                      {p.originalAmount !== p.amount && <s className="muted small">{formatTnd(p.originalAmount)} </s>}
                      {formatTnd(p.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {/* Subscriptions section */}
      <AdminSubscriptions version={version} users={users} notify={notify} onChange={onChange} />

      {/* Security log panel */}
      <section className="panel columns--gap-top" aria-labelledby="admin-log-title">
        {/* Header */}
        <div className="panel__head">
          {/* Title */}
          <h2 className="panel__title" id="admin-log-title">
            Security log
          </h2>
          {/* Level filter buttons */}
          <div className="segmented" role="group" aria-label="Show">
            {/* One button per level */}
            {LEVELS.map((l) => (
              // Filter button
              <button key={l.id} type="button" className="segmented__option" aria-pressed={level === l.id} onClick={() => setLevel(l.id)}>
                {/* Its label */}
                {l.label}
              </button>
            ))}
          </div>
        </div>
        {/* Still loading? */}
        {!logs ? (
          // Loading message
          <Loading label="Loading the log" />
        // No event?
        ) : logs.length === 0 ? (
          // Empty message
          <EmptyState title="No event to show" />
        // Otherwise a table
        ) : (
          // Scrollable box
          <div className="table-wrap columns--gap-top">
            {/* Table */}
            <table>
              {/* Header */}
              <thead>
                {/* Header row */}
                <tr>
                  {/* When */}
                  <th>When</th>
                  {/* Event */}
                  <th>Event</th>
                  {/* Level */}
                  <th>Level</th>
                  {/* IP */}
                  <th>IP</th>
                  {/* Path */}
                  <th>Path</th>
                </tr>
              </thead>
              {/* Body */}
              <tbody>
                {/* One row per log entry */}
                {logs.map((log) => (
                  // Row
                  <tr key={log._id}>
                    {/* Date */}
                    <td className="nowrap muted">{when(log.at)}</td>
                    {/* Event name */}
                    <td>{eventLabel(log.event)}</td>
                    {/* Level cell */}
                    <td>
                      {/* Level badge */}
                      <span className={"badge " + (LEVEL_BADGES[log.level] || "")}>{log.level}</span>
                    </td>
                    {/* IP address */}
                    <td className="num">{log.ip || "—"}</td>
                    {/* Path */}
                    <td className="muted small">{log.path || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
