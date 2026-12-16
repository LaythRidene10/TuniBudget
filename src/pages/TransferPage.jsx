// The two allowed hooks
import { useEffect, useState } from "react";
// API: accounts, step preview, transfer
import { getAccounts, planTransferSteps, transfer } from "../services/index.js";
// Money helpers
import { formatMillimes, formatTnd, parseTndToMillimes } from "../utils/money.js";
// SVG icons
import Icon from "../components/Icon.jsx";
// Shows the transfer journal
import TransferSteps from "../components/TransferSteps.jsx";
// Error and loading messages
import { ErrorState, Loading } from "../components/StateMessage.jsx";

// Transfer page
export default function TransferPage({ version, onChange, notify }) {
  // The user's accounts (null while loading)
  const [accounts, setAccounts] = useState(null);
  // Loading error
  const [loadError, setLoadError] = useState("");
  // Retry counter
  const [attempt, setAttempt] = useState(0);

  // Chosen source account id
  const [fromId, setFromId] = useState("");
  // Chosen destination account id
  const [toId, setToId] = useState("");
  // Amount typed in TND
  const [amountText, setAmountText] = useState("");
  // Optional note
  const [description, setDescription] = useState("");
  // Crash switch (for the ACID demo)
  const [simulateFailure, setSimulateFailure] = useState(false);

  // Form error message
  const [formError, setFormError] = useState("");
  // True while the transfer is being sent
  const [sending, setSending] = useState(false);
  // result: { ok: true, ...transferResult } | { ok: false, message, steps }
  // Result of the last transfer (null = none yet)
  const [result, setResult] = useState(null);

  // Load the accounts
  useEffect(() => {
    // Ignore late answers
    let cancelled = false;
    // Clear the error
    setLoadError("");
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
        if (!cancelled) setLoadError(err.message);
      });
    // When leaving
    return () => {
      // Ignore late answers
      cancelled = true;
    };
  // Reload when data changes or on retry
  }, [version, attempt]);

  // Error: show it with a retry button
  if (loadError && !accounts) return <ErrorState message={loadError} onRetry={() => setAttempt(attempt + 1)} />;
  // Still loading
  if (!accounts) return <Loading label="Loading your accounts" />;

  // Only open accounts can be used
  const active = accounts.filter((a) => a.status === "active");
  // Less than 2 open accounts?
  if (active.length < 2) {
    // Show a message instead of the form
    return (
      <>
        {/* Page header */}
        <div className="page-header">
          {/* Title block */}
          <div>
            {/* Title */}
            <h1 className="page-title">Transfer</h1>
          </div>
        </div>
        {/* Message box */}
        <div className="panel panel--fit">
          {/* Message */}
          <p className="state__title">You need two open accounts to make a transfer.</p>
          {/* Hint */}
          <p className="muted" style={{ marginTop: 8 }}>
            Open another account in the Accounts page first.
          </p>
        </div>
      </>
    );
  }

  // The selected accounts always exist and are always different.
  // Source account (chosen one, or the first)
  const from = active.find((a) => a._id === fromId) || active[0];
  // Destination (chosen one if different, else the first other one)
  const to = active.find((a) => a._id === toId && a._id !== from._id) || active.find((a) => a._id !== from._id);

  // Typed amount in millimes (or null)
  const amount = parseTndToMillimes(amountText);
  // Is the amount valid?
  const hasAmount = amount !== null && amount > 0;
  // Steps to preview before sending
  const preview = planTransferSteps({ fromName: from.name, toName: to.name, amount: hasAmount ? amount : 0, simulateFailure }).map((step) =>
    // Without an amount, show "Waiting for an amount."
    !hasAmount && (step.key === "debit" || (step.key === "credit" && !simulateFailure)) ? { ...step, detail: "Waiting for an amount." } : step
  );

  // Sends the transfer
  async function submit(event) {
    // Do not reload the page
    event.preventDefault();
    // Clear the old error
    setFormError("");
    // Amount missing or invalid?
    if (amount === null || amount <= 0) {
      // Show an error and stop
      return setFormError(amountText.trim() === "" ? "Enter the amount to send." : "Enter a valid amount greater than 0, with up to 3 decimals.");
    }
    // Show "in progress" and disable the button
    setSending(true);
    // Clear the old result
    setResult(null);
    // Try
    try {
      // Send the transfer to the server
      const done = await transfer({ fromAccountId: from._id, toAccountId: to._id, amount, description, simulateFailure });
      // Save the result
      setResult({ ok: true, ...done });
      // Clear the error
      setFormError("");
      // Empty the amount
      setAmountText("");
      // Empty the note
      setDescription("");
      // Show a success message
      notify("success", formatTnd(amount) + " sent from " + done.from.name + " to " + done.to.name + ".");
      // Reload data (balances changed)
      onChange();
    // Failed
    } catch (err) {
      // Errors raised inside the transaction carry the journal of what happened (and was undone).
      // The server sent the steps (rolled back)?
      if (err.steps) {
        // Show the failed journal
        setResult({ ok: false, message: err.message, steps: err.steps });
        // Reload data
        onChange();
      // Otherwise
      } else {
        // Show the error under the form
        setFormError(err.message);
      }
    // Always
    } finally {
      // Enable the button again
      setSending(false);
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
          <h1 className="page-title">Transfer</h1>
        </div>
      </div>

      {/* Two columns */}
      <div className="columns">
        {/* The transfer form */}
        <form className="panel grow-wide stack" onSubmit={submit} noValidate aria-labelledby="transfer-title">
          {/* Form title */}
          <h2 className="panel__title" id="transfer-title">
            New transfer
          </h2>

          {/* Source account choice */}
          <fieldset className="choice-group">
            {/* Label */}
            <legend>From</legend>
            {/* List of accounts */}
            <div className="choice-list">
              {/* One button per open account */}
              {active.map((account) => (
                // Account button (pressed if chosen)
                <button key={account._id} type="button" className="choice" aria-pressed={account._id === from._id} onClick={() => setFromId(account._id)}>
                  {/* Account name */}
                  <span className="choice__name">{account.name}</span>
                  {/* Its balance */}
                  <span className="choice__balance num">{formatMillimes(account.balance)} TND</span>
                </button>
              ))}
            </div>
          </fieldset>

          {/* Destination account choice */}
          <fieldset className="choice-group">
            {/* Label */}
            <legend>To</legend>
            {/* List of accounts */}
            <div className="choice-list">
              {/* One button per open account */}
              {active.map((account) => (
                // Account button
                <button
                  // Key for React
                  key={account._id}
                  // Not a submit button
                  type="button"
                  // CSS class
                  className="choice"
                  // Pressed if chosen
                  aria-pressed={account._id === to._id}
                  // Cannot pick the source account
                  disabled={account._id === from._id}
                  // Click: choose it
                  onClick={() => setToId(account._id)}
                >
                  {/* Account name */}
                  <span className="choice__name">{account.name}</span>
                  {/* Balance, or a note if it is the source */}
                  <span className="choice__balance num">{account._id === from._id ? "Selected as the source" : formatMillimes(account.balance) + " TND"}</span>
                </button>
              ))}
            </div>
          </fieldset>

          {/* Amount label */}
          <label className="field">
            Amount
            {/* Input with TND unit */}
            <span className="input-money">
              {/* Amount input */}
              <input className="input num" inputMode="decimal" value={amountText} onChange={(e) => { setAmountText(e.target.value); setFormError(""); }} placeholder="0.000" aria-invalid={formError ? "true" : "false"} />
              {/* TND */}
              <span className="input-money__unit">TND</span>
            </span>
          </label>

          {/* Note label */}
          <label className="field">
            Description, optional
            {/* Note input */}
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={"Transfer to " + to.name} />
          </label>

          {/* Crash switch label */}
          <label className="check">
            {/* Checkbox */}
            <input type="checkbox" checked={simulateFailure} onChange={(e) => setSimulateFailure(e.target.checked)} />
            <span>
              Simulate a crash before the credit
            </span>
          </label>

          {/* Show the form error if any */}
          {formError && (
            // Error text
            <p className="form-error" role="alert">
              {/* Warning icon */}
              <Icon name="warning" />
              {formError}
            </p>
          )}

          {/* Send button (disabled while sending) */}
          <button type="submit" className="btn btn--primary btn--block" disabled={sending}>
            {/* Button text */}
            {sending ? "Transfer in progress…" : "Send the transfer"}
          </button>
        </form>

        {/* Right column: the journal */}
        <aside className="panel side-form" aria-labelledby="journal-title">
          {/* Nothing sent yet: show the preview */}
          {result === null && (
            <>
              {/* Header */}
              <div>
                {/* Title */}
                <h2 className="panel__title" id="journal-title">
                  What will happen
                </h2>
              </div>
              {/* Preview steps */}
              <TransferSteps steps={preview} />
            </>
          )}

          {/* Transfer succeeded */}
          {result !== null && result.ok && (
            <>
              {/* Header */}
              <div>
                {/* Title */}
                <h2 className="panel__title" id="journal-title">
                  Transfer completed
                </h2>
              </div>
              {/* Success message */}
              <p className="notice notice--ok" role="status">
                {/* Check icon */}
                <Icon name="check" />
                <span>
                  {formatTnd(result.amount)} moved from {result.from.name} to {result.to.name}.
                </span>
              </p>
              {/* Real steps from the server */}
              <TransferSteps steps={result.steps} />
              {/* New balances */}
              <dl className="result-balances">
                {/* Source */}
                <div>
                  {/* Name */}
                  <dt>{result.from.name}</dt>
                  {/* New balance */}
                  <dd className="num">{formatTnd(result.from.balance)}</dd>
                </div>
                {/* Destination */}
                <div>
                  {/* Name */}
                  <dt>{result.to.name}</dt>
                  {/* New balance */}
                  <dd className="num">{formatTnd(result.to.balance)}</dd>
                </div>
              </dl>
            </>
          )}

          {/* Transfer failed and was rolled back */}
          {result !== null && !result.ok && (
            <>
              {/* Header */}
              <div>
                {/* Title */}
                <h2 className="panel__title" id="journal-title">
                  Transfer rolled back
                </h2>
              </div>
              {/* Error message */}
              <p className="notice notice--error" role="alert">
                {/* Warning icon */}
                <Icon name="warning" />
                {/* Server message */}
                <span>{result.message}</span>
              </p>
              {/* Steps showing where it stopped */}
              {result.steps.length > 0 && <TransferSteps steps={result.steps} />}
            </>
          )}
        </aside>
      </div>
    </>
  );
}
