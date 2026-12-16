// The two allowed hooks
import { useEffect, useState } from "react";
// Admin API functions:
import {
  // Reactivate a subscription
  activateAdminSubscription,
  // End a subscription
  deactivateAdminSubscription,
  // Get plans
  getAdminPlans,
  // Get subscription numbers
  getAdminSubscriptionStats,
  // Get the subscription list
  getAdminSubscriptions,
  // Give a plan for free
  grantSubscription,
  // Suspend a subscription
  suspendAdminSubscription,
  // Change a plan
  updateAdminPlan,
} from "../services/index.js";
// Date formatting
import { formatDayYear } from "../utils/dates.js";
// Money helpers
import { formatMillimes, formatTnd, parseTndToMillimes } from "../utils/money.js";
// SVG icons
import Icon from "./Icon.jsx";
// Empty, error and loading messages
import { EmptyState, ErrorState, Loading } from "./StateMessage.jsx";

// CSS badge class for a status
function statusClass(status) {
  // Active: green
  if (status === "active") return "badge--ok";
  // Cancelled: orange
  if (status === "cancelled") return "badge--near";
  // Suspended: red
  if (status === "suspended") return "badge--exceeded";
  // Other: grey
  return "badge--muted";
}

/** Subscription statistics, plan pricing and the subscription actions of the admin panel. */
// Admin section: subscription stats, list, grant form, plan prices
export default function AdminSubscriptions({ version, users, notify, onChange }) {
  // Loaded data
  const [data, setData] = useState(null);
  // Loading error
  const [error, setError] = useState("");
  // Retry counter
  const [attempt, setAttempt] = useState(0);
  // Key of the action in progress ("" = none)
  const [busy, setBusy] = useState("");
  // Grant form values
  const [grant, setGrant] = useState({ userId: "", planId: "" });
  // Edited plan values, per plan
  const [drafts, setDrafts] = useState({});

  // Load the data
  useEffect(() => {
    // Ignore late answers
    let cancelled = false;
    // Clear the error
    setError("");
    // Load stats, subscriptions and plans at the same time
    Promise.all([getAdminSubscriptionStats(), getAdminSubscriptions(), getAdminPlans()])
      // Got them
      .then(([stats, subscriptions, plans]) => {
        // Too late: stop
        if (cancelled) return;
        // Save them
        setData({ stats, subscriptions, plans });
        // Fill the plan edit fields
        setDrafts(
          // One entry per plan:
          Object.fromEntries(
            // name, price in TND text, days
            plans.map((plan) => [plan._id, { name: plan.name, price: (plan.price / 1000).toFixed(3), days: String(plan.days) }])
          )
        );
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

  // Error: show it with a retry button
  if (error && !data) return <ErrorState message={error} onRetry={() => setAttempt(attempt + 1)} />;
  // Still loading
  if (!data) return <Loading label="Loading subscriptions" />;

  // Unpack the data
  const { stats, subscriptions, plans } = data;
  // Plans that are switched on
  const activePlans = plans.filter((plan) => plan.active !== false);
  // User chosen in the grant form (or the first)
  const grantUserId = grant.userId || (users[0] ? users[0]._id : "");
  // Plan chosen in the grant form (or the first)
  const grantPlanId = grant.planId || (activePlans[0] ? activePlans[0]._id : "");

  // Runs an admin action and shows the result
  async function run(key, action, message) {
    // Mark it as running
    setBusy(key);
    // Try
    try {
      // Do the action
      await action();
      // Show success
      notify("success", message);
      // Reload data
      onChange();
    // Failed
    } catch (err) {
      // Show the error
      notify("error", err.message);
    // Always
    } finally {
      // Not running anymore
      setBusy("");
    }
  }

  // Saves a plan's name, price and duration
  function savePlan(plan) {
    // Edited values
    const draft = drafts[plan._id];
    // Price text to millimes
    const price = parseTndToMillimes(draft.price);
    // Days as a number
    const days = Number(draft.days);
    // Bad price: show an error
    if (price === null || price <= 0) return notify("error", "Enter a valid price greater than 0.");
    // Bad duration: show an error
    if (!Number.isInteger(days) || days < 1 || days > 4000) return notify("error", "The duration must be 1 to 4000 days.");
    // Send the change
    run("plan_" + plan._id, () => updateAdminPlan(plan._id, { name: draft.name, price, days }), "Plan updated.");
  }

  // What is shown
  return (
    <>
      {/* Stats panel */}
      <section className="panel columns--gap-top" aria-labelledby="sub-stats-title">
        {/* Header */}
        <div className="panel__head">
          {/* Title */}
          <h2 className="panel__title" id="sub-stats-title">
            Subscription statistics
          </h2>
          {/* Note */}
          <span className="tag">All values in millimes</span>
        </div>
        {/* Grid of numbers */}
        <div className="stat-grid">
          {/* Number of users */}
          <div className="stat"><p className="stat__label">Users</p><p className="stat__value num">{stats.users.total}</p></div>
          {/* Number of Premium users */}
          <div className="stat"><p className="stat__label">Premium</p><p className="stat__value num pos">{stats.users.premium}</p></div>
          {/* Number of free users */}
          <div className="stat"><p className="stat__label">Free</p><p className="stat__value num">{stats.users.free}</p></div>
          {/* Active subscriptions */}
          <div className="stat"><p className="stat__label">Active subscriptions</p><p className="stat__value num">{stats.subscriptions.active}</p></div>
          {/* Ending in 7 days */}
          <div className="stat"><p className="stat__label">Expiring in 7 days</p><p className="stat__value num">{stats.subscriptions.expiringSoon}</p></div>
          {/* Total revenue */}
          <div className="stat"><p className="stat__label">Revenue</p><p className="stat__value num pos">{formatTnd(stats.revenue.total)}</p></div>
          {/* Revenue in the last 30 days */}
          <div className="stat"><p className="stat__label">Last 30 days</p><p className="stat__value num pos">{formatTnd(stats.revenue.last30Days)}</p></div>
          {/* Number of payments */}
          <div className="stat"><p className="stat__label">Payments</p><p className="stat__value num">{stats.revenue.payments}</p></div>
        </div>
      </section>

      {/* Subscription list panel */}
      <section className="panel columns--gap-top" aria-labelledby="sub-list-title">
        {/* Header */}
        <div className="panel__head">
          {/* Title */}
          <h2 className="panel__title" id="sub-list-title">
            User subscriptions
          </h2>
          {/* Total count */}
          <span className="tag">{subscriptions.total} in total</span>
        </div>
        {/* No subscription yet? */}
        {subscriptions.items.length === 0 ? (
          // Empty message
          <EmptyState title="No subscription yet">Grant a plan below or let a user upgrade from the Premium page.</EmptyState>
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
                  {/* User column */}
                  <th>User</th>
                  {/* Plan column */}
                  <th>Plan</th>
                  {/* Status column */}
                  <th>Status</th>
                  {/* End date column */}
                  <th>Expires</th>
                  {/* Actions column */}
                  <th className="right">Actions</th>
                </tr>
              </thead>
              {/* Body */}
              <tbody>
                {/* One row per subscription */}
                {subscriptions.items.map((subscription) => (
                  // Row
                  <tr key={subscription._id}>
                    {/* User cell */}
                    <td>
                      {/* Name */}
                      <p>{subscription.user.fullName}</p>
                      {/* Email */}
                      <p className="muted small">{subscription.user.email}</p>
                    </td>
                    {/* Plan */}
                    <td>{subscription.planName}</td>
                    {/* Status badge */}
                    <td><span className={"badge " + statusClass(subscription.status)}>{subscription.status}</span></td>
                    {/* End date */}
                    <td className="nowrap muted">{formatDayYear(subscription.expiresAt)}</td>
                    {/* Actions cell */}
                    <td className="right">
                      {/* Buttons */}
                      <div className="row admin__actions">
                        {/* Activate button */}
                        <button
                          // Not a submit button
                          type="button"
                          // CSS class
                          className="btn btn--small"
                          // Disabled while an action runs
                          disabled={busy !== ""}
                          // Click: reactivate
                          onClick={() => run(subscription._id, () => activateAdminSubscription(subscription._id), "Subscription activated.")}
                        >
                          Activate
                        </button>
                        {/* Suspend button */}
                        <button
                          // Not a submit button
                          type="button"
                          // CSS class
                          className="btn btn--small"
                          // Disabled if busy or already suspended
                          disabled={busy !== "" || subscription.status === "suspended"}
                          // Click: suspend
                          onClick={() => run(subscription._id, () => suspendAdminSubscription(subscription._id), "Subscription suspended.")}
                        >
                          Suspend
                        </button>
                        {/* Deactivate button */}
                        <button
                          // Not a submit button
                          type="button"
                          // CSS class
                          className="btn btn--small"
                          // Disabled if busy or already expired
                          disabled={busy !== "" || subscription.status === "expired"}
                          // Click: end now
                          onClick={() => run(subscription._id, () => deactivateAdminSubscription(subscription._id), "Premium access revoked.")}
                        >
                          Deactivate
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Form to give a plan for free */}
        <form
          // CSS class
          className="grant-form columns--gap-top"
          // On submit:
          onSubmit={(event) => {
            // Do not reload the page
            event.preventDefault();
            // Grant the plan
            run("grant", () => grantSubscription(grantUserId, grantPlanId), "Subscription granted.");
          }}
        >
          {/* User label */}
          <label className="field">
            Give a plan to
            {/* User list */}
            <select className="input" value={grantUserId} onChange={(e) => setGrant({ ...grant, userId: e.target.value })}>
              {/* Every non-admin user */}
              {users.filter((u) => u.role !== "admin").map((u) => (
                // One option
                <option key={u._id} value={u._id}>{u.fullName} ({u.email})</option>
              ))}
            </select>
          </label>
          {/* Plan label */}
          <label className="field">
            Plan
            {/* Plan list */}
            <select className="input" value={grantPlanId} onChange={(e) => setGrant({ ...grant, planId: e.target.value })}>
              {/* Every active plan */}
              {activePlans.map((plan) => (
                // One option
                <option key={plan._id} value={plan._id}>{plan.name}</option>
              ))}
            </select>
          </label>
          {/* Submit button */}
          <button type="submit" className="btn btn--primary grant-form__submit" disabled={busy !== "" || !grantUserId || !grantPlanId}>
            Grant subscription
          </button>
        </form>
      </section>

      {/* Plans and prices panel */}
      <section className="panel columns--gap-top" aria-labelledby="plans-admin-title">
        {/* Header */}
        <div className="panel__head">
          {/* Title */}
          <h2 className="panel__title" id="plans-admin-title">
            Plans and pricing
          </h2>
          {/* Number of plans */}
          <span className="tag">{plans.length} plans</span>
        </div>
        {/* Grid of plan cards */}
        <div className="plan-grid columns--gap-top">
          {/* One card per plan */}
          {plans.map((plan) => {
            // Its edited values
            const draft = drafts[plan._id] || { name: plan.name, price: (plan.price / 1000).toFixed(3), days: String(plan.days) };
            // The card
            return (
              // Card (greyed if switched off)
              <article key={plan._id} className={"plan-card" + (plan.active === false ? " plan-card--off" : "")}>
                {/* Card header */}
                <div className="plan-card__head">
                  {/* Plan code */}
                  <h3 className="plan-card__name">{plan.code}</h3>
                  {/* Active or inactive badge */}
                  <span className={"badge " + (plan.active === false ? "badge--muted" : "badge--ok")}>{plan.active === false ? "Off" : "On"}</span>
                </div>
                {/* Name label */}
                <label className="field">
                  Name
                  {/* Name input */}
                  <input className="input" value={draft.name} onChange={(e) => setDrafts({ ...drafts, [plan._id]: { ...draft, name: e.target.value } })} />
                </label>
                {/* Price and days on one row */}
                <div className="filters">
                  {/* Price label */}
                  <label className="field">
                    Price
                    {/* Price with TND unit */}
                    <span className="input-money">
                      {/* Price input */}
                      <input className="input num" inputMode="decimal" value={draft.price} onChange={(e) => setDrafts({ ...drafts, [plan._id]: { ...draft, price: e.target.value } })} />
                      {/* TND */}
                      <span className="input-money__unit">TND</span>
                    </span>
                  </label>
                  {/* Days label */}
                  <label className="field">
                    Days
                    {/* Days input */}
                    <input className="input num" inputMode="numeric" value={draft.days} onChange={(e) => setDrafts({ ...drafts, [plan._id]: { ...draft, days: e.target.value } })} />
                  </label>
                </div>
                {/* Billing period and current price */}
                <p className="muted small">{plan.interval === "year" ? "Yearly" : "Monthly"} · {formatMillimes(plan.price)} TND</p>
                {/* Buttons */}
                <div className="row">
                  {/* Save button */}
                  <button type="button" className="btn btn--small" disabled={busy !== ""} onClick={() => savePlan(plan)}>
                    Save
                  </button>
                  {/* Switch on/off button */}
                  <button
                    // Not a submit button
                    type="button"
                    // CSS class
                    className="btn btn--small"
                    // Disabled while busy
                    disabled={busy !== ""}
                    // Click: switch active
                    onClick={() => run("toggle_" + plan._id, () => updateAdminPlan(plan._id, { active: plan.active === false }), plan.active === false ? "Plan activated." : "Plan deactivated.")}
                  >
                    {/* Activate or Deactivate */}
                    {plan.active === false ? "Activate" : "Deactivate"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Recent payments panel (only if any) */}
      {stats.recentPayments.length > 0 && (
        // Panel
        <section className="panel columns--gap-top" aria-labelledby="payments-title">
          {/* Title */}
          <h2 className="panel__title" id="payments-title">
            Recent payments
          </h2>
          {/* Scrollable box */}
          <div className="table-wrap columns--gap-top">
            {/* Table */}
            <table>
              {/* Header */}
              <thead>
                {/* Header row */}
                <tr>
                  {/* User */}
                  <th>User</th>
                  {/* Plan */}
                  <th>Plan</th>
                  {/* Amount */}
                  <th>Amount</th>
                  {/* When */}
                  <th>When</th>
                  {/* Mode */}
                  <th>Mode</th>
                </tr>
              </thead>
              {/* Body */}
              <tbody>
                {/* One row per payment */}
                {stats.recentPayments.map((payment) => (
                  // Row
                  <tr key={payment._id}>
                    {/* User name */}
                    <td>{payment.user.fullName}</td>
                    {/* Plan */}
                    <td>{payment.planName}</td>
                    {/* Amount */}
                    <td className="num pos">{formatTnd(payment.amount)}</td>
                    {/* Date */}
                    <td className="nowrap muted">{formatDayYear(payment.paidAt)}</td>
                    {/* Test badge for simulated payments */}
                    <td>{payment.testMode ? <span className="badge badge--near"><Icon name="info" /> Test</span> : "Live"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
