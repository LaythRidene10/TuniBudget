// The ledger is append-only: there is no function to edit or delete a transaction.
// Functions that call the API
import { downloadFile, request } from "./api.js";

// Gets all categories
export function getCategories() {
  // GET /api/categories
  return request("GET", "/categories");
}

/**
 * Filters, sorts (newest first) and paginates the ledger, on the server.
 * type: "all" | "expense" | "income" | "transfer". Amounts are in millimes.
 */
// Gets one page of the history with filters
export function getTransactions({ accountId = "", type = "all", categoryId = "", from = "", to = "", minAmount = null, maxAmount = null, page = 1, limit = 10 } = {}) {
  // GET /api/transactions with the filters in the URL
  return request("GET", "/transactions", { query: { accountId, type, categoryId, from, to, minAmount, maxAmount, page, limit } });
}

/** Premium: downloads the filtered history as a CSV file (the server refuses it on the free plan). */
// Downloads the history as a CSV file (Premium)
export function exportTransactionsCsv({ accountId = "", type = "all", categoryId = "", from = "", to = "", minAmount = null, maxAmount = null } = {}) {
  // GET /api/transactions/export.csv
  return downloadFile("/transactions/export.csv", {
    // Same filters as the history
    query: { accountId, type, categoryId, from, to, minAmount, maxAmount },
    // File name with today's date
    filename: "tunibudget-history-" + new Date().toISOString().slice(0, 10) + ".csv",
  });
}

/** Adds an expense or an income to an account. The server refuses an expense higher than the balance. */
// Adds an expense or an income
export function addOperation({ accountId, kind, amount, categoryId, description }) {
  // POST /api/transactions with an Idempotency-Key
  return request("POST", "/transactions", { body: { accountId, kind, amount, categoryId, description }, idempotent: true });
}
