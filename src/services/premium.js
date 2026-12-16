// Functions that call the API
import { downloadRequest, request } from "./api.js";

// Gets stats month by month
export function getPremiumAnalytics(months = 12) {
  // GET /api/premium/analytics
  return request("GET", "/premium/analytics", { query: { months } });
}

// Gets this year vs last year
export function getYearComparison(year) {
  // GET /api/premium/comparison
  return request("GET", "/premium/comparison", { query: { year } });
}

// Gets advice for a month
export function getInsights(month = "") {
  // GET /api/premium/insights
  return request("GET", "/premium/insights", { query: { month } });
}

// Advanced search
export function searchTransactions(filters = {}) {
  // GET /api/premium/search with the filters
  return request("GET", "/premium/search", { query: filters });
}

// Gets a report between two dates
export function getReport({ from = "", to = "" } = {}) {
  // GET /api/premium/reports
  return request("GET", "/premium/reports", { query: { from, to } });
}

// Downloads the report as CSV
export function downloadReport({ from = "", to = "" } = {}) {
  // GET /api/premium/reports/download
  return downloadRequest("/premium/reports/download", { from, to });
}

// Gets my savings goals
export function getGoals() {
  // GET /api/premium/goals
  return request("GET", "/premium/goals");
}

// Creates a goal
export function createGoal(goal) {
  // POST /api/premium/goals
  return request("POST", "/premium/goals", { body: goal });
}

// Changes a goal
export function updateGoal(goalId, changes) {
  // PATCH /api/premium/goals/:id
  return request("PATCH", "/premium/goals/" + encodeURIComponent(goalId), { body: changes });
}

// Adds money to a goal
export function contributeToGoal(goalId, amount) {
  // POST /api/premium/goals/:id/contribute
  return request("POST", "/premium/goals/" + encodeURIComponent(goalId) + "/contribute", { body: { amount } });
}

// Removes a goal
export function removeGoal(goalId) {
  // DELETE /api/premium/goals/:id
  return request("DELETE", "/premium/goals/" + encodeURIComponent(goalId));
}
