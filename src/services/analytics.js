// The function that calls the API
import { request } from "./api.js";

/** Income, expenses and what is left for a month, plus the previous month for comparison. */
// Gets income, expenses and net of a month
export function getMonthSummary(month) {
  // GET /api/analytics/summary
  return request("GET", "/analytics/summary", { query: { month } });
}

/** Expenses of a month grouped by category, biggest first. */
// Gets spending per category
export function getSpendingByCategory(month) {
  // GET /api/analytics/spending
  return request("GET", "/analytics/spending", { query: { month } });
}

/** Balance at the end of each of the last `days` days, for all accounts or for one account. */
// Gets the balance curve
export function getBalanceHistory({ days = 90, accountId = "" } = {}) {
  // GET /api/analytics/balance-history
  return request("GET", "/analytics/balance-history", { query: { days, accountId } });
}
