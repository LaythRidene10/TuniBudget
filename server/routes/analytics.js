// Month summary, spending by category and balance history, computed on the server.
// Transfers between the user's own accounts are not income or spending, so they are left out.
// Express: the web framework
import express from "express";
// Access to the MongoDB tables
import { collections } from "../db.js";
// Input checks
import * as v from "../validate.js";
// Error with a code
import { ApiError } from "../errors.js";
// Plan perks
import { perksOf } from "../plans.js";

// Adds a 0 in front: 5 becomes "05"
const pad = (n) => String(n).padStart(2, "0");
// Turns a date into "YYYY-MM-DD"
const dayKey = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());

// First day of a month and first day of the next one
function monthRange(month) {
  // Split into year and month
  const [y, m] = month.split("-").map(Number);
  // Start and end of the month
  return { start: new Date(y, m - 1, 1), end: new Date(y, m, 1) };
}

// Returns the month before
function previousMonth(month) {
  // Split into year and month
  const [y, m] = month.split("-").map(Number);
  // First day of the previous month
  const d = new Date(y, m - 2, 1);
  // As "YYYY-MM"
  return d.getFullYear() + "-" + pad(d.getMonth() + 1);
}

// Returns { categoryId: name } for all categories
export async function categoryNames() {
  // Load all category names
  const list = await collections.categories.find({}, { projection: { name: 1 } }).toArray();
  // Turn the list into an object
  return Object.fromEntries(list.map((c) => [c._id, c.name]));
}

/** Income, expenses and expenses per category of one month, added up by MongoDB. */
// Income, expenses and expenses per category for one month
export async function monthTotals(userId, month) {
  // Month start and end
  const { start, end } = monthRange(month);
  // Ask MongoDB to add up the amounts
  const rows = await collections.transactions
    // Aggregation pipeline
    .aggregate([
      // Keep: my lines, not transfers, inside the month
      { $match: { userId, transferId: null, date: { $gte: start, $lt: end } } },
      // Group by type and category, and sum the amounts
      { $group: { _id: { type: "$type", categoryId: "$categoryId" }, total: { $sum: "$amount" } } },
    ])
    // As an array
    .toArray();
  // Total income
  let income = 0;
  // Total expenses
  let expenses = 0;
  // Expenses per category
  const expensesByCategory = {};
  // For each group
  for (const row of rows) {
    // Credit = income
    if (row._id.type === "credit") {
      // Add to income
      income += row.total;
    // Debit = expense
    } else {
      // Add to expenses
      expenses += row.total;
      // Add to its category
      expensesByCategory[row._id.categoryId] = (expensesByCategory[row._id.categoryId] || 0) + row.total;
    }
  }
  // Return the three results
  return { income, expenses, expensesByCategory };
}

// Builds the router for /api/analytics
export function analyticsRoutes() {
  // Creates an empty router
  const router = express.Router();

  // GET /api/analytics/summary: month summary
  router.get("/summary", async (req, res) => {
    // Check the month
    const month = v.month(req.query.month);
    // The month before
    const before = previousMonth(month);
    // Totals of both months, at the same time
    const [current, previous] = await Promise.all([monthTotals(req.user._id, month), monthTotals(req.user._id, before)]);
    // Send the summary
    res.json({
      // The month
      month,
      // Income
      income: current.income,
      // Expenses
      expenses: current.expenses,
      // What is left
      net: current.income - current.expenses,
      // Share of income spent (null if no income)
      spentShare: current.income > 0 ? current.expenses / current.income : null,
      // Previous month, to compare
      previous: { month: before, income: previous.income, expenses: previous.expenses },
    });
  });

  // GET /api/analytics/spending: spending per category
  router.get("/spending", async (req, res) => {
    // Check the month
    const month = v.month(req.query.month);
    // Month totals and category names
    const [{ expensesByCategory, expenses }, names] = await Promise.all([monthTotals(req.user._id, month), categoryNames()]);
    // Build one item per category
    const list = Object.entries(expensesByCategory)
      // Name, total and share of all spending
      .map(([categoryId, total]) => ({ categoryId, name: names[categoryId] || "Unknown", total, share: expenses ? total / expenses : 0 }))
      // Biggest first
      .sort((a, b) => b.total - a.total);
    // Send the list
    res.json(list);
  });

  // Balance at the end of each of the last `days` days: start from today's balance and undo each day.
  // GET /api/analytics/balance-history: balance curve
  router.get("/balance-history", async (req, res) => {
    // The logged-in user's id
    const userId = req.user._id;
    // Number of days (90 by default)
    const days = v.intParam(req.query.days, { fallback: 90, min: 7, max: 366 });
    // Max days allowed by the plan
    const maxDays = Math.max(...perksOf(req.user).chartDays);
    // Too many days for the plan: refuse
    if (days > maxDays) throw new ApiError("PLAN_LIMIT", "The 365-day chart is a Premium feature.", { feature: "chartDays" });
    // Optional: only one account
    const accountId = v.optionalId(req.query.accountId, { prefix: "acc", code: "ACCOUNT_NOT_FOUND", message: "This account does not exist." });

    // Load the accounts (one or all)
    const accounts = await collections.accounts.find(accountId ? { userId, _id: accountId } : { userId }).toArray();
    // Their ids
    const ids = accounts.map((a) => a._id);
    // Today's total balance
    const current = accounts.reduce((sum, a) => sum + a.balance, 0);
    // Start date of the curve
    const since = new Date();
    // Go back N days
    since.setDate(since.getDate() - days);
    // At midnight
    since.setHours(0, 0, 0, 0);
    // Load the movements since then
    const movements = await collections.transactions
      // Only type, amount and date are needed
      .find({ userId, accountId: { $in: ids }, date: { $gte: since } }, { projection: { type: 1, amount: 1, date: 1 } })
      // As an array
      .toArray();

    // Net change per day
    const netByDay = {};
    // For each movement
    for (const t of movements) {
      // Its day
      const key = dayKey(t.date);
      // Add credits, subtract debits
      netByDay[key] = (netByDay[key] || 0) + (t.type === "credit" ? t.amount : -t.amount);
    }
    // Points of the curve
    const points = [];
    // Start from today's balance
    let balance = current;
    // Start from today
    const day = new Date();
    // Go back one day at a time
    for (let i = 0; i < days; i += 1) {
      // Day key
      const key = dayKey(day);
      // Balance at the end of this day
      points.push({ date: key, balance });
      // Undo this day's movements to get the day before
      balance -= netByDay[key] || 0;
      // Previous day
      day.setDate(day.getDate() - 1);
    }
    // Oldest day first
    points.reverse();
    // Just the balances
    const balances = points.map((p) => p.balance);
    // Send the points, current balance, min and max
    res.json({ points, current, min: Math.min(...balances), max: Math.max(...balances) });
  });

  return router;
}
