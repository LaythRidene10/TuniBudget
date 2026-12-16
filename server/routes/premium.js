// Premium-only endpoints. Mounted behind requireAuth + requirePremium, so every call is checked
// against the subscriptions collection: hiding a button in the browser is never enough.
// Express: the web framework
import express from "express";
// Access to the MongoDB tables
import { collections } from "../db.js";
// Error with a code
import { ApiError } from "../errors.js";
// Creates ids like "goal_..."
import { newId } from "../security/tokens.js";
// Input checks
import * as v from "../validate.js";
// Month totals and category names
import { categoryNames, monthTotals } from "./analytics.js";
// Finds an account only if it belongs to the user
import { findOwnedAccount } from "./accounts.js";

// Adds a 0 in front: 5 becomes "05"
const pad = (n) => String(n).padStart(2, "0");
// Turns a date into "YYYY-MM"
const monthKey = (date) => date.getFullYear() + "-" + pad(date.getMonth() + 1);
// Turns a date into "YYYY-MM-DD"
const dayKey = (date) => date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());

// First day of a month and of the next one
function monthRange(key) {
  // Split into year and month
  const [y, m] = key.split("-").map(Number);
  // Start and end
  return { start: new Date(y, m - 1, 1), end: new Date(y, m, 1) };
}

// Moves a month key forward or back by delta months
function shiftMonth(key, delta) {
  // Split into year and month
  const [y, m] = key.split("-").map(Number);
  // New month key
  return monthKey(new Date(y, m - 1 + delta, 1));
}

// Turns "YYYY-MM-DD" into that day at 00:00
function startOfDay(day) {
  // Split
  const [y, m, d] = day.split("-").map(Number);
  // Start of the day
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

// Turns "YYYY-MM-DD" into that day at 23:59:59
function endOfDay(day) {
  // Split
  const [y, m, d] = day.split("-").map(Number);
  // End of the day
  return new Date(y, m - 1, d, 23, 59, 59, 999);
}

// Escapes special regex characters in user text
function escapeRegex(text) {
  // Put a \ before each special character
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Change between two values as a fraction
function percentChange(current, previous) {
  // No previous value: null
  if (!previous) return null;
  // (new - old) / old
  return (current - previous) / previous;
}

/** Income, expenses and net per month between two dates, excluding transfers. */
// Income and expenses per month (without transfers)
async function monthlySeries(userId, start, end) {
  // Ask MongoDB to add up the amounts
  const rows = await collections.transactions
    // Aggregation pipeline
    .aggregate([
      // My lines, not transfers, in the date range
      { $match: { userId, transferId: null, date: { $gte: start, $lt: end } } },
      // Group by month and type, and sum
      { $group: { _id: { month: { $dateToString: { format: "%Y-%m", date: "$date" } }, type: "$type" }, total: { $sum: "$amount" } } },
    ])
    // As an array
    .toArray();
  // { month: { income, expenses } }
  const map = {};
  // For each group
  for (const row of rows) {
    // Its month
    const month = row._id.month;
    // Create the month entry if missing
    if (!map[month]) map[month] = { income: 0, expenses: 0 };
    // Credit: add to income
    if (row._id.type === "credit") map[month].income += row.total;
    // Debit: add to expenses
    else map[month].expenses += row.total;
  }
  // Return the map
  return map;
}

// Makes one row per month, with 0 for empty months
function fillMonths(keys, map) {
  // For each month key
  return keys.map((month) => {
    // Values or zeros
    const values = map[month] || { income: 0, expenses: 0 };
    // The row
    return {
      // Month
      month,
      // Income
      income: values.income,
      // Expenses
      expenses: values.expenses,
      // What is left
      net: values.income - values.expenses,
      // Share of income kept (null if no income)
      savingsRate: values.income > 0 ? (values.income - values.expenses) / values.income : null,
    };
  });
}

// Adds up all months
function sumTotals(months) {
  // Total income
  const income = months.reduce((sum, m) => sum + m.income, 0);
  // Total expenses
  const expenses = months.reduce((sum, m) => sum + m.expenses, 0);
  // Totals, net and savings rate
  return { income, expenses, net: income - expenses, savingsRate: income > 0 ? (income - expenses) / income : null };
}

// Savings goal fields sent to the browser
function publicGoal(goal) {
  // Percent reached (max 100)
  const percent = goal.targetAmount > 0 ? Math.min(100, Math.floor((goal.savedAmount / goal.targetAmount) * 100)) : 0;
  // Return a clean object
  return {
    // Goal id
    _id: goal._id,
    // Name
    name: goal.name,
    // Target amount
    targetAmount: goal.targetAmount,
    // Amount saved
    savedAmount: goal.savedAmount,
    // Amount left (never below 0)
    remaining: Math.max(0, goal.targetAmount - goal.savedAmount),
    // Percent reached
    percent,
    // Target date
    targetDate: goal.targetDate || null,
    // Note
    note: goal.note || "",
    // active, achieved or archived
    status: goal.status,
    // Created on
    createdAt: goal.createdAt,
    // Updated on
    updatedAt: goal.updatedAt,
    // Last contribution date
    lastContributionAt: goal.lastContributionAt || null,
  };
}

// Collects the data of a report between two dates
async function reportData(userId, from, to) {
  // My lines between the two days
  const filter = { userId, date: { $gte: startOfDay(from), $lte: endOfDay(to) } };
  // Load at the same time:
  const [transactions, accounts, names] = await Promise.all([
    // Lines, oldest first (max 5000)
    collections.transactions.find(filter).sort({ date: 1, seq: 1 }).limit(5000).toArray(),
    // My accounts
    collections.accounts.find({ userId }).toArray(),
    // Category names
    categoryNames(),
  ]);
  // { accountId: name }
  const accountName = Object.fromEntries(accounts.map((a) => [a._id, a.name]));
  // One clean item per line
  const items = transactions.map((t) => ({
    // Id
    _id: t._id,
    // Date
    date: t.date,
    // Description
    description: t.description,
    // Account id
    accountId: t.accountId,
    // Account name
    accountName: accountName[t.accountId] || "Unknown",
    // Category id
    categoryId: t.categoryId,
    // Category name
    categoryName: names[t.categoryId] || "Unknown",
    // debit or credit
    type: t.type,
    // Amount
    amount: t.amount,
    // Transfer id
    transferId: t.transferId,
    // Balance after
    balanceAfter: t.balanceAfter,
  }));

  // Total income
  let income = 0;
  // Total expenses
  let expenses = 0;
  // Totals per category
  const byCategory = {};
  // Totals per account
  const byAccount = {};
  // Totals per month
  const byMonth = {};
  // For each line
  for (const t of items) {
    // Its month
    const key = monthKey(new Date(t.date));
    // Create the month entry if missing
    if (!byMonth[key]) byMonth[key] = { month: key, income: 0, expenses: 0 };
    // Create the account entry if missing
    if (!byAccount[t.accountId]) byAccount[t.accountId] = { accountId: t.accountId, accountName: t.accountName, income: 0, expenses: 0 };
    // Skip transfers in the totals
    if (t.transferId) continue;
    // Income line
    if (t.type === "credit") {
      // Add to total income
      income += t.amount;
      // Add to the account
      byAccount[t.accountId].income += t.amount;
      // Add to the month
      byMonth[key].income += t.amount;
    // Expense line
    } else {
      // Add to total expenses
      expenses += t.amount;
      // Add to the account
      byAccount[t.accountId].expenses += t.amount;
      // Add to the month
      byMonth[key].expenses += t.amount;
      // Create the category entry if missing
      byCategory[t.categoryId] = byCategory[t.categoryId] || { categoryId: t.categoryId, categoryName: t.categoryName, total: 0 };
      // Add to the category
      byCategory[t.categoryId].total += t.amount;
    }
  }

  // Return the report
  return {
    // Start day
    from,
    // End day
    to,
    // All lines
    items,
    // Summary
    summary: {
      // Income
      income,
      // Expenses
      expenses,
      // Net
      net: income - expenses,
      // Savings rate
      savingsRate: income > 0 ? (income - expenses) / income : null,
      // Number of lines
      count: items.length,
    },
    // Categories, biggest first
    byCategory: Object.values(byCategory).sort((a, b) => b.total - a.total),
    // Accounts with net, best first
    byAccount: Object.values(byAccount).map((a) => ({ ...a, net: a.income - a.expenses })).sort((a, b) => b.net - a.net),
    // Months in order
    byMonth: Object.values(byMonth).sort((a, b) => (a.month < b.month ? -1 : 1)),
  };
}

// Makes one CSV cell
function csvCell(value) {
  // Value as text
  const text = String(value === undefined || value === null ? "" : value);
  // Quote it if it has a comma, quote or new line
  return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

// Builds the router for /api/premium (Premium users only)
export function premiumRoutes() {
  // Creates an empty router
  const router = express.Router();

  // GET /analytics: stats month by month
  router.get("/analytics", async (req, res) => {
    // Number of months (12 by default)
    const months = v.intParam(req.query.months, { fallback: 12, min: 2, max: 24 });
    // Now
    const now = new Date();
    // First day of the oldest month
    const start = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);
    // First day of next month
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    // Month keys
    const keys = [];
    // Fill the month keys, oldest first
    for (let i = 0; i < months; i += 1) keys.push(monthKey(new Date(now.getFullYear(), now.getMonth() - (months - 1) + i, 1)));
    // Rows per month
    const series = fillMonths(keys, await monthlySeries(req.user._id, start, end));
    // Totals
    const totals = sumTotals(series);
    // Months that had income
    const withIncome = series.filter((m) => m.income > 0);
    // Send the stats
    res.json({
      // Rows per month
      months: series,
      // Totals
      totals,
      // Averages
      average: {
        // Average income (only months with income)
        income: withIncome.length ? Math.round(totals.income / withIncome.length) : 0,
        // Average expenses
        expenses: Math.round(totals.expenses / series.length),
        // Average net
        net: Math.round(totals.net / series.length),
      },
      // Month with the best net
      bestMonth: series.reduce((best, m) => (m.net > best.net ? m : best), series[0]),
      // Month with the worst net
      worstMonth: series.reduce((worst, m) => (m.net < worst.net ? m : worst), series[0]),
    });
  });

  // GET /comparison: this year vs last year
  router.get("/comparison", async (req, res) => {
    // Now
    const now = new Date();
    // Chosen year (this year by default)
    const year = v.intParam(req.query.year, { fallback: now.getFullYear(), min: 2000, max: 2100 });
    // Jan 1 of last year
    const start = new Date(year - 1, 0, 1);
    // Jan 1 of next year
    const end = new Date(year + 1, 0, 1);
    // Totals per month for the two years
    const map = await monthlySeries(req.user._id, start, end);
    // Month keys of this year
    const keys = Array.from({ length: 12 }, (_, i) => year + "-" + pad(i + 1));
    // Month keys of last year
    const previousKeys = Array.from({ length: 12 }, (_, i) => year - 1 + "-" + pad(i + 1));
    // Rows for this year
    const months = fillMonths(keys, map);
    // Rows for last year
    const previousMonths = fillMonths(previousKeys, map);
    // Totals of this year
    const totals = sumTotals(months);
    // Totals of last year
    const previousTotals = sumTotals(previousMonths);
    // Send the comparison
    res.json({
      // This year
      year,
      // Last year
      previousYear: year - 1,
      // This year's months
      months,
      // Last year's months
      previousMonths,
      // This year's totals
      totals,
      // Last year's totals
      previousTotals,
      // Change from last year
      changes: {
        // Income change
        income: percentChange(totals.income, previousTotals.income),
        // Expenses change
        expenses: percentChange(totals.expenses, previousTotals.expenses),
        // Net change
        net: percentChange(totals.net, previousTotals.net),
      },
    });
  });

  // GET /insights: advice for a month
  router.get("/insights", async (req, res) => {
    // Chosen month, or the current one
    const month = req.query.month ? v.month(req.query.month) : monthKey(new Date());
    // The month before
    const previousMonth = shiftMonth(month, -1);
    // Load at the same time:
    const [current, previous, names, budgets] = await Promise.all([
      // This month's totals
      monthTotals(req.user._id, month),
      // Last month's totals
      monthTotals(req.user._id, previousMonth),
      // Category names
      categoryNames(),
      // This month's budgets
      collections.budgets.find({ userId: req.user._id, month }).toArray(),
    ]);

    // Spending per category
    const categories = Object.entries(current.expensesByCategory)
      // One item per category
      .map(([categoryId, total]) => ({
        // Category id
        categoryId,
        // Name
        name: names[categoryId] || "Unknown",
        // Total
        total,
        // Share of all spending
        share: current.expenses ? total / current.expenses : 0,
      }))
      // Biggest first
      .sort((a, b) => b.total - a.total);
    // The biggest category
    const topCategory = categories[0] || null;
    // Share of income kept
    const savingsRate = current.income > 0 ? (current.income - current.expenses) / current.income : null;
    // Now
    const now = new Date();
    // Number of days in this month
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    // Expected spending at the end of the month
    const projectedExpenses =
      // Current month: spending per day so far x days in month
      month === monthKey(now) ? Math.round((current.expenses / Math.max(1, now.getDate())) * daysInMonth) : current.expenses;

    // One row per budget
    const budgetRows = budgets.map((budget) => {
      // Spent in its category
      const spent = current.expensesByCategory[budget.categoryId] || 0;
      // Part of the limit used
      const ratio = budget.limit ? spent / budget.limit : 0;
      // The row
      return {
        // Category id
        categoryId: budget.categoryId,
        // Category name
        categoryName: names[budget.categoryId] || "Unknown",
        // Limit
        limit: budget.limit,
        // Spent
        spent,
        // Percent used
        percent: Math.floor(ratio * 100),
        // ok, near or exceeded
        status: ratio >= 1 ? "exceeded" : ratio >= 0.8 ? "near" : "ok",
      };
    });

    // List of advice
    const recommendations = [];
    // For each exceeded budget
    for (const budget of budgetRows.filter((b) => b.status === "exceeded")) {
      // Add a warning
      recommendations.push({
        // Level
        severity: "warn",
        // Title
        title: "Budget exceeded: " + budget.categoryName,
        // Detail
        detail: budget.spent + " spent against a " + budget.limit + " millime limit this month.",
      });
    }
    // For each budget near the limit
    for (const budget of budgetRows.filter((b) => b.status === "near")) {
      // Add an info
      recommendations.push({
        // Level
        severity: "info",
        // Title
        title: "Almost at the limit: " + budget.categoryName,
        // Detail
        detail: budget.percent + " % of the budget is used. Slow down to stay under the limit.",
      });
    }
    // Spending more than 10 % higher than last month?
    if (previous.expenses > 0 && current.expenses > previous.expenses * 1.1) {
      // Add a warning
      recommendations.push({
        // Level
        severity: "warn",
        // Title
        title: "Spending is up",
        // Detail with the % increase
        detail: "Expenses are " + Math.round((current.expenses / previous.expenses - 1) * 100) + " % higher than last month.",
      });
    }
    // Kept less than 10 % of income?
    if (savingsRate !== null && savingsRate < 0.1) {
      // Add a warning
      recommendations.push({
        // Level
        severity: "warn",
        // Title
        title: "Low savings rate",
        // Detail
        detail: "You kept " + Math.round(savingsRate * 100) + " % of this month's income. Aim for at least 10 %.",
      });
    }
    // One category is more than 35 % of spending?
    if (topCategory && topCategory.share > 0.35) {
      // Add an info
      recommendations.push({
        // Level
        severity: "info",
        // Title
        title: "One category dominates",
        // Detail
        detail: topCategory.name + " is " + Math.round(topCategory.share * 100) + " % of this month's spending.",
      });
    }
    // No income this month?
    if (current.income === 0) {
      // Add an info
      recommendations.push({ severity: "info", title: "No income recorded", detail: "Add this month's income to get a real savings rate." });
    }
    // No advice at all?
    if (recommendations.length === 0) {
      // Add a positive message
      recommendations.push({
        // Level
        severity: "ok",
        // Title
        title: "Spending looks healthy",
        // Detail
        detail: "No budget alert and no unusual change compared with last month.",
      });
    }

    // Send the insights
    res.json({
      // Month
      month,
      // Previous month
      previousMonth,
      // Income
      income: current.income,
      // Expenses
      expenses: current.expenses,
      // Net
      net: current.income - current.expenses,
      // Savings rate
      savingsRate,
      // Projected spending
      projectedExpenses,
      // Biggest category
      topCategory,
      // All categories
      categories,
      // Budgets
      budgets: budgetRows,
      // At most 6 pieces of advice
      recommendations: recommendations.slice(0, 6),
    });
  });

  // Advanced search: free-text description, multi-field filters and sorting, up to 100 rows.
  // GET /search: advanced search
  router.get("/search", async (req, res) => {
    // The URL query
    const q = req.query;
    // The logged-in user's id
    const userId = req.user._id;
    // Search text (max 80 characters)
    const text = v.text(q.q, { min: 0, max: 80, message: "The search text can have at most 80 characters." });
    // Optional account
    const accountId = v.optionalId(q.accountId, { prefix: "acc", code: "ACCOUNT_NOT_FOUND", message: "This account does not exist." });
    // Optional category
    const categoryId = v.optionalId(q.categoryId, { prefix: "cat" });
    // Type filter
    const type = v.oneOf(q.type || "all", ["all", "expense", "income", "transfer"], "Choose a type of movement.");
    // Optional start date
    const from = v.optionalDay(q.from);
    // Optional end date
    const to = v.optionalDay(q.to);
    // Optional minimum amount
    const minAmount = v.optionalMillimes(q.minAmount);
    // Optional maximum amount
    const maxAmount = v.optionalMillimes(q.maxAmount);
    // Sort order
    const sort = v.oneOf(q.sort || "date_desc", ["date_desc", "date_asc", "amount_desc", "amount_asc"], "Choose a sort order.");
    // Page number
    const page = v.intParam(q.page, { fallback: 1, min: 1, max: 100000 });
    // Lines per page (max 100)
    const limit = v.intParam(q.limit, { fallback: 20, min: 1, max: 100 });

    // Only this user's lines
    const filter = { userId };
    // Description contains the text (escaped, case-insensitive)
    if (text) filter.description = { $regex: escapeRegex(text), $options: "i" };
    // An account was chosen
    if (accountId) {
      // Check that it is the user's
      await findOwnedAccount(userId, accountId);
      // Filter on it
      filter.accountId = accountId;
    }
    // Filter on the category
    if (categoryId) filter.categoryId = categoryId;
    // Expenses: debits that are not transfers
    if (type === "expense") Object.assign(filter, { type: "debit", transferId: null });
    // Income: credits that are not transfers
    if (type === "income") Object.assign(filter, { type: "credit", transferId: null });
    // Transfers only
    if (type === "transfer") filter.transferId = { $ne: null };
    // Any date limit?
    if (from || to) {
      // Date filter
      filter.date = {};
      // From this day
      if (from) filter.date.$gte = startOfDay(from);
      // Up to the end of this day
      if (to) filter.date.$lte = endOfDay(to);
    }
    // Any amount limit?
    if (minAmount !== null || maxAmount !== null) {
      // Amount filter
      filter.amount = {};
      // At least
      if (minAmount !== null) filter.amount.$gte = minAmount;
      // At most
      if (maxAmount !== null) filter.amount.$lte = maxAmount;
    }

    // Allowed sort orders
    const sorts = {
      // Newest first
      date_desc: { date: -1, seq: -1 },
      // Oldest first
      date_asc: { date: 1, seq: 1 },
      // Biggest amount first
      amount_desc: { amount: -1, date: -1 },
      // Smallest amount first
      amount_asc: { amount: 1, date: -1 },
    };
    // Count matching lines
    const total = await collections.transactions.countDocuments(filter);
    // Number of pages
    const totalPages = Math.max(1, Math.ceil(total / limit));
    // Do not go past the last page
    const safePage = Math.min(page, totalPages);
    // Load at the same time:
    const [items, names, accounts] = await Promise.all([
      // The page of lines
      collections.transactions.find(filter).sort(sorts[sort]).skip((safePage - 1) * limit).limit(limit).toArray(),
      // Category names
      categoryNames(),
      // Account names
      collections.accounts.find({ userId }, { projection: { name: 1 } }).toArray(),
    ]);
    // { accountId: name }
    const accountNames = Object.fromEntries(accounts.map((a) => [a._id, a.name]));
    // Send the results
    res.json({
      // One item per line
      items: items.map((t) => ({
        // Id
        _id: t._id,
        // Account id
        accountId: t.accountId,
        // Account name
        accountName: accountNames[t.accountId] || "Unknown",
        // debit or credit
        type: t.type,
        // Amount
        amount: t.amount,
        // Category id
        categoryId: t.categoryId,
        // Category name
        categoryName: names[t.categoryId] || "Unknown",
        // Description
        description: t.description,
        // Date
        date: t.date,
        // Transfer id
        transferId: t.transferId,
        // Balance after
        balanceAfter: t.balanceAfter,
      })),
      // Total count
      total,
      // Page
      page: safePage,
      // Lines per page
      limit,
      // Number of pages
      totalPages,
    });
  });

  // GET /reports: report between two dates
  router.get("/reports", async (req, res) => {
    // Now
    const now = new Date();
    // Default start: 1st day, 2 months ago
    const fallbackFrom = dayKey(new Date(now.getFullYear(), now.getMonth() - 2, 1));
    // Start date
    const from = v.optionalDay(req.query.from) || fallbackFrom;
    // End date (today by default)
    const to = v.optionalDay(req.query.to) || dayKey(now);
    // Start after end: refuse
    if (from > to) throw new ApiError("VALIDATION_ERROR", "The start date is after the end date.");
    // Build the report
    const report = await reportData(req.user._id, from, to);
    // Send it
    res.json(report);
  });

  // GET /reports/download: same report as a CSV file
  router.get("/reports/download", async (req, res) => {
    // Now
    const now = new Date();
    // Default start
    const fallbackFrom = dayKey(new Date(now.getFullYear(), now.getMonth() - 2, 1));
    // Start date
    const from = v.optionalDay(req.query.from) || fallbackFrom;
    // End date
    const to = v.optionalDay(req.query.to) || dayKey(now);
    // Start after end: refuse
    if (from > to) throw new ApiError("VALIDATION_ERROR", "The start date is after the end date.");
    // Build the report
    const report = await reportData(req.user._id, from, to);
    // First CSV line: column titles
    const lines = ["Date,Description,Account,Category,Type,Amount (TND),Balance after (TND)"];
    // For each ledger line
    for (const t of report.items) {
      // Amount in TND, negative for debits
      const signed = (t.type === "credit" ? 1 : -1) * (t.amount / 1000);
      // Add a CSV line
      lines.push(
        [
          // Date
          csvCell(dayKey(new Date(t.date))),
          // Description
          csvCell(t.description),
          // Account
          csvCell(t.accountName),
          // Category
          csvCell(t.categoryName),
          // Credit or Debit
          csvCell(t.type === "credit" ? "Credit" : "Debit"),
          // Amount
          csvCell(signed.toFixed(3)),
          // Balance after
          csvCell((t.balanceAfter / 1000).toFixed(3)),
        // Join with commas
        ].join(",")
      );
    }
    // Tell the browser it is a CSV file
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    // Download it with a name that has the dates
    res.setHeader("Content-Disposition", 'attachment; filename="tunibudget-report-' + from + "-to-" + to + '.csv"');
    // Send the CSV
    res.send("\uFEFF" + lines.join("\r\n"));
  });

  // GET /goals: my savings goals
  router.get("/goals", async (req, res) => {
    // Load them, active first, newest first
    const goals = await collections.savingsGoals.find({ userId: req.user._id }).sort({ status: 1, createdAt: -1 }).toArray();
    // Send them
    res.json(goals.map(publicGoal));
  });

  // POST /goals: create a savings goal
  router.post("/goals", async (req, res) => {
    // Accept only these 4 fields
    const body = v.onlyFields(req.body, ["name", "targetAmount", "targetDate", "note"]);
    // Check the name
    const name = v.text(body.name, { min: 2, max: 60, message: "The goal name needs 2 to 60 characters." });
    // Check the target amount
    const targetAmount = v.millimes(body.targetAmount, { message: "The target must be greater than 0." });
    // Optional target date
    const targetDate = v.optionalDay(body.targetDate) || null;
    // Optional note
    const note = v.text(body.note, { min: 0, max: 160, message: "The note can have at most 160 characters." });
    // Now
    const now = new Date();
    // The new goal
    const goal = {
      // New id
      _id: newId("goal"),
      // Owner
      userId: req.user._id,
      // Name
      name,
      // Target
      targetAmount,
      // Nothing saved yet
      savedAmount: 0,
      // Target date
      targetDate,
      // Note
      note,
      // Active
      status: "active",
      // Created on
      createdAt: now,
      // Updated on
      updatedAt: now,
      // No contribution yet
      lastContributionAt: null,
    };
    // Save it
    await collections.savingsGoals.insertOne(goal);
    // Send 201 with the goal
    res.status(201).json(publicGoal(goal));
  });

  // PATCH /goals/:goalId: change a goal
  router.patch("/goals/:goalId", async (req, res) => {
    // Check the goal id
    const goalId = v.id(req.params.goalId, { prefix: "goal", code: "GOAL_NOT_FOUND", message: "This goal does not exist." });
    // Accept only these 5 fields
    const body = v.onlyFields(req.body, ["name", "targetAmount", "targetDate", "note", "status"]);
    // Fields to change
    const updates = {};
    // New name
    if (body.name !== undefined) updates.name = v.text(body.name, { min: 2, max: 60, message: "The goal name needs 2 to 60 characters." });
    // New target
    if (body.targetAmount !== undefined) updates.targetAmount = v.millimes(body.targetAmount, { message: "The target must be greater than 0." });
    // New target date
    if (body.targetDate !== undefined) updates.targetDate = v.optionalDay(body.targetDate) || null;
    // New note
    if (body.note !== undefined) updates.note = v.text(body.note, { min: 0, max: 160, message: "The note can have at most 160 characters." });
    // New status (active or archived)
    if (body.status !== undefined) updates.status = v.oneOf(body.status, ["active", "archived"], "Choose active or archived.");
    // Nothing to change: refuse
    if (Object.keys(updates).length === 0) throw new ApiError("VALIDATION_ERROR", "Nothing to change.");
    // Update date
    updates.updatedAt = new Date();
    // Save the changes
    const goal = await collections.savingsGoals.findOneAndUpdate(
      // Only if the goal is the user's
      { _id: goalId, userId: req.user._id },
      // Set the new values
      { $set: updates },
      // Return the goal after
      { returnDocument: "after" }
    );
    // Not found: 404
    if (!goal) throw new ApiError("GOAL_NOT_FOUND", "This goal does not exist.");
    // Send the goal
    res.json(publicGoal(goal));
  });

  // Progress tracking only: this records money the user has already set aside, it does not move it.
  // POST /goals/:goalId/contribute: add money to a goal
  router.post("/goals/:goalId/contribute", async (req, res) => {
    // Check the goal id
    const goalId = v.id(req.params.goalId, { prefix: "goal", code: "GOAL_NOT_FOUND", message: "This goal does not exist." });
    // Accept only the amount
    const body = v.onlyFields(req.body, ["amount"]);
    // Check the amount
    const amount = v.millimes(body.amount);
    // Now
    const now = new Date();
    // Add the amount in one write
    const goal = await collections.savingsGoals.findOneAndUpdate(
      // The user's goal, not archived
      { _id: goalId, userId: req.user._id, status: { $ne: "archived" } },
      // Add to the saved amount and set the dates
      { $inc: { savedAmount: amount }, $set: { updatedAt: now, lastContributionAt: now } },
      // Return the goal after
      { returnDocument: "after" }
    );
    // Not found: 404
    if (!goal) throw new ApiError("GOAL_NOT_FOUND", "This goal does not exist.");
    // Target reached?
    if (goal.savedAmount >= goal.targetAmount && goal.status !== "achieved") {
      // Mark it achieved
      await collections.savingsGoals.updateOne({ _id: goalId, userId: req.user._id }, { $set: { status: "achieved", updatedAt: now } });
      // Same in the answer
      goal.status = "achieved";
    }
    // Send the goal
    res.json(publicGoal(goal));
  });

  // DELETE /goals/:goalId: remove a goal
  router.delete("/goals/:goalId", async (req, res) => {
    // Check the goal id
    const goalId = v.id(req.params.goalId, { prefix: "goal", code: "GOAL_NOT_FOUND", message: "This goal does not exist." });
    // Delete it only if it is the user's
    const result = await collections.savingsGoals.deleteOne({ _id: goalId, userId: req.user._id });
    // Nothing deleted: 404
    if (result.deletedCount === 0) throw new ApiError("GOAL_NOT_FOUND", "This goal does not exist.");
    // Confirm
    res.json({ removed: goalId });
  });

  // Give the router to app.js
  return router;
}
