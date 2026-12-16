// The function that calls the API
import { request } from "./api.js";

/** Budgets of one month with what has been spent, plus the spending that has no budget. */
// Gets the budgets of a month
export function getBudgets(month) {
  // GET /api/budgets?month=
  return request("GET", "/budgets", { query: { month } });
}

/** Creates the budget of a category for a month, or changes its limit. */
// Creates or changes a budget
export function setBudget({ categoryId, month, limit }) {
  // PUT /api/budgets
  return request("PUT", "/budgets", { body: { categoryId, month, limit } });
}

/** Premium: copies last month's limits into `month` (budgets already set are kept). */
// Copies last month's budgets (Premium)
export function copyPreviousBudgets(month) {
  // POST /api/budgets/copy-previous
  return request("POST", "/budgets/copy-previous", { body: { month } });
}

// Removes a budget
export function removeBudget(budgetId) {
  // DELETE /api/budgets/:id
  return request("DELETE", "/budgets/" + encodeURIComponent(budgetId));
}
