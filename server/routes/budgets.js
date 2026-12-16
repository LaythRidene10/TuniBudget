// Monthly budgets per expense category.
// Express: the web framework
import express from "express";
// Access to the MongoDB tables
import { collections } from "../db.js";
// Error with a code
import { ApiError } from "../errors.js";
// Creates ids like "bud_..."
import { newId } from "../security/tokens.js";
// Input checks
import * as v from "../validate.js";
// Month spending per category, and category names
import { categoryNames, monthTotals } from "./analytics.js";
// Month key helper and plan perks
import { monthKeyOf, perksOf } from "../plans.js";

// Free users plan the current month only; Premium users any month (plans.js).
// Free users may only use the current month
function checkMonthAllowed(user, month) {
  // Free plan and not the current month?
  if (!perksOf(user).budgetsAnyMonth && month !== monthKeyOf()) {
    // Refuse with PLAN_LIMIT
    throw new ApiError("PLAN_LIMIT", "Budgets for other months are a Premium feature.", { feature: "budgetsAnyMonth" });
  }
}

// Returns the month before, e.g. "2026-11" for "2026-12"
function previousMonthOf(month) {
  // Split into year and month
  const [y, m] = month.split("-").map(Number);
  // First day of the previous month, as a key
  return monthKeyOf(new Date(y, m - 2, 1));
}

// near: from 80 % of the limit. exceeded: from 100 %.
// Budget status from spent and limit
function budgetStatus(spent, limit) {
  // How much of the limit is used (1 = 100 %)
  const ratio = spent / limit;
  // 100 % or more: exceeded
  if (ratio >= 1) return "exceeded";
  // 80 % or more: near the limit
  if (ratio >= 0.8) return "near";
  // Otherwise ok
  return "ok";
}

// Builds the router for /api/budgets
export function budgetRoutes() {
  // Creates an empty router
  const router = express.Router();

  // GET /api/budgets?month=: the month's budgets
  router.get("/", async (req, res) => {
    // The logged-in user's id
    const userId = req.user._id;
    // Check the month
    const month = v.month(req.query.month);
    // Check the plan allows this month
    checkMonthAllowed(req.user, month);
    // Load 3 things at the same time
    const [{ expensesByCategory }, names, budgets] = await Promise.all([
      // Spending per category this month
      monthTotals(userId, month),
      // Category names
      categoryNames(),
      // The user's budgets for this month
      collections.budgets.find({ userId, month }).toArray(),
    ]);
    // Helper: category name or "Unknown"
    const name = (id) => names[id] || "Unknown";

    // Build one item per budget
    const items = budgets
      // For each budget
      .map((b) => {
        // Money spent in its category
        const spent = expensesByCategory[b.categoryId] || 0;
        // Return the item
        return {
          // Budget id
          _id: b._id,
          // Category id
          categoryId: b.categoryId,
          // Category name
          categoryName: name(b.categoryId),
          // Limit
          limit: b.limit,
          // Spent
          spent,
          // Left
          remaining: b.limit - spent,
          // Percent used (rounded down)
          percent: Math.floor((spent / b.limit) * 100),
          // ok, near or exceeded
          status: budgetStatus(spent, b.limit),
        };
      })
      // Most used budgets first
      .sort((a, b) => b.spent / b.limit - a.spent / a.limit);

    // Categories that have a budget
    const budgeted = new Set(items.map((i) => i.categoryId));
    // Categories with spending but no budget
    const unbudgeted = Object.entries(expensesByCategory)
      // Keep those without a budget
      .filter(([categoryId]) => !budgeted.has(categoryId))
      // Item with name and spent
      .map(([categoryId, spent]) => ({ categoryId, categoryName: name(categoryId), spent }))
      // Biggest spending first
      .sort((a, b) => b.spent - a.spent);

    // Sum of all limits
    const totalLimit = items.reduce((sum, i) => sum + i.limit, 0);
    // Sum of all spending
    const totalSpent = items.reduce((sum, i) => sum + i.spent, 0);
    // Send everything
    res.json({
      // The month
      month,
      // Budgets
      items,
      // Spending without a budget
      unbudgeted,
      // Totals and overall percent
      totals: { limit: totalLimit, spent: totalSpent, percent: totalLimit ? Math.floor((totalSpent / totalLimit) * 100) : 0 },
    });
  });

  // Creates the budget of a category for a month, or changes its limit (one write, thanks to upsert).
  // PUT /api/budgets: create or change a budget
  router.put("/", async (req, res) => {
    // Accept only these 3 fields
    const body = v.onlyFields(req.body, ["categoryId", "month", "limit"]);
    // Check the month
    const month = v.month(body.month);
    // Check the plan allows this month
    checkMonthAllowed(req.user, month);
    // Check the category id
    const categoryId = v.id(body.categoryId, { prefix: "cat", code: "CATEGORY_NOT_FOUND", message: "Choose an expense category." });
    // Limit must be a whole amount greater than 0
    const limit = v.millimes(body.limit, { message: "The limit must be greater than 0." });
    // Load the category
    const category = await collections.categories.findOne({ _id: categoryId });
    // Must be an expense category
    if (!category || category.kind !== "expense") throw new ApiError("CATEGORY_NOT_FOUND", "Choose an expense category.");

    // The logged-in user's id
    const userId = req.user._id;
    // Create or update in one write (upsert)
    const budget = await collections.budgets.findOneAndUpdate(
      // This user, category and month
      { userId, categoryId, month },
      // Set the limit; add an id only when creating
      { $set: { limit }, $setOnInsert: { _id: newId("bud") } },
      // Create if missing; return the result
      { upsert: true, returnDocument: "after" }
    );
    // Send the budget
    res.json({ _id: budget._id, categoryId, month, limit });
  });

  // Premium: copies last month's limits into this month. Budgets already set this month are kept.
  // POST /api/budgets/copy-previous: copy last month's budgets
  router.post("/copy-previous", async (req, res) => {
    // Not allowed on the free plan
    if (!perksOf(req.user).copyBudgets) {
      // Refuse
      throw new ApiError("PLAN_LIMIT", "Copying last month's budgets is a Premium feature.", { feature: "copyBudgets" });
    }
    // Accept only the month
    const body = v.onlyFields(req.body, ["month"]);
    // Check the month
    const month = v.month(body.month);
    // The logged-in user's id
    const userId = req.user._id;
    // Load last month's budgets
    const previous = await collections.budgets.find({ userId, month: previousMonthOf(month) }).toArray();
    // How many were copied
    let copied = 0;
    // For each old budget
    for (const b of previous) {
      // Create it this month only if missing
      const result = await collections.budgets.updateOne(
        // Same category, this month
        { userId, categoryId: b.categoryId, month },
        // Set id and limit only when creating
        { $setOnInsert: { _id: newId("bud"), limit: b.limit } },
        // Create if missing
        { upsert: true }
      );
      // Count it if it was created
      if (result.upsertedCount) copied += 1;
    }
    // Send how many were copied and found
    res.json({ month, copied, found: previous.length });
  });

  // DELETE /api/budgets/:budgetId: remove a budget
  router.delete("/:budgetId", async (req, res) => {
    // Check the budget id
    const budgetId = v.id(req.params.budgetId, { prefix: "bud", code: "BUDGET_NOT_FOUND", message: "This budget does not exist." });
    // Delete it only if it belongs to the user
    const result = await collections.budgets.deleteOne({ _id: budgetId, userId: req.user._id });
    // Nothing deleted: 404
    if (result.deletedCount === 0) throw new ApiError("BUDGET_NOT_FOUND", "This budget does not exist.");
    // Confirm
    res.json({ removed: budgetId });
  });

  // Give the router to app.js
  return router;
}
