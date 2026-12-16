// Categories and the ledger. The ledger is append-only: there is no route to edit or delete a movement.
// Express: the web framework
import express from "express";
// MongoDB tables and the transaction helper
import { collections, inTransaction } from "../db.js";
// Error with a code
import { ApiError } from "../errors.js";
// Helpers that stop the same operation from running twice
import { claim, previousResponse, remember } from "../idempotency.js";
// At most 30 money operations per minute
import { moneyLimiter } from "../security/rateLimits.js";
// Id and order-number helpers
import { newId, nextSeq } from "../security/tokens.js";
// Input checks
import * as v from "../validate.js";
// Finds an account only if it belongs to the user
import { findOwnedAccount } from "./accounts.js";
// Plan helpers (history limit, perks)
import { historyStart, perksOf } from "../plans.js";

// Allowed values for the type filter
const TYPES = ["all", "expense", "income", "transfer"];

// Chooses which ledger fields are sent to the browser
export function publicTransaction(t) {
  // Return a clean object
  return {
    // Line id
    _id: t._id,
    // Account of the line
    accountId: t.accountId,
    // debit or credit
    type: t.type,
    // Amount in millimes
    amount: t.amount,
    // Category
    categoryId: t.categoryId,
    // Description
    description: t.description,
    // Date
    date: t.date,
    // Transfer id (null if not a transfer)
    transferId: t.transferId,
    // Balance after this line
    balanceAfter: t.balanceAfter,
    // Order number
    seq: t.seq,
  };
}

// Turns "2026-12-16" into that day at 00:00
function startOfDay(day) {
  // Split into year, month, day
  const [y, m, d] = day.split("-").map(Number);
  // Start of the day
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}
// Turns "2026-12-16" into that day at 23:59:59
function endOfDay(day) {
  // Split into year, month, day
  const [y, m, d] = day.split("-").map(Number);
  // End of the day
  return new Date(y, m - 1, d, 23, 59, 59, 999);
}

// One CSV cell. Text that starts with = + - @ is prefixed with ' so Excel never runs it as a
// formula ("CSV injection"): a description like =HYPERLINK(...) stays plain text.
// Makes one safe CSV cell
export function csvCell(value, isNumber = false) {
  // Value as text (empty if missing)
  let text = String(value ?? "");
  // Text starting with = + - @: add ' so Excel does not run it as a formula
  if (!isNumber && /^[=+\-@\t\r]/.test(text)) text = "'" + text;
  // Wrap in quotes if it has a comma, quote or new line
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

// Builds the router for /api/categories
export function categoryRoutes() {
  // Creates an empty router
  const router = express.Router();
  // GET /api/categories: list all categories
  router.get("/", async (req, res) => {
    // Get id, name and kind of each category
    const categories = await collections.categories.find({}, { projection: { _id: 1, name: 1, kind: 1 } }).toArray();
    // Send the list
    res.json(categories);
  });
  // Give the router to app.js
  return router;
}

// Builds the router for /api/transactions
export function transactionRoutes() {
  // Creates an empty router
  const router = express.Router();

  // Builds the MongoDB filter field by field from validated values only: user input is never
  // passed to the database as an object. Free users only see the last 3 months (plans.js).
  // Builds the MongoDB filter from the URL filters
  async function buildFilter(req) {
    // The URL query (?accountId=...&type=...)
    const q = req.query;
    // The logged-in user's id
    const userId = req.user._id;
    // Optional account filter
    const accountId = v.optionalId(q.accountId, { prefix: "acc", code: "ACCOUNT_NOT_FOUND", message: "This account does not exist." });
    // Type filter (all by default)
    const type = v.oneOf(q.type || "all", TYPES, "Choose a type of movement.");
    // Optional category filter
    const categoryId = v.optionalId(q.categoryId, { prefix: "cat" });
    // Optional start date
    const from = v.optionalDay(q.from);
    // Optional end date
    const to = v.optionalDay(q.to);
    // Optional minimum amount
    const minAmount = v.optionalMillimes(q.minAmount);
    // Optional maximum amount
    const maxAmount = v.optionalMillimes(q.maxAmount);

    // Always only this user's lines
    const filter = { userId };
    // An account was chosen
    if (accountId) {
      // Check that it is the user's account
      await findOwnedAccount(userId, accountId);
      // Filter on it
      filter.accountId = accountId;
    }
    // Expenses: debits that are not transfers
    if (type === "expense") Object.assign(filter, { type: "debit", transferId: null });
    // Income: credits that are not transfers
    if (type === "income") Object.assign(filter, { type: "credit", transferId: null });
    // Transfers: lines that have a transfer id
    if (type === "transfer") filter.transferId = { $ne: null };
    // Filter on the category
    if (categoryId) filter.categoryId = categoryId;
    // Oldest date allowed by the plan (free: 3 months)
    const floor = historyStart(perksOf(req.user));
    // Start of the chosen start day
    let start = from ? startOfDay(from) : null;
    // Never earlier than the plan allows
    if (floor && (!start || start < floor)) start = floor;
    // Any date limit?
    if (start || to) {
      // Date filter
      filter.date = {};
      // From this date
      if (start) filter.date.$gte = start;
      // Up to the end of this day
      if (to) filter.date.$lte = endOfDay(to);
    }
    // Any amount limit?
    if (minAmount !== null || maxAmount !== null) {
      // Amount filter
      filter.amount = {};
      // At least this amount
      if (minAmount !== null) filter.amount.$gte = minAmount;
      // At most this amount
      if (maxAmount !== null) filter.amount.$lte = maxAmount;
    }
    // Return the filter and the plan's oldest date
    return { filter, historyFrom: floor };
  }

  // Filters, sorts (newest first) and paginates.
  // GET /api/transactions: history with filters and pages
  router.get("/", async (req, res) => {
    // Build the filter
    const { filter, historyFrom } = await buildFilter(req);
    // Page number (1 by default)
    const page = v.intParam(req.query.page, { fallback: 1, min: 1, max: 100000 });
    // Lines per page (10 by default, 50 max)
    const limit = v.intParam(req.query.limit, { fallback: 10, min: 1, max: 50 });
    // Count all matching lines
    const total = await collections.transactions.countDocuments(filter);
    // Number of pages (at least 1)
    const totalPages = Math.max(1, Math.ceil(total / limit));
    // Do not go past the last page
    const safePage = Math.min(page, totalPages);
    // Get the lines of this page
    const items = await collections.transactions
      // Matching lines
      .find(filter)
      // Newest first
      .sort({ date: -1, seq: -1 })
      // Skip the previous pages
      .skip((safePage - 1) * limit)
      // Take one page
      .limit(limit)
      // As an array
      .toArray();
    // Send the page and the paging info
    res.json({ items: items.map(publicTransaction), total, page: safePage, limit, totalPages, historyFrom });
  });

  // Premium: the same filters, downloaded as a CSV file for Excel.
  // GET /api/transactions/export.csv: download as CSV
  router.get("/export.csv", async (req, res) => {
    // Not allowed on the free plan
    if (!perksOf(req.user).csvExport) throw new ApiError("PLAN_LIMIT", "Exporting to CSV is a Premium feature.", { feature: "csvExport" });
    // Same filters as the history
    const { filter } = await buildFilter(req);
    // Load 3 things at the same time
    const [items, accounts, categories] = await Promise.all([
      // Matching lines (max 10,000)
      collections.transactions.find(filter).sort({ date: -1, seq: -1 }).limit(10000).toArray(),
      // The user's account names
      collections.accounts.find({ userId: req.user._id }, { projection: { name: 1 } }).toArray(),
      // Category names
      collections.categories.find({}, { projection: { name: 1 } }).toArray(),
    ]);
    // { accountId: name }
    const accountName = Object.fromEntries(accounts.map((a) => [a._id, a.name]));
    // { categoryId: name }
    const categoryName = Object.fromEntries(categories.map((c) => [c._id, c.name]));
    // First row: column titles
    const rows = [["Date", "Account", "Type", "Category", "Description", "Amount (TND)", "Balance after (TND)"]];
    // One row per ledger line
    for (const t of items) {
      // Transfer, Income or Expense
      const kind = t.transferId ? "Transfer" : t.type === "credit" ? "Income" : "Expense";
      // + for credit, - for debit
      const sign = t.type === "credit" ? 1 : -1;
      // Add the row
      rows.push([
        // Date as YYYY-MM-DD
        new Date(t.date).toISOString().slice(0, 10),
        // Account name
        accountName[t.accountId] || "",
        // Kind
        kind,
        // Category name
        categoryName[t.categoryId] || "",
        // Description
        t.description,
        // Signed amount in TND with 3 decimals
        ((sign * t.amount) / 1000).toFixed(3),
        Number.isSafeInteger(t.balanceAfter) ? (t.balanceAfter / 1000).toFixed(3) : "", // older records may not have it
      ]);
    }
    // Tell the browser it is a CSV file
    res.set("Content-Type", "text/csv; charset=utf-8");
    // Ask the browser to download it with this name
    res.set("Content-Disposition", 'attachment; filename="tunibudget-history.csv"');
    // Send the CSV (BOM so Excel reads accents; numbers not escaped)
    res.send("\uFEFF" + rows.map((r, i) => r.map((cell, col) => csvCell(cell, i > 0 && col >= 5)).join(",")).join("\r\n"));
  });

  // Adds an expense or an income. The balance check and the update are one conditional write,
  // inside a transaction with the ledger entry: an expense can never push a balance below 0.
  // POST /api/transactions: add an expense or an income
  router.post("/", moneyLimiter, async (req, res) => {
    // Was this exact request already done?
    const replay = await previousResponse(req);
    // Yes: send the saved answer
    if (replay) return res.status(201).json(replay);

    // Accept only these 5 fields
    const body = v.onlyFields(req.body, ["accountId", "kind", "amount", "categoryId", "description"]);
    // Check the account id
    const accountId = v.id(body.accountId, { prefix: "acc", code: "ACCOUNT_NOT_FOUND", message: "This account does not exist." });
    // expense or income
    const kind = v.oneOf(body.kind, ["expense", "income"], "Choose expense or income.");
    // Whole amount greater than 0
    const amount = v.millimes(body.amount);
    // Check the category id
    const categoryId = v.id(body.categoryId, { prefix: "cat", code: "CATEGORY_NOT_FOUND", message: "Choose a category that matches the operation." });
    // Description of 2 to 120 characters
    const description = v.text(body.description, { min: 2, max: 120, message: "Add a short description (2 to 120 characters)." });
    // The logged-in user's id
    const userId = req.user._id;

    // Load the category
    const category = await collections.categories.findOne({ _id: categoryId });
    // Missing, or wrong kind (e.g. salary used for an expense)?
    if (!category || category.kind !== kind) {
      // Refuse
      throw new ApiError("CATEGORY_NOT_FOUND", "Choose a category that matches the operation.");
    }

    // Run as one transaction
    const transaction = await inTransaction(async (session) => {
      // Save the Idempotency-Key
      const key = await claim(req, session);
      // Load the account (error if not the user's)
      const account = await findOwnedAccount(userId, accountId, session);
      // Closed account: refuse
      if (account.status === "closed") throw new ApiError("ACCOUNT_CLOSED", "This account is closed.");

      // +amount for income, -amount for expense
      const delta = kind === "income" ? amount : -amount;
      // For an expense, the balance must be enough
      const condition = kind === "expense" ? { balance: { $gte: amount } } : {};
      // Change the balance in one atomic write
      const updated = await collections.accounts.findOneAndUpdate(
        // Mine, active, and (for an expense) enough money
        { _id: accountId, userId, status: "active", ...condition },
        // Add or subtract
        { $inc: { balance: delta } },
        // Inside the transaction; return the account after
        { session, returnDocument: "after" }
      );
      // No match: balance too low
      if (!updated) throw new ApiError("INSUFFICIENT_FUNDS", "This expense is higher than the account balance.");

      // The new ledger line
      const doc = {
        // New id
        _id: newId("txn"),
        // Owner
        userId,
        // Account
        accountId,
        // credit for income, debit for expense
        type: kind === "income" ? "credit" : "debit",
        // Amount
        amount,
        // Category
        categoryId,
        // Description
        description,
        // Now
        date: new Date(),
        // Not a transfer
        transferId: null,
        // Balance after
        balanceAfter: updated.balance,
        // Order number
        seq: nextSeq(),
      };
      // Save the line
      await collections.transactions.insertOne(doc, { session });
      // Clean copy for the answer
      const response = publicTransaction(doc);
      // Save the answer with the key
      await remember(key, response, session);
      // Return it (commit happens here)
      return response;
    });
    // Send 201 with the new line
    res.status(201).json(transaction);
  });

  // Give the router to app.js
return router;
}
