// The two allowed hooks
import { useEffect, useState } from "react";
// API functions:
import {
  // Cancel renewal
  cancelSubscription,
  // Add money to a goal
  contributeToGoal,
  // Create a goal
  createGoal,
  // Download a report
  downloadReport,
  // Accounts
  getAccounts,
  // Categories
  getCategories,
  // Current user
  getCurrentUser,
  // Goals
  getGoals,
  // Advice
  getInsights,
  // My subscription
  getMySubscription,
  // Monthly stats
  getPremiumAnalytics,
  // Report
  getReport,
  // Plans
  getSubscriptionPlans,
  // Year comparison
  getYearComparison,
  // Remove a goal
  removeGoal,
  // Advanced search
  searchTransactions,
  // Change a goal
  updateGoal,
} from "../services/index.js";
// Date helpers
import { currentMonthKey, dayKey, formatDay, formatDayYear, monthLabel, monthName } from "../utils/dates.js";
// Money helpers
import { formatMillimes, formatTnd, parseTndToMillimes } from "../utils/money.js";
// Spending bars
import CategoryBars from "../components/CategoryBars.jsx";
// Custom date picker
import DatePicker from "../components/DatePicker.jsx";
// SVG icons
import Icon from "../components/Icon.jsx";
// Progress bar
import Meter from "../components/Meter.jsx";
// Page buttons
import Pagination from "../components/Pagination.jsx";
// Empty, error and loading messages
import { EmptyState, ErrorState, Loading } from "../components/StateMessage.jsx";

// 20 search results per page
const PAGE_SIZE = 20;
// Search filters when nothing is chosen
const NO_SEARCH = { q: "", type: "all", sort: "date_desc", from: "", to: "", min: "", max: "", categoryId: "", accountId: "" };
// Empty goal form
const EMPTY_GOAL = { name: "", target: "", targetDate: "", note: "" };

// Text for a subscription status
function statusLabel(subscription) {
  // No subscription: Free
  if (!subscription) return "Free";
  // Active
  if (subscription.status === "active") return "Active";
  // Cancelled
  if (subscription.status === "cancelled") return "Cancelled";
  // Suspended
  if (subscription.status === "suspended") return "Suspended";
  // Otherwise expired
  return "Expired";
}

// Default report start: 1st day, 2 months ago
function reportStart() {
  // Now
  const now = new Date();
  return dayKey(new Date(now.getFullYear(), now.getMonth() - 2, 1)); // local date, not UTC (Sep 1 stayed Aug 31 in Tunisia)
}

// Premium tools page
export default function PremiumPage({ user, version, onChange, notify, onUserChange, goTo }) {
  // My subscription
  const [subscription, setSubscription] = useState(null);
  // Plans
  const [plans, setPlans] = useState([]);
  // Payment mode
  const [paymentMode, setPaymentMode] = useState("test");
  // Loading error
  const [error, setError] = useState("");
  // Retry counter
  const [attempt, setAttempt] = useState(0);
  // Action in progress
  const [busy, setBusy] = useState("");

  const [premium, setPremium] = useState(null); // analytics, comparison, insights, goals, accounts, categories
  // Premium data error
  const [premiumError, setPremiumError] = useState("");

  // Report start date
  const [reportFrom, setReportFrom] = useState(reportStart);
  // Report end date (today)
  const [reportTo, setReportTo] = useState(() => dayKey(new Date()));
  // Loaded report
  const [report, setReport] = useState(null);
  // Report error
  const [reportError, setReportError] = useState("");
  // True while loading the report
  const [reportBusy, setReportBusy] = useState(false);

  // Goal form values
  const [goalForm, setGoalForm] = useState(EMPTY_GOAL);
  // Goal form error
  const [goalError, setGoalError] = useState("");
  // Goal action in progress
  const [goalBusy, setGoalBusy] = useState("");
  // Contribution amount typed per goal
  const [contributions, setContributions] = useState({});

  // Search filters
  const [search, setSearch] = useState(NO_SEARCH);
  // Search page
  const [searchPage, setSearchPage] = useState(1);
  // Search results
  const [searchResult, setSearchResult] = useState(null);
  // Search error
  const [searchError, setSearchError] = useState("");

  // Load subscription and plans
  useEffect(() => {
    // Ignore late answers
    let cancelled = false;
    // Clear the error
    setError("");
    // Load both at the same time
    Promise.all([getMySubscription(), getSubscriptionPlans()])
      // Got them
      .then(([mine, planList]) => {
        // Too late: stop
        if (cancelled) return;
        // Save the subscription
        setSubscription(mine);
        // Save the plans
        setPlans(planList.plans);
        // Save the payment mode
        setPaymentMode(planList.paymentMode);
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

  // Admins have every Premium tool without a subscription (the server allows them too).
  // Premium or admin?
  const isPremium = Boolean(subscription && subscription.isPremium) || user.role === "admin";

  // Load the Premium data
  useEffect(() => {
    // Not Premium?
    if (!isPremium) {
      // Nothing to show
      setPremium(null);
      // Stop
      return;
    }
    // Ignore late answers
    let cancelled = false;
    // Clear the error
    setPremiumError("");
    // Load 6 things at the same time
    Promise.all([
      // 12 months of stats
      getPremiumAnalytics(12),
      // This year vs last year
      getYearComparison(new Date().getFullYear()),
      // Advice
      getInsights(),
      // Goals
      getGoals(),
      // Accounts
      getAccounts(),
      // Categories
      getCategories(),
    ])
      // Got them
      .then(([analytics, comparison, insights, goals, accounts, categories]) => {
        // Save them
        if (!cancelled) setPremium({ analytics, comparison, insights, goals, accounts, categories });
      })
      // Error
      .catch((err) => {
        // Show it
        if (!cancelled) setPremiumError(err.message);
      });
    // When leaving
    return () => {
      // Ignore late answers
      cancelled = true;
    };
  // Reload when Premium, data or retry changes
  }, [isPremium, version, attempt]);

  // Min amount in millimes (or null)
  const minAmount = search.min.trim() === "" ? null : parseTndToMillimes(search.min);
  // Max amount in millimes (or null)
  const maxAmount = search.max.trim() === "" ? null : parseTndToMillimes(search.max);
  // Search query sent to the server
  const searchQuery = {
    // Text
    q: search.q,
    // Type
    type: search.type,
    // Sort order
    sort: search.sort,
    // Start date
    from: search.from,
    // End date
    to: search.to,
    // Min amount
    minAmount,
    // Max amount
    maxAmount,
    // Category
    categoryId: search.categoryId,
    // Account
    accountId: search.accountId,
    // Page
    page: searchPage,
    // Results per page
    limit: PAGE_SIZE,
  };
  // Query as text, to know when it changes
  const searchKey = JSON.stringify(searchQuery);

  // Run the search
  useEffect(() => {
    // Not Premium: do nothing
    if (!isPremium) return;
    // Ignore late answers
    let cancelled = false;
    // Clear the error
    setSearchError("");
    // Ask the server
    searchTransactions(searchQuery)
      // Got results
      .then((result) => {
        // Too late: stop
        if (cancelled) return;
        // Save them
        setSearchResult(result);
        // The server corrected the page: follow it
        if (result.page !== searchPage) setSearchPage(result.page);
      })
      // Error
      .catch((err) => {
        // Show it
        if (!cancelled) setSearchError(err.message);
      });
    // When leaving
    return () => {
      // Ignore late answers
      cancelled = true;
    };
  // Rerun when Premium, query or data changes
  }, [isPremium, searchKey, version]);

  // Reloads the user after a subscription change
  async function afterSubscriptionChange(message) {
    // Ask who is logged in
    const current = await getCurrentUser();
    // Update the user in App
    onUserChange(current);
    // Show a message
    notify("success", message);
  }

  // Paying (start, renew, change plan) goes through the card checkout on the "My plan" page.
  // Runs a subscription action
  async function runSubscription(kind) {
    // Mark it busy
    setBusy(kind);
    // Try
    try {
      // Cancel the renewal
      if (kind === "cancel") await cancelSubscription();
      // Reload the user and show a message
      await afterSubscriptionChange("Subscription cancelled. Access remains until the end date.");
    // Failed
    } catch (err) {
      // Show the error
      notify("error", err.message);
    // Always
    } finally {
      // Not busy anymore
      setBusy("");
    }
  }

  // Loads the report
  async function loadReport() {
    // Show loading
    setReportBusy(true);
    // Clear the error
    setReportError("");
    // Try
    try {
      // Ask the server and save it
      setReport(await getReport({ from: reportFrom, to: reportTo }));
    // Failed
    } catch (err) {
      // Show the error
      setReportError(err.message);
    // Always
    } finally {
      // Stop loading
      setReportBusy(false);
    }
  }

  // Downloads the report as CSV
  async function saveReport() {
    // Show loading
    setReportBusy(true);
    // Clear the error
    setReportError("");
    // Try
    try {
      // Get the file
      const file = await downloadReport({ from: reportFrom, to: reportTo });
      // Temporary link to the file
      const url = URL.createObjectURL(file.blob);
      // Create an <a>
      const link = document.createElement("a");
      // Point it to the file
      link.href = url;
      // File name
      link.download = file.filename;
      // Add it to the page
      document.body.appendChild(link);
      // Click it: the download starts
      link.click();
      // Remove it
      link.remove();
      // Free the memory
      URL.revokeObjectURL(url);
      // Success message
      notify("success", "Report downloaded.");
    // Failed
    } catch (err) {
      // Show the error
      setReportError(err.message);
    // Always
    } finally {
      // Stop loading
      setReportBusy(false);
    }
  }

  // Creates a savings goal
  async function submitGoal(event) {
    // Do not reload the page
    event.preventDefault();
    // Clear the error
    setGoalError("");
    // Target in millimes
    const targetAmount = parseTndToMillimes(goalForm.target);
    // No name: error
    if (!goalForm.name.trim()) return setGoalError("Give the goal a name.");
    // Bad target: error
    if (targetAmount === null || targetAmount <= 0) return setGoalError("Enter a target greater than 0.");
    // Mark it busy
    setGoalBusy("create");
    // Try
    try {
      // Send it
      await createGoal({ name: goalForm.name, targetAmount, targetDate: goalForm.targetDate, note: goalForm.note });
      // Empty the form
      setGoalForm(EMPTY_GOAL);
      // Success message
      notify("success", "Savings goal created.");
      // Reload data
      onChange();
    // Failed
    } catch (err) {
      // Show the error
      setGoalError(err.message);
    // Always
    } finally {
      // Not busy anymore
      setGoalBusy("");
    }
  }

  // Adds money to a goal
  async function contribute(goal) {
    // Typed amount in millimes
    const amount = parseTndToMillimes(contributions[goal._id] || "");
    // Bad amount: error
    if (amount === null || amount <= 0) return notify("error", "Enter a contribution greater than 0.");
    // Mark this goal busy
    setGoalBusy(goal._id);
    // Try
    try {
      // Send it
      await contributeToGoal(goal._id, amount);
      // Empty the input
      setContributions({ ...contributions, [goal._id]: "" });
      // Success message
      notify("success", "Progress updated.");
      // Reload data
      onChange();
    // Failed
    } catch (err) {
      // Show the error
      notify("error", err.message);
    // Always
    } finally {
      // Not busy anymore
      setGoalBusy("");
    }
  }

  // Archives or restores a goal
  async function archiveGoal(goal) {
    // Mark it busy
    setGoalBusy(goal._id);
    // Try
    try {
      // Switch archived/active
      await updateGoal(goal._id, { status: goal.status === "archived" ? "active" : "archived" });
      // Success message
      notify("success", goal.status === "archived" ? "Goal restored." : "Goal archived.");
      // Reload data
      onChange();
    // Failed
    } catch (err) {
      // Show the error
      notify("error", err.message);
    // Always
    } finally {
      // Not busy anymore
      setGoalBusy("");
    }
  }

  // Deletes a goal
  async function deleteGoal(goal) {
    // Mark it busy
    setGoalBusy(goal._id);
    // Try
    try {
      // Ask the server
      await removeGoal(goal._id);
      // Success message
      notify("success", "Goal removed.");
      // Reload data
      onChange();
    // Failed
    } catch (err) {
      // Show the error
      notify("error", err.message);
    // Always
    } finally {
      // Not busy anymore
      setGoalBusy("");
    }
  }

  // Changes one search filter
  function setSearchField(field, value) {
    // Save it
    setSearch({ ...search, [field]: value });
    // Back to page 1
    setSearchPage(1);
  }

  // Error: show it with a retry button
  if (error && !subscription) return <ErrorState message={error} onRetry={() => setAttempt(attempt + 1)} />;
  // Still loading
  if (!subscription) return <Loading label="Loading your subscription" />;

  // Current subscription
  const current = subscription.subscription;
  // Its end date as text
  const expiry = current ? formatDayYear(current.expiresAt) : "";
  // Stats (if loaded)
  const analytics = premium && premium.analytics;
  // Comparison (if loaded)
  const comparison = premium && premium.comparison;
  // Advice (if loaded)
  const insights = premium && premium.insights;
  // Goals (empty list if not loaded)
  const goals = premium ? premium.goals : [];

  // What is shown
  return (
    <>
      {/* Page header */}
      <div className="page-header">
        {/* Title block */}
        <div>
          {/* Title */}
          <h1 className="page-title">
            Premium <span className="premium-star" aria-hidden="true">✦</span>
          </h1>
          {/* Subtitle */}
          <p className="page-subtitle">
            {/* Text depends on Premium */}
            {isPremium ? "Your advanced financial workspace." : "Unlock deeper analytics, reports, goals and insights."}
          </p>
        </div>
        {/* Status badge */}
        <span className={"badge badge--premium " + (isPremium ? "badge--ok" : "badge--muted")}>{isPremium ? "Premium active" : "Free account"}</span>
      </div>

      {/* Row */}
      <div className="columns columns--gap-top">
        {/* Subscription panel */}
        <section className="panel premium-status" aria-labelledby="subscription-title">
          {/* Title */}
          <h2 className="panel__title" id="subscription-title">
            Your subscription
          </h2>
          {/* Premium with a subscription? */}
          {subscription.isPremium && current ? (
            <>
              {/* Status row */}
              <div className="premium-status__row">
                {/* Status badge */}
                <span className={"badge " + (current.status === "cancelled" ? "badge--near" : "badge--ok")}>{statusLabel(current)}</span>
                {/* Plan name */}
                <span className="tag">{current.planName}</span>
              </div>
              {/* Details list */}
              <dl className="summary__list">
                {/* Start row */}
                <div className="summary__row">
                  {/* Label */}
                  <dt>Started</dt>
                  {/* Start date */}
                  <dd className="num">{formatDayYear(current.startedAt)}</dd>
                </div>
                {/* End row */}
                <div className="summary__row">
                  {/* Label */}
                  <dt>Access until</dt>
                  {/* End date */}
                  <dd className="num">{expiry}</dd>
                </div>
                {/* Renewal row */}
                <div className="summary__row">
                  {/* Label */}
                  <dt>Renewal</dt>
                  {/* Automatic or Off */}
                  <dd>{current.autoRenew ? "Automatic" : "Off"}</dd>
                </div>
                {/* Price row */}
                <div className="summary__row summary__row--total">
                  {/* Label */}
                  <dt>Price</dt>
                  {/* Price */}
                  <dd className="num summary__total">{formatTnd(current.price)}</dd>
                </div>
              </dl>
              {/* Cancelled? */}
              {current.status === "cancelled" && (
                // Orange notice
                <p className="notice notice--near" role="status">
                  {/* Clock icon */}
                  <Icon name="clock" />
                  Cancelled: premium stays available until {expiry}.
                </p>
              )}
              {/* Buttons */}
              <div className="row premium-status__actions">
                {/* Renew button (goes to the plan page) */}
                <button type="button" className="btn btn--primary" disabled={busy !== ""} onClick={() => goTo("plan", { planId: current.planId })}>
                  Renew or change plan
                </button>
                {/* Still active: allow cancelling */}
                {current.status === "active" && (
                  // Cancel button
                  <button type="button" className="btn" disabled={busy !== ""} onClick={() => runSubscription("cancel")}>
                    {/* Button text */}
                    {busy === "cancel" ? "Cancelling…" : "Cancel renewal"}
                  </button>
                )}
              </div>
            </>
          ) : (
            // Admin without subscription?
            user.role === "admin" ? (
              // Message
              <p className="muted">Every Premium tool is included with your admin account.</p>
            ) : (
            <>
              {/* Free user text */}
              <p className="muted">
                You are on the free plan. Upgrade to unlock the premium dashboard, reports and savings goals. Your
                financial data stays exactly as it is.
              </p>
              {/* List of locked features */}
              <div className="premium-lock-list">
                {/* The features: */}
                {[
                  // Analytics
                  "Advanced analytics and comparisons",
                  // Reports
                  "Detailed reports and CSV download",
                  // Goals
                  "Multiple savings goals with progress",
                  // Search
                  "Advanced transaction search",
                  // Advice
                  "Personal spending recommendations",
                // Show each one
                ].map((feature) => (
                  // Line
                  <p key={feature} className="premium-lock">
                    {/* Lock icon and name */}
                    <Icon name="lock" /> {feature}
                  </p>
                ))}
              </div>
            </>
            )
          )}
        </section>

        {/* Plans panel */}
        <section className="panel" aria-labelledby="plans-title">
          {/* Title */}
          <h2 className="panel__title" id="plans-title">
            {/* Text depends on Premium */}
            {isPremium ? "Plans" : "Choose your plan"}
          </h2>
          {/* Subtitle */}
          <p className="panel__subtitle">Monthly and yearly plans, priced in Tunisian dinar.</p>
          {/* Grid of plans */}
          <div className="plan-grid">
            {/* One card per plan */}
            {plans.map((plan) => (
              // Card (highlighted if it has a badge)
              <article key={plan._id} className={"plan-card" + (plan.badge ? " plan-card--featured" : "")}>
                {/* Header */}
                <div className="plan-card__head">
                  {/* Plan name */}
                  <h3 className="plan-card__name">{plan.name}</h3>
                  {/* Badge if any */}
                  {plan.badge && <span className="badge badge--premium">{plan.badge}</span>}
                </div>
                {/* Price */}
                <p className="plan-card__price">{formatTnd(plan.price)}</p>
                <p className="muted small">every {plan.interval === "year" ? "year" : "month"} · {plan.days} days</p>
                {/* Benefits */}
                <ul className="plan-card__features">
                  {/* One item per benefit */}
                  {plan.features.map((feature) => (
                    // Item
                    <li key={feature}>
                      {/* Check icon and benefit */}
                      <Icon name="check" /> {feature}
                    </li>
                  ))}
                </ul>
                {/* Plan button */}
                <button
                  // Not a submit button
                  type="button"
                  // CSS class
                  className="btn btn--primary btn--block"
                  // Disabled while busy
                  disabled={busy !== ""}
                  // Click:
                  onClick={() =>
                    // Admins don't buy: their button opens the plan editor on the Admin page.
                    // Admin: edit the plan; others: go to checkout
                    user.role === "admin" ? goTo("admin", { scrollTo: "plans-admin-title" }) : goTo("plan", { planId: plan._id })
                  }
                >
                  {/* Button text: */}
                  {user.role === "admin"
                    // Admin
                    ? "Edit price and benefits"
                    // Free user
                    : !subscription.isPremium
                      // Upgrade with the price
                      ? "Upgrade · " + formatTnd(plan.amount ?? plan.price)
                      // Same plan
                      : current && current.planId === plan._id
                        // Renew
                        ? "Renew this plan · " + formatTnd(plan.amount ?? plan.price)
                        // Other plan
                        : "Switch to this plan · " + formatTnd(plan.amount ?? plan.price)}
                </button>
              </article>
            ))}
          </div>
        </section>
      </div>

      {/* Premium data error? */}
      {isPremium && premiumError && <p className="notice notice--error columns--gap-top" role="alert"><Icon name="warning" />{premiumError}</p>}
      {/* Premium data loading? */}
      {isPremium && !premium && !premiumError && <Loading label="Loading premium analytics" />}

      {/* Premium data ready */}
      {isPremium && premium && (
        <>
          {/* First row */}
          <div className="columns columns--gap-top">
            {/* Analytics panel */}
            <section className="panel grow-wide" aria-labelledby="analytics-title">
              {/* Header */}
              <div className="panel__head">
                {/* Title */}
                <h2 className="panel__title" id="analytics-title">
                  Advanced analytics
                </h2>
                {/* Period tag */}
                <span className="tag">Last 12 months</span>
              </div>
              {/* Four numbers */}
              <div className="stat-grid">
                {/* Income box */}
                <div className="stat">
                  {/* Label */}
                  <p className="stat__label">Income</p>
                  {/* Total income */}
                  <p className="stat__value num pos">{formatMillimes(analytics.totals.income)}</p>
                </div>
                {/* Expenses box */}
                <div className="stat">
                  {/* Label */}
                  <p className="stat__label">Expenses</p>
                  {/* Total expenses */}
                  <p className="stat__value num neg">{formatMillimes(analytics.totals.expenses)}</p>
                </div>
                {/* Net box */}
                <div className="stat">
                  {/* Label */}
                  <p className="stat__label">Net saved</p>
                  {/* Net (green or red) */}
                  <p className={"stat__value num " + (analytics.totals.net >= 0 ? "pos" : "neg")}>{formatMillimes(analytics.totals.net, { signed: true })}</p>
                </div>
                {/* Savings rate box */}
                <div className="stat">
                  {/* Label */}
                  <p className="stat__label">Savings rate</p>
                  {/* Rate in % (or dash) */}
                  <p className="stat__value num">{analytics.totals.savingsRate === null ? "—" : Math.round(analytics.totals.savingsRate * 100) + " %"}</p>
                </div>
              </div>
              {/* Chart and table */}
              <div className="columns columns--gap-top">
                {/* Chart block */}
                <div>
                  {/* Subtitle */}
                  <h3 className="panel__subtitle">Expenses per month</h3>
                  {/* Spacing */}
                  <div style={{ marginTop: 16 }}>
                    {/* Bars, reused for months */}
                    <CategoryBars
                      // One bar per month
                      items={analytics.months.map((month) => ({
                        // Key
                        categoryId: month.month,
                        // Month name
                        name: monthName(month.month),
                        // Expenses
                        total: month.expenses,
                      }))}
                    />
                  </div>
                </div>
                {/* Scrollable box */}
                <div className="table-wrap">
                  {/* Table */}
                  <table>
                    {/* Header */}
                    <thead>
                      {/* Header row */}
                      <tr>
                        {/* Month */}
                        <th>Month</th>
                        {/* Income */}
                        <th className="right">Income</th>
                        {/* Expenses */}
                        <th className="right">Expenses</th>
                        {/* Net */}
                        <th className="right">Net</th>
                      </tr>
                    </thead>
                    {/* Body */}
                    <tbody>
                      {/* Last 6 months, newest first */}
                      {analytics.months.slice(-6).reverse().map((month) => (
                        // Row
                        <tr key={month.month}>
                          {/* Month */}
                          <td className="nowrap">{monthLabel(month.month)}</td>
                          {/* Income */}
                          <td className="right num pos">{formatMillimes(month.income)}</td>
                          {/* Expenses */}
                          <td className="right num neg">{formatMillimes(month.expenses)}</td>
                          {/* Net */}
                          <td className={"right num " + (month.net >= 0 ? "pos" : "neg")}>{formatMillimes(month.net, { signed: true })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            {/* Comparison panel */}
            <section className="panel" aria-labelledby="comparison-title">
              {/* Title */}
              <h2 className="panel__title" id="comparison-title">
                Year comparison
              </h2>
              {/* Subtitle */}
              <p className="panel__subtitle">
                {comparison.year} compared with {comparison.previousYear}
              </p>
              {/* List */}
              <dl className="summary__list">
                {/* Row */}
                <div className="summary__row">
                  {/* Label */}
                  <dt>Income {comparison.year}</dt>
                  {/* This year's income */}
                  <dd className="num pos">{formatMillimes(comparison.totals.income)}</dd>
                </div>
                {/* Row */}
                <div className="summary__row">
                  {/* Label */}
                  <dt>Income {comparison.previousYear}</dt>
                  {/* Last year's income */}
                  <dd className="num muted">{formatMillimes(comparison.previousTotals.income)}</dd>
                </div>
                {/* Row */}
                <div className="summary__row">
                  {/* Label */}
                  <dt>Expenses {comparison.year}</dt>
                  {/* This year's expenses */}
                  <dd className="num neg">{formatMillimes(comparison.totals.expenses)}</dd>
                </div>
                {/* Row */}
                <div className="summary__row">
                  {/* Label */}
                  <dt>Expenses {comparison.previousYear}</dt>
                  {/* Last year's expenses */}
                  <dd className="num muted">{formatMillimes(comparison.previousTotals.expenses)}</dd>
                </div>
                {/* Total row */}
                <div className="summary__row summary__row--total">
                  {/* Label */}
                  <dt>Expense change</dt>
                  {/* Change */}
                  <dd className="num summary__total">
                    {/* Change in % (or dash) */}
                    {comparison.changes.expenses === null ? "—" : (comparison.changes.expenses >= 0 ? "+" : "") + Math.round(comparison.changes.expenses * 100) + " %"}
                  </dd>
                </div>
              </dl>
              {/* Subtitle */}
              <h3 className="panel__subtitle" style={{ marginTop: 18 }}>This year by month</h3>
              {/* Scrollable box */}
              <div className="table-wrap" style={{ marginTop: 10 }}>
                {/* Table */}
                <table>
                  {/* Header */}
                  <thead>
                    {/* Header row */}
                    <tr>
                      {/* Month */}
                      <th>Month</th>
                      {/* Net */}
                      <th className="right">Net</th>
                    </tr>
                  </thead>
                  {/* Body */}
                  <tbody>
                    {/* One row per month */}
                    {comparison.months.map((month) => (
                      // Row
                      <tr key={month.month}>
                        {/* Month name */}
                        <td className="nowrap">{monthName(month.month)}</td>
                        {/* Net */}
                        <td className={"right num " + (month.net >= 0 ? "pos" : "neg")}>{formatMillimes(month.net, { signed: true })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Insights panel */}
          <section className="panel columns--gap-top" aria-labelledby="insights-title">
            {/* Header */}
            <div className="panel__head">
              {/* Title */}
              <h2 className="panel__title" id="insights-title">
                Financial insights
              </h2>
              {/* Month tag */}
              <span className="tag">{monthLabel(insights.month)}</span>
            </div>
            {/* Grid of advice */}
            <div className="insight-grid">
              {/* One card per piece of advice */}
              {insights.recommendations.map((item, index) => (
                // Card colored by severity
                <article key={index} className={"insight insight--" + item.severity}>
                  {/* Title line */}
                  <p className="insight__title">
                    {/* Icon by severity */}
                    <Icon name={item.severity === "ok" ? "check" : item.severity === "warn" ? "warning" : "info"} /> {item.title}
                  </p>
                  {/* Detail */}
                  <p className="muted small">{item.detail}</p>
                </article>
              ))}
            </div>
            {/* Footer text */}
            <p className="muted small" style={{ marginTop: 14 }}>
              Projected expenses for this month: <strong className="num">{formatTnd(insights.projectedExpenses)}</strong>. Savings rate:{" "}
              <strong>{insights.savingsRate === null ? "not available" : Math.round(insights.savingsRate * 100) + " %"}</strong>.
            </p>
          </section>

          {/* Goals row */}
          <div className="columns columns--gap-top">
            {/* Goals panel */}
            <section className="panel grow-wide" aria-labelledby="goals-title">
              {/* Header */}
              <div className="panel__head">
                {/* Title */}
                <h2 className="panel__title" id="goals-title">
                  Savings goals
                </h2>
                {/* Number of active goals */}
                <span className="tag">{goals.filter((goal) => goal.status !== "archived").length} active</span>
              </div>
              {/* No goal? */}
              {goals.length === 0 ? (
                // Empty message
                <EmptyState title="No savings goal yet">Create your first goal below and track its progress.</EmptyState>
              // Otherwise a list
              ) : (
                // List
                <ul className="goal-list">
                  {/* One item per goal */}
                  {goals.map((goal) => (
                    // Item (greyed if archived)
                    <li key={goal._id} className={"goal" + (goal.status === "archived" ? " goal--archived" : "")}>
                      {/* Header */}
                      <div className="goal__head">
                        {/* Text */}
                        <div>
                          {/* Name */}
                          <p className="goal__name">{goal.name}</p>
                          {/* Saved, target and date */}
                          <p className="muted small">
                            {formatMillimes(goal.savedAmount)} of {formatMillimes(goal.targetAmount)} TND
                            {goal.targetDate ? " · by " + formatDayYear(goal.targetDate) : ""}
                          </p>
                        </div>
                        {/* Status badge */}
                        <span className={"badge " + (goal.status === "achieved" ? "badge--ok" : goal.status === "archived" ? "badge--muted" : "badge--near")}>
                          {/* Achieved, Archived or In progress */}
                          {goal.status === "achieved" ? "Achieved" : goal.status === "archived" ? "Archived" : goal.percent + " %"}
                        </span>
                      </div>
                      {/* Progress bar */}
                      <Meter percent={goal.percent} status={goal.status === "achieved" ? "ok" : goal.percent >= 80 ? "near" : "ok"} label={goal.name + ", " + goal.percent + " % saved"} />
                      {/* Note if any */}
                      {goal.note && <p className="muted small">{goal.note}</p>}
                      {/* Actions */}
                      <div className="goal__actions">
                        {/* Contribution input with unit */}
                        <span className="input-money goal__contribution">
                          {/* Amount input */}
                          <input
                            // CSS class
                            className="input num"
                            // Decimal keyboard
                            inputMode="decimal"
                            // Hint
                            placeholder="Add amount"
                            // Value for this goal
                            value={contributions[goal._id] || ""}
                            // Save what is typed
                            onChange={(e) => setContributions({ ...contributions, [goal._id]: e.target.value })}
                            // Text for screen readers
                            aria-label={"Contribution to " + goal.name}
                          />
                          {/* TND */}
                          <span className="input-money__unit">TND</span>
                        </span>
                        {/* Add progress button */}
                        <button type="button" className="btn btn--small" disabled={goalBusy === goal._id} onClick={() => contribute(goal)}>
                          Add progress
                        </button>
                        {/* Archive / restore button */}
                        <button type="button" className="btn btn--small" disabled={goalBusy === goal._id} onClick={() => archiveGoal(goal)}>
                          {/* Button text */}
                          {goal.status === "archived" ? "Restore" : "Archive"}
                        </button>
                        {/* Delete button */}
                        <button type="button" className="btn btn--small" disabled={goalBusy === goal._id} onClick={() => deleteGoal(goal)}>
                          Delete
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {/* New goal form */}
              <form className="goal-form" onSubmit={submitGoal} noValidate>
                {/* Subtitle */}
                <h3 className="panel__subtitle">New savings goal</h3>
                {/* Fields */}
                <div className="filters">
                  {/* Name label */}
                  <label className="field">
                    Name
                    {/* Name input */}
                    <input className="input" maxLength={60} value={goalForm.name} onChange={(e) => setGoalForm({ ...goalForm, name: e.target.value })} placeholder="Holiday fund" />
                  </label>
                  {/* Target label */}
                  <label className="field">
                    Target
                    {/* Input with TND unit */}
                    <span className="input-money">
                      {/* Target input */}
                      <input className="input num" inputMode="decimal" value={goalForm.target} onChange={(e) => setGoalForm({ ...goalForm, target: e.target.value })} placeholder="2,000.000" />
                      {/* TND */}
                      <span className="input-money__unit">TND</span>
                    </span>
                  </label>
                  {/* Date field */}
                  <div className="field">
                    {/* Label */}
                    <span id="goal-date-label">Target date</span>
                    {/* Date picker */}
                    <DatePicker id="goal-date" labelledBy="goal-date-label" value={goalForm.targetDate} onChange={(v) => setGoalForm({ ...goalForm, targetDate: v })} />
                  </div>
                  {/* Note label */}
                  <label className="field">
                    Note
                    {/* Note input */}
                    <input className="input" maxLength={160} value={goalForm.note} onChange={(e) => setGoalForm({ ...goalForm, note: e.target.value })} placeholder="Optional" />
                  </label>
                </div>
                {/* Error if any */}
                {goalError && <p className="form-error" role="alert"><Icon name="warning" />{goalError}</p>}
                {/* Create button */}
                <button type="submit" className="btn btn--primary" disabled={goalBusy === "create"}>
                  {/* Button text */}
                  {goalBusy === "create" ? "Creating…" : "Create goal"}
                </button>
              </form>
            </section>

            {/* Report panel */}
            <section className="panel" aria-labelledby="report-title">
              {/* Title */}
              <h2 className="panel__title" id="report-title">
                Downloadable report
              </h2>
              {/* Subtitle */}
              <p className="panel__subtitle">A detailed CSV of every movement in the chosen period.</p>
              {/* Date fields */}
              <div className="filters" style={{ marginTop: 16 }}>
                {/* Start field */}
                <div className="field">
                  {/* Label */}
                  <span id="report-from-label">From</span>
                  {/* Date picker */}
                  <DatePicker id="report-from" labelledBy="report-from-label" value={reportFrom} onChange={setReportFrom} />
                </div>
                {/* End field */}
                <div className="field">
                  {/* Label */}
                  <span id="report-to-label">To</span>
                  {/* Date picker */}
                  <DatePicker id="report-to" labelledBy="report-to-label" value={reportTo} onChange={setReportTo} />
                </div>
              </div>
              {/* Buttons */}
              <div className="row" style={{ marginTop: 14 }}>
                {/* Preview button */}
                <button type="button" className="btn" disabled={reportBusy} onClick={loadReport}>
                  {/* Button text */}
                  {reportBusy ? "Working…" : "Preview report"}
                </button>
                {/* Download button */}
                <button type="button" className="btn btn--primary" disabled={reportBusy} onClick={saveReport}>
                  Download CSV
                </button>
              </div>
              {/* Error if any */}
              {reportError && <p className="form-error" role="alert"><Icon name="warning" />{reportError}</p>}
              {/* Report loaded? */}
              {report && (
                // Preview
                <div className="report-preview">
                  {/* Summary */}
                  <dl className="summary__list">
                    {/* Number of movements */}
                    <div className="summary__row"><dt>Movements</dt><dd className="num">{report.summary.count}</dd></div>
                    {/* Income */}
                    <div className="summary__row"><dt>Income</dt><dd className="num pos">{formatMillimes(report.summary.income)}</dd></div>
                    {/* Expenses */}
                    <div className="summary__row"><dt>Expenses</dt><dd className="num neg">{formatMillimes(report.summary.expenses)}</dd></div>
                    {/* Net */}
                    <div className="summary__row summary__row--total"><dt>Net</dt><dd className={"num summary__total " + (report.summary.net >= 0 ? "pos" : "neg")}>{formatMillimes(report.summary.net, { signed: true })}</dd></div>
                  </dl>
                  {/* Subtitle */}
                  <h3 className="panel__subtitle" style={{ marginTop: 14 }}>Top categories</h3>
                  {/* Top categories list */}
                  <ul className="closed-list">
                    {/* First 5 categories */}
                    {report.byCategory.slice(0, 5).map((row) => (
                      // Row
                      <li key={row.categoryId} className="closed-list__row">
                        {/* Name */}
                        <span>{row.categoryName}</span>
                        {/* Total */}
                        <span className="num">{formatMillimes(row.total)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          </div>

          {/* Search panel */}
          <section className="panel columns--gap-top" aria-labelledby="search-title">
            {/* Header */}
            <div className="panel__head">
              {/* Title */}
              <h2 className="panel__title" id="search-title">
                Advanced transaction search
              </h2>
              {/* Clear button */}
              <button type="button" className="link-button" onClick={() => { setSearch(NO_SEARCH); setSearchPage(1); }}>
                Clear
              </button>
            </div>
            {/* Filters */}
            <div className="filters">
              {/* Text label */}
              <label className="field">
                Search text
                {/* Text input */}
                <input className="input" maxLength={80} value={search.q} onChange={(e) => setSearchField("q", e.target.value)} placeholder="Description contains…" />
              </label>
              {/* Type label */}
              <label className="field">
                Type
                {/* Type list */}
                <select className="input" value={search.type} onChange={(e) => setSearchField("type", e.target.value)}>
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
                <select className="input" value={search.categoryId} onChange={(e) => setSearchField("categoryId", e.target.value)}>
                  {/* All */}
                  <option value="">All categories</option>
                  {/* One option per category */}
                  {premium.categories.map((category) => (
                    // Option
                    <option key={category._id} value={category._id}>{category.name}</option>
                  ))}
                </select>
              </label>
              {/* Account label */}
              <label className="field">
                Account
                {/* Account list */}
                <select className="input" value={search.accountId} onChange={(e) => setSearchField("accountId", e.target.value)}>
                  {/* All */}
                  <option value="">All accounts</option>
                  {/* One option per account */}
                  {premium.accounts.map((account) => (
                    // Option
                    <option key={account._id} value={account._id}>{account.name}</option>
                  ))}
                </select>
              </label>
              {/* Start field */}
              <div className="field">
                {/* Label */}
                <span id="search-from-label">From</span>
                {/* Date picker */}
                <DatePicker id="search-from" labelledBy="search-from-label" value={search.from} onChange={(v) => setSearchField("from", v)} />
              </div>
              {/* End field */}
              <div className="field">
                {/* Label */}
                <span id="search-to-label">To</span>
                {/* Date picker */}
                <DatePicker id="search-to" labelledBy="search-to-label" value={search.to} onChange={(v) => setSearchField("to", v)} />
              </div>
              {/* Min label */}
              <label className="field">
                Minimum
                {/* Input with TND unit */}
                <span className="input-money">
                  {/* Min input */}
                  <input className="input num" inputMode="decimal" value={search.min} onChange={(e) => setSearchField("min", e.target.value)} placeholder="0.000" />
                  {/* TND */}
                  <span className="input-money__unit">TND</span>
                </span>
              </label>
              {/* Max label */}
              <label className="field">
                Maximum
                {/* Input with TND unit */}
                <span className="input-money">
                  {/* Max input */}
                  <input className="input num" inputMode="decimal" value={search.max} onChange={(e) => setSearchField("max", e.target.value)} placeholder="No limit" />
                  {/* TND */}
                  <span className="input-money__unit">TND</span>
                </span>
              </label>
              {/* Sort label */}
              <label className="field">
                Sort
                {/* Sort list */}
                <select className="input" value={search.sort} onChange={(e) => setSearchField("sort", e.target.value)}>
                  {/* Newest */}
                  <option value="date_desc">Newest first</option>
                  {/* Oldest */}
                  <option value="date_asc">Oldest first</option>
                  {/* Largest */}
                  <option value="amount_desc">Largest amount</option>
                  {/* Smallest */}
                  <option value="amount_asc">Smallest amount</option>
                </select>
              </label>
            </div>

            {/* Error if any */}
            {searchError && <p className="form-error" role="alert"><Icon name="warning" />{searchError}</p>}
            {/* No results yet? */}
            {!searchResult ? (
              // Loading message
              <Loading label="Searching movements" />
            // Nothing found?
            ) : searchResult.total === 0 ? (
              // Empty message
              <EmptyState title="No movement matches this search">Try a shorter text or remove a filter.</EmptyState>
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
                        <th>Date</th>
                        {/* Description */}
                        <th>Description</th>
                        {/* Account */}
                        <th>Account</th>
                        {/* Category */}
                        <th>Category</th>
                        {/* Amount */}
                        <th className="right">Amount</th>
                      </tr>
                    </thead>
                    {/* Body */}
                    <tbody>
                      {/* One row per result */}
                      {searchResult.items.map((t) => (
                        // Row
                        <tr key={t._id}>
                          {/* Date */}
                          <td className="num nowrap">{formatDay(t.date)}</td>
                          {/* Description */}
                          <td>{t.description}</td>
                          {/* Account */}
                          <td>{t.accountName}</td>
                          {/* Category tag */}
                          <td><span className="tag">{t.categoryName}</span></td>
                          {/* Amount cell (colored) */}
                          <td className={"right num " + (t.transferId ? "" : t.type === "credit" ? "pos" : "neg")}>
                            {/* Signed amount */}
                            {formatMillimes(t.type === "credit" ? t.amount : -t.amount, { signed: !t.transferId })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {/* Page buttons */}
                <Pagination page={searchResult.page} totalPages={searchResult.totalPages} total={searchResult.total} limit={searchResult.limit} onChange={setSearchPage} />
              </>
            )}
          </section>
        </>
      )}
    </>
  );
}
