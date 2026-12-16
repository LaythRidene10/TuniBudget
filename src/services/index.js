// The only entry point the UI uses to talk to the backend (the API in server/).
// Error type
export { ServiceError } from "./errors.js";
// Set what happens when the session ends
export { setUnauthenticatedHandler } from "./api.js";
// Login, sign-up, logout, current user, password reset
export { login, register, logout, getCurrentUser, requestPasswordReset, resetPassword } from "./auth.js";
// Account functions
export { getAccounts, createAccount, renameAccount, closeAccount } from "./accounts.js";
// History, categories, add operation, CSV export
export { getCategories, getTransactions, addOperation, exportTransactionsCsv } from "./transactions.js";
// Transfer functions
export { planTransferSteps, transfer } from "./transfers.js";
// Budget functions
export { getBudgets, setBudget, removeBudget, copyPreviousBudgets } from "./budgets.js";
// Dashboard statistics
export { getMonthSummary, getSpendingByCategory, getBalanceHistory } from "./analytics.js";
// Admin functions:
export {
  getSecuritySummary,
  getAdminUsers,
  getAdminPayments,
  getAdminOffers,
  createOffer,
  setOfferActive,
  getAuditLogs,
  revokeUserSessions,
  setUserDisabled,
  getAdminSubscriptionStats,
  getAdminSubscriptions,
  suspendAdminSubscription,
  activateAdminSubscription,
  deactivateAdminSubscription,
  grantSubscription,
  getAdminPlans,
  createAdminPlan,
  updateAdminPlan,
} from "./admin.js";
// Premium plan and payment functions
export { getSubscriptionPlans, getQuote, getMySubscription, checkout, renewSubscription, cancelSubscription } from "./subscriptions.js";
// Premium tool functions:
export {
  getPremiumAnalytics,
  getYearComparison,
  getInsights,
  searchTransactions,
  getReport,
  downloadReport,
  getGoals,
  createGoal,
  updateGoal,
  contributeToGoal,
  removeGoal,
} from "./premium.js";
