// The two allowed hooks
import { useEffect, useState } from "react";
// API functions:
import {
  // Accounts
  getAccounts,
  // Balance curve
  getBalanceHistory,
  // Budgets
  getBudgets,
  // Categories
  getCategories,
  // Month summary
  getMonthSummary,
  // Spending per category
  getSpendingByCategory,
  // History
  getTransactions,
} from "../services/index.js";
// Date helpers
import { currentMonthKey, formatDay, formatDayYear, monthLabel, monthName } from "../utils/dates.js";
// Money helpers
import { formatMillimes, formatTnd } from "../utils/money.js";
// Star background
import { StarPattern } from "../components/StarMark.jsx";
// Amount displays
import { Amount, BigMoney } from "../components/Money.jsx";
// Balance curve
import BalanceChart from "../components/BalanceChart.jsx";
// Spending bars
import CategoryBars from "../components/CategoryBars.jsx";
// Budget status badge
import BudgetStatus from "../components/BudgetStatus.jsx";
// Progress bar
import Meter from "../components/Meter.jsx";
// SVG icons
import Icon from "../components/Icon.jsx";
// Empty, error and loading messages
import { EmptyState, ErrorState, Loading } from "../components/StateMessage.jsx";

// Chart ranges in days
const RANGES = [30, 90, 365]; // 365 days is Premium (the server refuses it on the free plan)

// Dashboard page
export default function DashboardPage({ user, version, goTo }) {
  // This month as "YYYY-MM"
  const month = currentMonthKey();
  // Chart range (90 days by default)
  const [days, setDays] = useState(90);
  // Loaded data
  const [data, setData] = useState(null);
  // Loading error
  const [error, setError] = useState("");
  // Retry counter
  const [attempt, setAttempt] = useState(0);

  // Load everything for the dashboard
  useEffect(() => {
    // Ignore late answers
    let cancelled = false;
    // Clear the error
    setError("");
    // Run 7 requests at the same time
    Promise.all([
      // Accounts
      getAccounts(),
      // Month summary
      getMonthSummary(month),
      // Spending per category
      getSpendingByCategory(month),
      // Budgets
      getBudgets(month),
      // Balance curve
      getBalanceHistory({ days }),
      // Last 12 movements
      getTransactions({ page: 1, limit: 12 }),
      // Categories
      getCategories(),
    ])
      // All answers arrived
      .then(([accounts, summary, spending, budgets, history, recent, categories]) => {
        // Save them
        if (!cancelled) setData({ accounts, summary, spending, budgets, history, recent, categories });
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
  // Reload when data, range, month or retry changes
  }, [version, days, month, attempt]);

  // Error: show it with a retry button
  if (error && !data) return <ErrorState message={error} onRetry={() => setAttempt(attempt + 1)} />;
  // Still loading
  if (!data) return <Loading label="Loading your dashboard" />;

  // Unpack the data
  const { accounts, summary, spending, budgets, history, recent, categories } = data;
  // Open accounts
  const activeAccounts = accounts.filter((a) => a.status === "active");
  // Total balance of all accounts
  const total = accounts.reduce((sum, a) => sum + a.balance, 0);
  // Account name from its id
  const accountName = (id) => (accounts.find((a) => a._id === id) || {}).name || "";
  // Category name from its id
  const categoryLabel = (id) => (categories.find((c) => c._id === id) || {}).name || "";

  // A transfer is two ledger entries; the dashboard lists it once (the debit side).
  // Latest movements (a transfer shown once, by its debit)
  const latest = recent.items.filter((t) => !(t.transferId && t.type === "credit")).slice(0, 6);


  // Share of income spent, in %
  const spentPercent = summary.spentShare === null ? null : Math.round(summary.spentShare * 100);

  // What is shown
  return (
    <>
      {/* Page header */}
      <div className="page-header">
        {/* Title block */}
        <div>
          {/* Hello + first name */}
          <h1 className="page-title">Hello, {user.fullName.split(" ")[0]}</h1>
        </div>
        {/* Buttons */}
        <div className="page-actions">
          {/* Go to the history */}
          <button type="button" className="btn" onClick={() => goTo("history")}>
            Add an operation
          </button>
          {/* Go to the transfer page */}
          <button type="button" className="btn btn--primary" onClick={() => goTo("transfer")}>
            Make a transfer
          </button>
        </div>
      </div>

      {/* Premium user: show the end date */}
      {user.role === "premium" && (
        // Green notice
        <p className="notice notice--ok" role="status" style={{ marginBottom: 20 }}>
          {/* Check icon */}
          <Icon name="check" />
          {/* Text */}
          <span>
            Premium is active{user.subscription ? " until " + formatDayYear(user.subscription.expiresAt) : ""}.
            {/* Link to manage the subscription */}
            <button type="button" className="link-button" style={{ marginLeft: 8 }} onClick={() => goTo("plan")}>
              Manage subscription
            </button>
          </span>
        </p>
      )}
      {/* Free user: suggest Premium */}
      {user.role === "user" && (
        // Info notice
        <p className="notice notice--info" role="status" style={{ marginBottom: 20 }}>
          {/* Info icon */}
          <Icon name="info" />
          {/* Text */}
          <span>
            You are on the free plan.
            {/* Link to the plan page */}
            <button type="button" className="link-button" style={{ marginLeft: 8 }} onClick={() => goTo("plan")}>
              Upgrade to Premium
            </button>{" "}
            for advanced analytics, reports and savings goals.
          </span>
        </p>
      )}

      {/* First row */}
      <div className="columns columns--stretch">
        {/* Green balance card */}
        <section className="hero" aria-label="Total balance">
          {/* Star background */}
          <StarPattern id="hero-pattern" />
          {/* Top part */}
          <div className="hero__top">
            {/* The time range of the chart sits at the top right of the card. */}
            {/* Header */}
            <div className="hero__head">
              {/* Number of accounts */}
              <p className="hero__label">Total balance across {activeAccounts.length} {activeAccounts.length === 1 ? "account" : "accounts"}</p>
              {/* Range buttons */}
              <div className="segmented segmented--on-dark" role="group" aria-label="Time range">
                {/* One button per range */}
                {RANGES.map((range) => {
                  // Locked if the plan does not allow it
                  const locked = !user.perks.chartDays.includes(range);
                  // The button
                  return (
                  // Button
                  <button
                    // Key for React
                    key={range}
                    // Not a submit button
                    type="button"
                    // CSS class
                    className="segmented__option"
                    // Pressed if chosen
                    aria-pressed={days === range}
                    // Tooltip if locked
                    title={locked ? "Premium feature" : undefined}
                    // Locked: go to the plan page, else change the range
                    onClick={() => (locked ? goTo("plan") : setDays(range))}
                  >
                    {/* Lock icon if locked */}
                    {locked && <Icon name="lock" size={12} />}
                    {range} days
                  </button>
                  );
                })}
              </div>
            </div>
            {/* Total balance */}
            <BigMoney millimes={total} size={64} />
            {/* Change this month */}
            <p className="hero__delta">
              {formatTnd(summary.net, { signed: true })} since {monthName(month)} 1
            </p>
          </div>

          {/* Bottom part */}
          <div className="hero__bottom">
            {/* Chart header */}
            <div className="hero__chart-head">
              {/* Chart title */}
              <p className="hero__label">Balance over the last {days} days</p>
            </div>
            {/* Balance curve */}
            <BalanceChart points={history.points} />
            {/* Balance of each account */}
            <ul className="hero__chips">
              {/* One chip per open account */}
              {activeAccounts.map((account) => (
                // Chip
                <li key={account._id} className="chip">
                  {/* Name */}
                  <p className="chip__name">{account.name}</p>
                  {/* Balance */}
                  <p className="num chip__value">{formatMillimes(account.balance)}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Month summary panel */}
        <section className="panel summary" aria-labelledby="summary-title">
          {/* Title */}
          <h2 className="panel__title" id="summary-title">
            {monthLabel(month)} at a glance
          </h2>
          {/* List */}
          <dl className="summary__list">
            {/* Income row */}
            <div className="summary__row">
              {/* Label */}
              <dt>Income</dt>
              {/* Income */}
              <dd className="num pos summary__value">{formatMillimes(summary.income, { signed: true })}</dd>
            </div>
            {/* Expenses row */}
            <div className="summary__row">
              {/* Label */}
              <dt>Expenses</dt>
              {/* Expenses */}
              <dd className="num neg summary__value">{formatMillimes(-summary.expenses)}</dd>
            </div>
            {/* Total row */}
            <div className="summary__row summary__row--total">
              {/* Label */}
              <dt>Left this month</dt>
              {/* What is left (green or red) */}
              <dd className={"num summary__total " + (summary.net >= 0 ? "pos" : "neg")}>{formatMillimes(summary.net, { signed: true })}</dd>
            </div>
          </dl>
          {/* Footer */}
          <div className="summary__foot">
            {/* No income? */}
            {spentPercent === null ? (
              // Message
              <p className="muted small">No income recorded this month yet.</p>
            // Otherwise
            ) : (
              <>
                {/* Bar of income spent */}
                <Meter percent={spentPercent} label={spentPercent + " % of this month's income already spent"} />
                {/* Text */}
                <p className="muted small" style={{ marginTop: 10 }}>
                  {spentPercent} % of this month's income is already spent.
                </p>
              </>
            )}
          </div>
        </section>
      </div>

      {/* Second row */}
      <div className="columns columns--stretch columns--gap-top">
        {/* Spending panel */}
        <section className="panel grow" aria-labelledby="spending-title">
          {/* Title */}
          <h2 className="panel__title" id="spending-title">
            Where the money goes
          </h2>
          {/* Content */}
          <div style={{ marginTop: 22 }}>
            {/* Empty message or category bars */}
            {spending.length === 0 ? <EmptyState title="No spending yet this month">Expenses you add will show up here.</EmptyState> : <CategoryBars items={spending} />}
          </div>
        </section>

        {/* Budgets panel */}
        <section className="panel grow" aria-labelledby="budgets-title">
          {/* Header */}
          <div className="panel__head">
            {/* Title */}
            <h2 className="panel__title" id="budgets-title">
              {monthName(month)} budgets
            </h2>
            {/* Link to the budgets page */}
            <button type="button" className="link-button" onClick={() => goTo("budgets")}>
              See all budgets
            </button>
          </div>
          {/* No budget? */}
          {budgets.items.length === 0 ? (
            // Empty message
            <EmptyState title="No budgets yet">Set a monthly limit for a category to get alerts.</EmptyState>
          // Otherwise
          ) : (
            // List
            <ul className="budget-list">
              {/* First 4 budgets */}
              {budgets.items.slice(0, 4).map((budget) => (
                // Item
                <li key={budget._id}>
                  {/* Header */}
                  <div className="budget-list__head">
                    {/* Category name */}
                    <span className="budget-list__name">{budget.categoryName}</span>
                    {/* Status badge */}
                    <BudgetStatus status={budget.status} percent={budget.percent} />
                  </div>
                  {/* Progress bar */}
                  <Meter percent={budget.percent} status={budget.status} label={budget.categoryName + ", " + budget.percent + " % of the budget used"} />
                  {/* Spent of limit */}
                  <p className="muted small num">
                    {formatMillimes(budget.spent)} of {formatMillimes(budget.limit)} TND
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Latest movements panel */}
      <section className="panel" aria-labelledby="latest-title" style={{ marginTop: 20 }}>
        {/* Header */}
        <div className="panel__head" style={{ marginBottom: 16 }}>
          {/* Title */}
          <h2 className="panel__title" id="latest-title">
            Latest movements
          </h2>
          {/* Link to the history */}
          <button type="button" className="link-button" onClick={() => goTo("history")}>
            Full history
          </button>
        </div>
        {/* None? */}
        {latest.length === 0 ? (
          // Empty message
          <EmptyState title="No movements yet">Add an expense or an income to start your history.</EmptyState>
        // Otherwise a table
        ) : (
          // Scrollable box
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
                </tr>
              </thead>
              {/* Body */}
              <tbody>
                {/* One row per movement */}
                {latest.map((t) => (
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
