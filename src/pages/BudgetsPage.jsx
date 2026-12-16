// The two allowed hooks
import { useEffect, useState } from "react";
// API: copy, list, categories, remove, set budget
import { copyPreviousBudgets, getBudgets, getCategories, removeBudget, setBudget } from "../services/index.js";
// Date helpers
import { addMonths, currentMonthKey, monthLabel, monthName } from "../utils/dates.js";
// Money helpers
import { formatMillimes, formatTnd, parseTndToMillimes } from "../utils/money.js";
// Budget status badge
import BudgetStatus from "../components/BudgetStatus.jsx";
// SVG icons
import Icon from "../components/Icon.jsx";
// Progress bar
import Meter from "../components/Meter.jsx";
// "Go Premium" box
import PremiumHint from "../components/PremiumHint.jsx";
// Empty, error and loading messages
import { EmptyState, ErrorState, Loading } from "../components/StateMessage.jsx";

// Premium can go back 11 months
const MONTHS_BACK = 11;
// and 1 month ahead
const MONTHS_AHEAD = 1;

// Budgets page
export default function BudgetsPage({ user, version, onChange, notify, goTo }) {
  // This month
  const thisMonth = currentMonthKey();
  // Month shown
  const [month, setMonth] = useState(thisMonth);
  // Loaded data
  const [data, setData] = useState(null); // { budgets, categories }
  // Loading error
  const [error, setError] = useState("");
  // Retry counter
  const [attempt, setAttempt] = useState(0);

  // New budget form values
  const [form, setForm] = useState({ categoryId: "", limit: "" });
  // Form error
  const [formError, setFormError] = useState("");
  // True while saving
  const [saving, setSaving] = useState(false);
  // True while copying
  const [copying, setCopying] = useState(false);

  // Budget being edited (null = none)
  const [editing, setEditing] = useState(null); // { id, categoryId, limit }
  // Edit error
  const [editError, setEditError] = useState("");

  // Load budgets and categories
  useEffect(() => {
    // Ignore late answers
    let cancelled = false;
    // Clear the error
    setError("");
    // Load both at the same time
    Promise.all([getBudgets(month), getCategories()])
      // Got them
      .then(([budgets, categories]) => {
        // Save them
        if (!cancelled) setData({ budgets, categories });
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
  // Reload when month, data or retry changes
  }, [month, version, attempt]);

  // The free plan only plans the current month (the server refuses the others).
  // Can the user change month? (Premium)
  const anyMonth = user.perks.budgetsAnyMonth;
  // Can go back?
  const canGoBack = anyMonth && month > addMonths(thisMonth, -MONTHS_BACK);
  // Can go forward?
  const canGoForward = anyMonth && month < addMonths(thisMonth, MONTHS_AHEAD);

  // Moves to another month
  function changeMonth(delta) {
    // New month
    setMonth(addMonths(month, delta));
    // Stop editing
    setEditing(null);
    // Clear the edit error
    setEditError("");
    // Clear the form error
    setFormError("");
  }

  // Month switcher (arrows + month name)
  const monthSwitcher = (
    // Group
    <div className="month-switcher" role="group" aria-label="Month">
      {/* Previous month button */}
      <button type="button" className="btn btn--small" onClick={() => changeMonth(-1)} disabled={!canGoBack} aria-label="Previous month">
        {/* Left arrow */}
        <Icon name="chevronLeft" size={14} />
      </button>
      {/* Month name (announced when it changes) */}
      <span className="month-switcher__label" aria-live="polite">
        {/* "December 2026" */}
        {monthLabel(month)}
      </span>
      {/* Next month button */}
      <button type="button" className="btn btn--small" onClick={() => changeMonth(1)} disabled={!canGoForward} aria-label="Next month">
        {/* Right arrow */}
        <Icon name="chevronRight" size={14} />
      </button>
    </div>
  );

  // Error: show it with a retry button
  if (error && !data) return <ErrorState message={error} onRetry={() => setAttempt(attempt + 1)} />;
  // Still loading
  if (!data) return <Loading label="Loading your budgets" />;

  // Unpack
  const { budgets, categories } = data;
  // Only expense categories can have a budget
  const expenseCategories = categories.filter((c) => c.kind === "expense");
  // Exceeded budgets
  const exceeded = budgets.items.filter((b) => b.status === "exceeded");
  // Budgets near the limit
  const near = budgets.items.filter((b) => b.status === "near");

  // Saves a new budget
  async function submitBudget(event) {
    // Do not reload the page
    event.preventDefault();
    // Clear the old error
    setFormError("");
    // No category: error
    if (!form.categoryId) return setFormError("Choose a category.");
    // Limit in millimes
    const limit = parseTndToMillimes(form.limit);
    // Empty limit: error
    if (form.limit.trim() === "") return setFormError("Enter a monthly limit.");
    // Invalid limit: error
    if (limit === null || limit <= 0) return setFormError("Enter a valid limit greater than 0, with up to 3 decimals.");
    // Show "Saving…"
    setSaving(true);
    // Try
    try {
      // Send it to the server
      await setBudget({ categoryId: form.categoryId, month, limit });
      // Category name for the message
      const name = expenseCategories.find((c) => c._id === form.categoryId).name;
      // Success message
      notify("success", "Budget saved: " + name + ", " + formatTnd(limit) + " for " + monthName(month) + ".");
      // Empty the form
      setForm({ categoryId: "", limit: "" });
      // Reload data
      onChange();
    // Failed
    } catch (err) {
      // Show the error
      setFormError(err.message);
    // Always
    } finally {
      // Enable the button again
      setSaving(false);
    }
  }

  // Saves a changed limit
  async function submitEdit(event) {
    // Do not reload the page
    event.preventDefault();
    // Clear the old error
    setEditError("");
    // Limit in millimes
    const limit = parseTndToMillimes(editing.limit);
    // Invalid: error
    if (limit === null || limit <= 0) return setEditError("Enter a valid limit greater than 0.");
    // Try
    try {
      // Send it
      await setBudget({ categoryId: editing.categoryId, month, limit });
      // Success message
      notify("success", "Limit updated.");
      // Stop editing
      setEditing(null);
      // Reload data
      onChange();
    // Failed
    } catch (err) {
      // Show the error
      setEditError(err.message);
    }
  }

  // Copies last month's budgets (Premium)
  async function handleCopyPrevious() {
    // Show "Copying…"
    setCopying(true);
    // Try
    try {
      // Ask the server
      const result = await copyPreviousBudgets(month);
      // Nothing last month: info message
      if (result.found === 0) notify("info", "There were no budgets in " + monthName(addMonths(month, -1)) + " to copy.");
      // Otherwise: how many were copied
      else notify("success", result.copied + " budget" + (result.copied === 1 ? "" : "s") + " copied from " + monthName(addMonths(month, -1)) + ".");
      // Reload data
      onChange();
    // Failed
    } catch (err) {
      // Show the error
      notify("error", err.message);
    // Always
    } finally {
      // Enable the button again
      setCopying(false);
    }
  }

  // Removes a budget
  async function handleRemove(budget) {
    // Try
    try {
      // Ask the server
      await removeBudget(budget._id);
      // Success message
      notify("success", "Budget \"" + budget.categoryName + "\" removed.");
      // Reload data
      onChange();
    // Failed
    } catch (err) {
      // Show the error
      notify("error", err.message);
    }
  }

  // "Set a limit" next to a category without a budget: fill in the form, then bring it on screen
  // and put the cursor in the limit box, so the user sees what happened (the form can be off-screen).
  // Fills the form for a category and jumps to it
  function startBudgetFor(categoryId) {
    // Choose the category
    setForm({ categoryId, limit: "" });
    // Clear the error
    setFormError("");
    // After the next screen update:
    window.requestAnimationFrame(() => {
      // Find the limit input
      const input = document.getElementById("budget-limit");
      // Not found: stop
      if (!input) return;
      // Scroll to it
      input.scrollIntoView({ behavior: "smooth", block: "center" });
      // Put the cursor in it
      input.focus({ preventScroll: true });
    });
  }

  // Any budget this month?
  const hasBudgets = budgets.items.length > 0;
  // Total percent used
  const totalPercent = budgets.totals.percent;
  // Total status
  const totalStatus = totalPercent >= 100 ? "exceeded" : totalPercent >= 80 ? "near" : "ok";

  // What is shown
  return (
    <>
      {/* Page header */}
      <div className="page-header">
        {/* Title block */}
        <div>
          {/* Title */}
          <h1 className="page-title">Budgets</h1>
        </div>
        {/* Header buttons */}
        <div className="page-actions">
          {/* Premium: real copy button */}
          {user.perks.copyBudgets ? (
            // Copy button
            <button type="button" className="btn btn--small" onClick={handleCopyPrevious} disabled={copying}>
              {/* Button text */}
              {copying ? "Copying…" : "Copy last month"}
            </button>
          // Free: locked button
          ) : (
            // Goes to the plan page
            <button type="button" className="btn btn--small btn--locked" onClick={() => goTo("plan")} title="Premium feature">
              {/* Lock icon */}
              <Icon name="lock" />
              Copy last month
            </button>
          )}
          {/* Month switcher */}
          {monthSwitcher}
        </div>
      </div>

      {/* Free plan: explain the limit */}
      {!anyMonth && (
        // Wrapper
        <div style={{ marginBottom: 20 }}>
          {/* Premium box */}
          <PremiumHint goTo={goTo} compact>
            The free plan budgets the current month. Premium plans any month.
          </PremiumHint>
        </div>
      )}

      {/* Any budget exceeded or near? */}
      {(exceeded.length > 0 || near.length > 0) && (
        // Alerts
        <div className="stack" style={{ marginBottom: 20 }}>
          {/* Exceeded ones */}
          {exceeded.length > 0 && (
            // Red notice
            <p className="notice notice--error" role="status">
              {/* Warning icon */}
              <Icon name="warning" />
              {/* Text */}
              <span>
                {/* "Food is over its limit by ..." */}
                {exceeded.map((b) => b.categoryName + " is over its limit by " + formatTnd(-b.remaining)).join(". ")}.
              </span>
            </p>
          )}
          {/* Near ones */}
          {near.length > 0 && (
            // Orange notice
            <p className="notice notice--near" role="status">
              {/* Clock icon */}
              <Icon name="clock" />
              {/* Text */}
              <span>
                {/* "Food has ... left" */}
                {near.map((b) => b.categoryName + " has " + formatTnd(b.remaining) + " left").join(". ")}.
              </span>
            </p>
          )}
        </div>
      )}

      {/* Two columns */}
      <div className="columns">
        {/* Left column */}
        <div className="grow-wide stack">
          {/* Has budgets: show the total */}
          {hasBudgets && (
            // Total panel
            <section className="panel" aria-labelledby="total-title">
              {/* Title */}
              <h2 className="panel__title" id="total-title" style={{ fontSize: 18 }}>
                {monthLabel(month)} in total
              </h2>
              {/* Total line */}
              <div className="total-line">
                {/* Spent of total limit */}
                <p className="num total-line__value">
                  {formatMillimes(budgets.totals.spent)} <span className="muted">of {formatMillimes(budgets.totals.limit)} TND</span>
                </p>
                {/* Total status badge */}
                <BudgetStatus status={totalStatus} percent={totalPercent} />
              </div>
              {/* Total progress bar */}
              <Meter percent={totalPercent} status={totalStatus} label={totalPercent + " % of the total budget used"} />
            </section>
          )}

          {/* No budget? */}
          {!hasBudgets ? (
            // Panel
            <section className="panel">
              {/* Empty message */}
              <EmptyState title={"No budget for " + monthLabel(month)}>Choose a category and a monthly limit in the form to create your first one.</EmptyState>
            </section>
          // Otherwise the budget cards
          ) : (
            // Grid
            <div className="cards-grid">
              {/* One card per budget */}
              {budgets.items.map((budget) => {
                // Is this card being edited?
                const isEditing = editing && editing.id === budget._id;
                // The card
                return (
                  // Card
                  <article key={budget._id} className="panel budget-card" aria-labelledby={"bud-" + budget._id}>
                    {/* Header */}
                    <div className="budget-card__head">
                      {/* Category name */}
                      <h2 className="panel__title" id={"bud-" + budget._id} style={{ fontSize: 18 }}>
                        {budget.categoryName}
                      </h2>
                      {/* Status badge */}
                      <BudgetStatus status={budget.status} percent={budget.percent} />
                    </div>
                    {/* Progress bar */}
                    <Meter percent={budget.percent} status={budget.status} label={budget.categoryName + ", " + budget.percent + " % of the budget used"} />
                    {/* Spent of limit */}
                    <p className="num budget-card__amounts">
                      {formatMillimes(budget.spent)} <span className="muted">of {formatMillimes(budget.limit)} TND</span>
                    </p>
                    {/* Red if over the limit */}
                    <p className={"small " + (budget.remaining < 0 ? "neg" : "muted")}>
                      {/* Over the limit, or left */}
                      {budget.remaining < 0 ? formatTnd(-budget.remaining) + " over the limit" : formatTnd(budget.remaining) + " left"}
                    </p>

                    {/* Editing? */}
                    {isEditing ? (
                      // Edit form
                      <form className="budget-card__edit" onSubmit={submitEdit}>
                        {/* Label */}
                        <label className="field">
                          {/* Hidden label for screen readers */}
                          <span className="sr-only">New monthly limit</span>
                          {/* Input with TND unit */}
                          <span className="input-money">
                            {/* Limit input */}
                            <input className="input num" inputMode="decimal" value={editing.limit} onChange={(e) => setEditing({ ...editing, limit: e.target.value })} autoFocus aria-invalid={editError ? "true" : "false"} />
                            {/* TND */}
                            <span className="input-money__unit">TND</span>
                          </span>
                        </label>
                        {/* Buttons */}
                        <div className="row">
                          {/* Save button */}
                          <button type="submit" className="btn btn--small btn--primary">
                            Save
                          </button>
                          {/* Cancel button */}
                          <button type="button" className="btn btn--small" onClick={() => { setEditing(null); setEditError(""); }}>
                            Cancel
                          </button>
                        </div>
                        {/* Edit error? */}
                        {editError && (
                          // Error text
                          <p className="form-error" role="alert">
                            {/* Warning icon */}
                            <Icon name="warning" />
                            {editError}
                          </p>
                        )}
                      </form>
                    // Not editing
                    ) : (
                      // Buttons
                      <div className="row">
                        {/* Change limit button */}
                        <button
                          // Not a submit button
                          type="button"
                          // CSS class
                          className="btn btn--small"
                          // Click: start editing
                          onClick={() => { setEditing({ id: budget._id, categoryId: budget.categoryId, limit: formatMillimes(budget.limit).replace(/,/g, "") }); setEditError(""); }}
                        >
                          Change limit
                        </button>
                        {/* Remove button */}
                        <button type="button" className="btn btn--small" onClick={() => handleRemove(budget)}>
                          Remove
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {/* Spending without a budget */}
          {budgets.unbudgeted.length > 0 && (
            // Panel
            <section className="panel" aria-labelledby="unbudgeted-title">
              {/* Title */}
              <h2 className="panel__title" id="unbudgeted-title" style={{ fontSize: 18 }}>
                Spending without a budget
              </h2>
              {/* List */}
              <ul className="closed-list">
                {/* One row per category */}
                {budgets.unbudgeted.map((item) => (
                  // Row
                  <li key={item.categoryId} className="closed-list__row">
                    {/* Text */}
                    <div>
                      {/* Category name */}
                      <p style={{ fontWeight: 600 }}>{item.categoryName}</p>
                      {/* Amount spent */}
                      <p className="muted small num">{formatTnd(item.spent)} spent</p>
                    </div>
                    {/* Button: set a limit for it */}
                    <button type="button" className="btn btn--small" onClick={() => startBudgetFor(item.categoryId)}>
                      Set a limit
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* New budget form */}
        <form className="panel side-form" onSubmit={submitBudget} noValidate aria-labelledby="budget-form-title">
          {/* Header */}
          <div>
            {/* Title */}
            <h2 className="panel__title" id="budget-form-title">
              Set a budget
            </h2>
          </div>
          {/* Category label */}
          <label className="field">
            Category
            {/* Category list */}
            <select className="input" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
              {/* Placeholder */}
              <option value="">Choose a category</option>
              {/* Expense categories */}
              {expenseCategories.map((c) => (
                // Option
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {/* Limit label */}
          <label className="field">
            Monthly limit
            {/* Input with TND unit */}
            <span className="input-money">
              {/* Limit input */}
              <input id="budget-limit" className="input num" inputMode="decimal" value={form.limit} onChange={(e) => setForm({ ...form, limit: e.target.value })} placeholder="0.000" />
              {/* TND */}
              <span className="input-money__unit">TND</span>
            </span>
          </label>
          {/* Form error? */}
          {formError && (
            // Error text
            <p className="form-error" role="alert">
              {/* Warning icon */}
              <Icon name="warning" />
              {formError}
            </p>
          )}
          {/* Save button */}
          <button type="submit" className="btn btn--primary btn--block" disabled={saving}>
            {/* Button text */}
            {saving ? "Saving…" : "Save the budget"}
          </button>
        </form>
      </div>
    </>
  );
}
