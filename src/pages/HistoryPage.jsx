// The two allowed hooks
import { useEffect, useState } from "react";
// API: add operation, CSV export, accounts, categories, history
import { addOperation, exportTransactionsCsv, getAccounts, getCategories, getTransactions } from "../services/index.js";
// Date formatting
import { formatDay, formatDayYear } from "../utils/dates.js";
// Money helpers
import { formatMillimes, parseTndToMillimes } from "../utils/money.js";
// Signed amount display
import { Amount } from "../components/Money.jsx";
// SVG icons
import Icon from "../components/Icon.jsx";
// Page buttons
import Pagination from "../components/Pagination.jsx";
// Custom date picker
import DatePicker from "../components/DatePicker.jsx";
// "Go Premium" box
import PremiumHint from "../components/PremiumHint.jsx";
// Empty, error and loading messages
import { EmptyState, ErrorState, Loading } from "../components/StateMessage.jsx";

// 10 rows per page
const PAGE_SIZE = 10;
// Filters when nothing is chosen
const NO_FILTERS = { accountId: "", type: "all", categoryId: "", from: "", to: "", min: "", max: "" };
// Empty "add operation" form
const EMPTY_FORM = { accountId: "", kind: "expense", categoryId: "", amount: "", description: "" };

// History page
export default function HistoryPage({ user, version, onChange, notify, goTo }) {
  // Accounts and categories
  const [meta, setMeta] = useState(null); // { accounts, categories }
  // Their loading error
  const [metaError, setMetaError] = useState("");

  // Chosen filters
  const [filters, setFilters] = useState(NO_FILTERS);
  // Current page
  const [page, setPage] = useState(1);
  // Current page of movements
  const [list, setList] = useState(null);
  // Its loading error
  const [listError, setListError] = useState("");
  // Retry counter
  const [attempt, setAttempt] = useState(0);

  // Add operation form values
  const [form, setForm] = useState(EMPTY_FORM);
  // Form error
  const [formError, setFormError] = useState("");
  // True while saving
  const [saving, setSaving] = useState(false);
  // True while exporting
  const [exporting, setExporting] = useState(false);

  // Load accounts and categories
  useEffect(() => {
    // Ignore late answers
    let cancelled = false;
    // Clear the error
    setMetaError("");
    // Load both at the same time
    Promise.all([getAccounts(), getCategories()])
      // Got them
      .then(([accounts, categories]) => {
        // Save them
        if (!cancelled) setMeta({ accounts, categories });
      })
      // Error
      .catch((err) => {
        // Show it
        if (!cancelled) setMetaError(err.message);
      });
    // When leaving
    return () => {
      // Ignore late answers
      cancelled = true;
    };
  // Reload when data changes or on retry
  }, [version, attempt]);

  // Amount filters: an empty box means "no limit"; an invalid text is reported and ignored.
  // Min amount in millimes (or null)
  const minAmount = filters.min.trim() === "" ? null : parseTndToMillimes(filters.min);
  // Max amount in millimes (or null)
  const maxAmount = filters.max.trim() === "" ? null : parseTndToMillimes(filters.max);
  // Min typed but invalid?
  const minInvalid = filters.min.trim() !== "" && minAmount === null;
  // Max typed but invalid?
  const maxInvalid = filters.max.trim() !== "" && maxAmount === null;
  // Start date after end date?
  const rangeInvalid = filters.from !== "" && filters.to !== "" && filters.from > filters.to;

  // Query sent to the server
  const query = {
    // Account filter
    accountId: filters.accountId,
    // Type filter
    type: filters.type,
    // Category filter
    categoryId: filters.categoryId,
    // Start date (ignored if invalid range)
    from: rangeInvalid ? "" : filters.from,
    // End date (ignored if invalid range)
    to: rangeInvalid ? "" : filters.to,
    // Min amount
    minAmount,
    // Max amount
    maxAmount,
    // Page
    page,
    // Rows per page
    limit: PAGE_SIZE,
  };
  // Query as text, to know when it changes
  const queryKey = JSON.stringify(query);

  // Load the movements
  useEffect(() => {
    // Ignore late answers
    let cancelled = false;
    // Clear the error
    setListError("");
    // Ask the server
    getTransactions(query)
      // Got them
      .then((result) => {
        // Too late: stop
        if (cancelled) return;
        // Save them
        setList(result);
        // The server corrected the page: follow it
        if (result.page !== page) setPage(result.page);
      })
      // Error
      .catch((err) => {
        // Show it
        if (!cancelled) setListError(err.message);
      });
    // When leaving
    return () => {
      // Ignore late answers
      cancelled = true;
    };
  // Reload when the query, data or retry changes
  }, [queryKey, version, attempt]);

  // Error: show it with a retry button
  if (metaError && !meta) return <ErrorState message={metaError} onRetry={() => setAttempt(attempt + 1)} />;
  // Still loading
  if (!meta) return <Loading label="Loading your history" />;

  // Unpack
  const { accounts, categories } = meta;
  // Open accounts
  const activeAccounts = accounts.filter((a) => a.status === "active");
  // Account name from its id
  const accountName = (id) => (accounts.find((a) => a._id === id) || {}).name || "";
  // Category name from its id
  const categoryLabel = (id) => (categories.find((c) => c._id === id) || {}).name || "";
  // Is any filter set?
  const filtersActive = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);

  // Account in the form (chosen one or the first open one)
  const formAccountId = activeAccounts.some((a) => a._id === form.accountId) ? form.accountId : activeAccounts[0] ? activeAccounts[0]._id : "";
  // Categories that match expense or income
  const formCategories = categories.filter((c) => c.kind === form.kind);

  // Changes one filter
  function setFilter(field, value) {
    // Save it
    setFilters({ ...filters, [field]: value });
    // Back to page 1
    setPage(1);
  }

  // Downloads the history as CSV (Premium)
  async function handleExport() {
    // Show "Exporting…"
    setExporting(true);
    // Try
    try {
      // Same filters, without page and limit
      const { page: _page, limit: _limit, ...filtersOnly } = query;
      // Download
      await exportTransactionsCsv(filtersOnly);
      // Success message
      notify("success", "Your history was downloaded as a CSV file.");
    // Failed
    } catch (err) {
      // Show the error
      notify("error", err.message);
    // Always
    } finally {
      // Enable the button again
      setExporting(false);
    }
  }

  // Adds an expense or an income
  async function submitOperation(event) {
    // Do not reload the page
    event.preventDefault();
    // Clear the old error
    setFormError("");
    // Amount in millimes
    const amount = parseTndToMillimes(form.amount);
    // Empty amount: error
    if (form.amount.trim() === "") return setFormError("Enter an amount.");
    // Invalid amount: error
    if (amount === null || amount <= 0) return setFormError("Enter a valid amount greater than 0, with up to 3 decimals.");
    // No category: error
    if (!form.categoryId) return setFormError("Choose a category.");
    // Show "Adding…"
    setSaving(true);
    // Try
    try {
      // Send it to the server
      await addOperation({ accountId: formAccountId, kind: form.kind, amount, categoryId: form.categoryId, description: form.description });
      // Success message
      notify("success", (form.kind === "income" ? "Income" : "Expense") + " of " + formatMillimes(amount) + " TND added.");
      // Empty the form, keep account and kind
      setForm({ ...EMPTY_FORM, accountId: formAccountId, kind: form.kind });
      // Back to page 1
      setPage(1);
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

  // What is shown
  return (
    <>
      {/* Page header */}
      <div className="page-header">
        {/* Title block */}
        <div>
          {/* Title */}
          <h1 className="page-title">History</h1>
        </div>
        {/* Premium: real export button */}
        {user.perks.csvExport ? (
          // Export button
          <button type="button" className="btn" onClick={handleExport} disabled={exporting}>
            {/* Button text */}
            {exporting ? "Exporting…" : "Export CSV"}
          </button>
        // Free: locked button
        ) : (
          // Goes to the plan page
          <button type="button" className="btn btn--locked" onClick={() => goTo("plan")} title="Premium feature">
            {/* Lock icon */}
            <Icon name="lock" />
            Export CSV
          </button>
        )}
      </div>

      {/* Two columns */}
      <div className="columns">
        {/* Left column */}
        <div className="grow-wide stack">
          {/* Filters panel */}
          <section className="panel" aria-labelledby="filters-title">
            {/* Header */}
            <div className="panel__head">
              {/* Title */}
              <h2 className="panel__title" id="filters-title" style={{ fontSize: 18 }}>
                Filters
              </h2>
              {/* Any filter set? */}
              {filtersActive && (
                // Clear button
                <button type="button" className="link-button" onClick={() => { setFilters(NO_FILTERS); setPage(1); }}>
                  Clear filters
                </button>
              )}
            </div>
            {/* Filter fields */}
            <div className="filters">
              {/* Account label */}
              <label className="field">
                Account
                {/* Account list */}
                <select className="input" value={filters.accountId} onChange={(e) => setFilter("accountId", e.target.value)}>
                  {/* All accounts */}
                  <option value="">All accounts</option>
                  {/* One option per account */}
                  {accounts.map((a) => (
                    // Option
                    <option key={a._id} value={a._id}>
                      {a.name}
                      {a.status === "closed" ? " (closed)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              {/* Type label */}
              <label className="field">
                Type
                {/* Type list */}
                <select className="input" value={filters.type} onChange={(e) => setFilter("type", e.target.value)}>
                  {/* All */}
                  <option value="all">All movements</option>
                  {/* Expenses */}
                  <option value="expense">Expenses</option>
                  {/* Income */}
                  <option value="income">Income</option>
                  {/* Transfers */}
                  <option value="transfer">Transfers</option>
                </select>
              </label>
              {/* Category label */}
              <label className="field">
                Category
                {/* Category list */}
                <select className="input" value={filters.categoryId} onChange={(e) => setFilter("categoryId", e.target.value)}>
                  {/* All categories */}
                  <option value="">All categories</option>
                  {/* One option per category */}
                  {categories.map((c) => (
                    // Option
                    <option key={c._id} value={c._id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              {/* Start date field */}
              <div className="field">
                {/* Label */}
                <span id="filter-from-label">From</span>
                {/* Date picker */}
                <DatePicker id="filter-from" labelledBy="filter-from-label" value={filters.from} onChange={(v) => setFilter("from", v)} invalid={rangeInvalid} />
              </div>
              {/* End date field */}
              <div className="field">
                {/* Label */}
                <span id="filter-to-label">To</span>
                {/* Date picker */}
                <DatePicker id="filter-to" labelledBy="filter-to-label" value={filters.to} onChange={(v) => setFilter("to", v)} invalid={rangeInvalid} />
              </div>
              {/* Amount fields */}
              <div className="filters__amounts">
                {/* Min label */}
                <label className="field">
                  Minimum amount
                  {/* Input with TND unit */}
                  <span className="input-money">
                    {/* Min input */}
                    <input className="input num" inputMode="decimal" value={filters.min} onChange={(e) => setFilter("min", e.target.value)} placeholder="0.000" aria-invalid={minInvalid ? "true" : "false"} />
                    {/* TND */}
                    <span className="input-money__unit">TND</span>
                  </span>
                </label>
                {/* Max label */}
                <label className="field">
                  Maximum amount
                  {/* Input with TND unit */}
                  <span className="input-money">
                    {/* Max input */}
                    <input className="input num" inputMode="decimal" value={filters.max} onChange={(e) => setFilter("max", e.target.value)} placeholder="No limit" aria-invalid={maxInvalid ? "true" : "false"} />
                    {/* TND */}
                    <span className="input-money__unit">TND</span>
                  </span>
                </label>
              </div>
            </div>
            {/* A filter is invalid? */}
            {(rangeInvalid || minInvalid || maxInvalid) && (
              // Error text
              <p className="form-error" role="alert" style={{ marginTop: 14 }}>
                {/* Warning icon */}
                <Icon name="warning" />
                {/* Which problem */}
                {rangeInvalid ? "The start date is after the end date, so the dates are ignored." : "An amount filter is not a valid number, so it is ignored."}
              </p>
            )}
            {/* Free plan with a history limit? */}
            {list && list.historyFrom && (
              // Premium box
              <PremiumHint goTo={goTo} compact>
                The free plan shows movements since {formatDayYear(list.historyFrom)}. Premium shows your full history.
              </PremiumHint>
            )}
          </section>

          {/* Movements panel */}
          <section className="panel" aria-labelledby="ledger-title">
            {/* Hidden title for screen readers */}
            <h2 className="sr-only" id="ledger-title">
              Movements
            </h2>
            {/* Error? */}
            {listError && !list ? (
              // Error with retry
              <ErrorState message={listError} onRetry={() => setAttempt(attempt + 1)} />
            // Loading?
            ) : !list ? (
              // Loading message
              <Loading label="Loading movements" />
            // Nothing found?
            ) : list.total === 0 ? (
              // Empty message
              <EmptyState title="No movement matches these filters">
                {/* Hint */}
                {filtersActive ? "Try removing a filter to see more." : "Add an expense or an income to start your history."}
              </EmptyState>
            // Otherwise the table
            ) : (
              <>
                {/* Scrollable box */}
                <div className="table-wrap">
                  {/* Table */}
                  <table>
                    {/* Header */}
                    <thead>
                      {/* Header row */}
                      <tr>
                        {/* Date */}
                        <th scope="col">Date</th>
                        {/* Description */}
                        <th scope="col">Description</th>
                        {/* Account */}
                        <th scope="col">Account</th>
                        {/* Category */}
                        <th scope="col">Category</th>
                        {/* Amount */}
                        <th scope="col" className="right">
                          Amount (TND)
                        </th>
                        {/* Balance after */}
                        <th scope="col" className="right">
                          Balance after
                        </th>
                      </tr>
                    </thead>
                    {/* Body */}
                    <tbody>
                      {/* One row per movement */}
                      {list.items.map((t) => (
                        // Row
                        <tr key={t._id}>
                          {/* Date */}
                          <td className="num nowrap">{formatDay(t.date)}</td>
                          {/* Description */}
                          <td>{t.description}</td>
                          {/* Account name */}
                          <td>{accountName(t.accountId)}</td>
                          {/* Category cell */}
                          <td>
                            {/* Category tag */}
                            <span className="tag">{categoryLabel(t.categoryId)}</span>
                          </td>
                          {/* Amount cell */}
                          <td className="right">
                            {/* Amount (neutral for transfers) */}
                            <Amount millimes={t.amount} type={t.type} neutral={Boolean(t.transferId)} />
                          </td>
                          {/* Balance after */}
                          <td className="right num muted">{formatMillimes(t.balanceAfter)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {/* Page buttons */}
                <Pagination page={list.page} totalPages={list.totalPages} total={list.total} limit={list.limit} onChange={setPage} />
              </>
            )}
          </section>
        </div>

        {/* Add operation form */}
        <form className="panel side-form" onSubmit={submitOperation} noValidate aria-labelledby="operation-title">
          {/* Header */}
          <div>
            {/* Title */}
            <h2 className="panel__title" id="operation-title">
              Add an operation
            </h2>
          </div>

          {/* Expense / Income switch */}
          <div className="segmented" role="group" aria-label="Kind of operation">
            {/* Expense button */}
            <button type="button" className="segmented__option" aria-pressed={form.kind === "expense"} onClick={() => setForm({ ...form, kind: "expense", categoryId: "" })}>
              Expense
            </button>
            {/* Income button */}
            <button type="button" className="segmented__option" aria-pressed={form.kind === "income"} onClick={() => setForm({ ...form, kind: "income", categoryId: "" })}>
              Income
            </button>
          </div>

          {/* Account label */}
          <label className="field">
            Account
            {/* Account list */}
            <select className="input" value={formAccountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })}>
              {/* One option per open account */}
              {activeAccounts.map((a) => (
                // Option
                <option key={a._id} value={a._id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>

          {/* Amount label */}
          <label className="field">
            Amount
            {/* Input with TND unit */}
            <span className="input-money">
              {/* Amount input */}
              <input className="input num" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="0.000" />
              {/* TND */}
              <span className="input-money__unit">TND</span>
            </span>
          </label>

          {/* Category label */}
          <label className="field">
            Category
            {/* Category list */}
            <select className="input" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
              {/* Placeholder option */}
              <option value="">Choose a category</option>
              {/* Matching categories */}
              {formCategories.map((c) => (
                // Option
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          {/* Description label */}
          <label className="field">
            Description
            {/* Description input */}
            <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={form.kind === "expense" ? "For example: groceries" : "For example: freelance job"} />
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

          {/* Submit button */}
          <button type="submit" className="btn btn--primary btn--block" disabled={saving || activeAccounts.length === 0}>
            {/* Button text */}
            {saving ? "Adding…" : form.kind === "expense" ? "Add the expense" : "Add the income"}
          </button>
        </form>
      </div>
    </>
  );
}
