// The two allowed hooks
import { useEffect, useState } from "react";
// API: close, create, list, rename accounts
import { closeAccount, createAccount, getAccounts, renameAccount } from "../services/index.js";
// Date formatting
import { formatDayYear } from "../utils/dates.js";
// Money helpers
import { formatTnd, parseTndToMillimes } from "../utils/money.js";
// Big balance display
import { BigMoney } from "../components/Money.jsx";
// SVG icons
import Icon from "../components/Icon.jsx";
// Error and loading messages
import { ErrorState, Loading } from "../components/StateMessage.jsx";
// "Go Premium" box
import PremiumHint from "../components/PremiumHint.jsx";

// Display name of each account type
const TYPE_LABELS = { checking: "Checking", savings: "Savings", cash: "Cash" };

// Accounts page
export default function AccountsPage({ user, version, onChange, notify, goTo }) {
  // The user's accounts (null while loading)
  const [accounts, setAccounts] = useState(null);
  // Loading error
  const [error, setError] = useState("");
  // Retry counter
  const [attempt, setAttempt] = useState(0);

  // New account form values
  const [form, setForm] = useState({ name: "", type: "checking", deposit: "" });
  // Form error
  const [formError, setFormError] = useState("");
  // True while creating
  const [creating, setCreating] = useState(false);

  const [editing, setEditing] = useState(null); // { id, name } while a name is being edited
  // Rename error
  const [editError, setEditError] = useState("");

  // Load the accounts
  useEffect(() => {
    // Ignore late answers
    let cancelled = false;
    // Clear the error
    setError("");
    // Ask the server
    getAccounts()
      // Got them
      .then((list) => {
        // Save them
        if (!cancelled) setAccounts(list);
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
  if (error && !accounts) return <ErrorState message={error} onRetry={() => setAttempt(attempt + 1)} />;
  // Still loading
  if (!accounts) return <Loading label="Loading your accounts" />;

  // Open accounts
  const active = accounts.filter((a) => a.status === "active");
  // Closed accounts
  const closed = accounts.filter((a) => a.status === "closed");
  // Total balance of open accounts
  const total = active.reduce((sum, a) => sum + a.balance, 0);
  // Free plan: 3 open accounts. The server enforces it; this only explains it before the click.
  // Max open accounts for the plan
  const maxAccounts = user.perks.maxOpenAccounts;
  // Free user at the limit?
  const atLimit = user.plan === "free" && active.length >= maxAccounts;

  // Creates a new account
  async function submitCreate(event) {
    // Do not reload the page
    event.preventDefault();
    // Clear the old error
    setFormError("");
    // No deposit by default
    let initialDeposit = 0;
    // A deposit was typed?
    if (form.deposit.trim() !== "") {
      // Convert it to millimes
      initialDeposit = parseTndToMillimes(form.deposit);
      // Invalid: show an error
      if (initialDeposit === null) return setFormError("Enter a valid amount, with up to 3 decimals.");
    }
    // Show "Creating…"
    setCreating(true);
    // Try
    try {
      // Ask the server
      const account = await createAccount({ name: form.name, type: form.type, initialDeposit });
      // Success message
      notify("success", "Account \"" + account.name + "\" created.");
      // Empty the form
      setForm({ name: "", type: "checking", deposit: "" });
      // Reload data
      onChange();
    // Failed
    } catch (err) {
      // Show the error
      setFormError(err.message);
    // Always
    } finally {
      // Enable the button again
      setCreating(false);
    }
  }

  // Saves a new account name
  async function submitRename(event) {
    // Do not reload the page
    event.preventDefault();
    // Clear the old error
    setEditError("");
    // Try
    try {
      // Ask the server
      await renameAccount(editing.id, editing.name);
      // Success message
      notify("success", "Account renamed.");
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

  // Closes an account (balance must be 0)
  async function handleClose(account) {
    // Try
    try {
      // Ask the server
      await closeAccount(account._id);
      // Success message
      notify("success", "\"" + account.name + "\" is now closed. Its history is kept.");
      // Reload data
      onChange();
    // Failed (e.g. money left)
    } catch (err) {
      // Show the error
      notify("error", err.message);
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
          <h1 className="page-title">Accounts</h1>
        </div>
      </div>

      {/* Two columns */}
      <div className="columns">
        {/* Left column */}
        <div className="grow-wide stack">
          {/* Grid of account cards */}
          <div className="cards-grid">
            {/* One card per open account */}
            {active.map((account) => {
              // Is this card being renamed?
              const isEditing = editing && editing.id === account._id;
              // The card
              return (
                // Card
                <article key={account._id} className="panel account-card" aria-labelledby={"acc-" + account._id}>
                  {/* Card header */}
                  <div className="account-card__head">
                    {/* Renaming? */}
                    {isEditing ? (
                      // Rename form
                      <form className="account-card__rename" onSubmit={submitRename}>
                        {/* Label */}
                        <label className="field">
                          {/* Hidden label for screen readers */}
                          <span className="sr-only">Account name</span>
                          {/* Name input */}
                          <input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} autoFocus aria-invalid={editError ? "true" : "false"} />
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
                        {/* Rename error? */}
                        {editError && (
                          // Error text
                          <p className="form-error" role="alert">
                            {/* Warning icon */}
                            <Icon name="warning" />
                            {editError}
                          </p>
                        )}
                      </form>
                    // Not renaming
                    ) : (
                      // Account name as title
                      <h2 className="panel__title account-card__name" id={"acc-" + account._id}>
                        {/* Name */}
                        {account.name}
                      </h2>
                    )}
                    {/* Type tag */}
                    <span className="tag">{TYPE_LABELS[account.type]}</span>
                  </div>

                  {/* Balance */}
                  <BigMoney millimes={account.balance} size={38} />
                  {/* Date of the last movement */}
                  <p className="muted small">{account.lastMovementAt ? "Last movement on " + formatDayYear(account.lastMovementAt) : "No movement yet"}</p>

                  {/* Buttons */}
                  <div className="row account-card__actions">
                    {/* Go to the history */}
                    <button type="button" className="btn btn--small" onClick={() => goTo("history")}>
                      View history
                    </button>
                    {/* Start renaming */}
                    <button type="button" className="btn btn--small" onClick={() => { setEditing({ id: account._id, name: account.name }); setEditError(""); }}>
                      Rename
                    </button>
                    {/* Close button */}
                    <button
                      // Not a submit button
                      type="button"
                      // CSS class
                      className="btn btn--small"
                      // Only when the balance is 0
                      disabled={account.balance !== 0}
                      // Tooltip explaining why it is disabled
                      title={account.balance !== 0 ? "Empty this account to close it" : undefined}
                      // Click: close it
                      onClick={() => handleClose(account)}
                    >
                      Close account
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Closed accounts panel */}
          <section className="panel" aria-labelledby="closed-title">
            {/* Title */}
            <h2 className="panel__title" id="closed-title" style={{ fontSize: 18 }}>
              Closed accounts
            </h2>
            {/* None? */}
            {closed.length === 0 ? (
              // Message
              <p className="muted" style={{ marginTop: 10 }}>
                No closed account.
              </p>
            // Otherwise a list
            ) : (
              // List
              <ul className="closed-list">
                {/* One row per closed account */}
                {closed.map((account) => (
                  // Row
                  <li key={account._id} className="closed-list__row">
                    {/* Text block */}
                    <div>
                      {/* Name */}
                      <p style={{ fontWeight: 600 }}>{account.name}</p>
                      {/* Close date */}
                      <p className="muted small">Closed on {formatDayYear(account.closedAt)}</p>
                    </div>
                    {/* Balance (0) */}
                    <p className="num neutral">{formatTnd(account.balance)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* New account form */}
        <form className="panel side-form" onSubmit={submitCreate} noValidate aria-labelledby="new-title">
          {/* Header */}
          <div>
            {/* Title */}
            <h2 className="panel__title" id="new-title">
              New account
            </h2>
            {/* Free plan: show the count */}
            {user.plan === "free" && (
              // "2 of 3 open accounts"
              <p className="muted small">
                {active.length} of {maxAccounts} open accounts on the free plan
              </p>
            )}
          </div>
          {/* At the limit: suggest Premium */}
          {atLimit && (
            // Premium box
            <PremiumHint goTo={goTo}>Premium gives you unlimited accounts.</PremiumHint>
          )}
          {/* Name label */}
          <label className="field">
            Account name
            {/* Name input */}
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="For example: holiday fund" />
          </label>
          {/* Type label */}
          <label className="field">
            Type
            {/* Type list */}
            <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {/* Checking */}
              <option value="checking">Checking</option>
              {/* Savings */}
              <option value="savings">Savings</option>
              {/* Cash */}
              <option value="cash">Cash</option>
            </select>
          </label>
          {/* Deposit label */}
          <label className="field">
            Initial deposit, optional
            {/* Input with TND unit */}
            <span className="input-money">
              {/* Deposit input */}
              <input className="input num" inputMode="decimal" value={form.deposit} onChange={(e) => setForm({ ...form, deposit: e.target.value })} placeholder="0.000" />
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
          {/* Create button (disabled while creating or at the limit) */}
          <button type="submit" className="btn btn--primary btn--block" disabled={creating || atLimit}>
            {/* Button text */}
            {creating ? "Creating…" : "Create the account"}
          </button>
        </form>
      </div>
    </>
  );
}
