// What each plan allows. This file is the single source of truth for the free-plan limits: the
// routes enforce them on the server, and the browser only shows them (a hidden button is not a
// security check). Whether a user is Premium comes from the subscriptions collection
// (server/subscriptions.js); requireAuth stores it on req.user.isPremium for every request.
//
//   free     the default for every new account
//   premium  an active subscription (prices and durations are the admin-editable plans)
//   admins get every Premium feature without paying.

// What each plan allows
const PERKS = {
  // Free plan
  free: {
    // Up to 3 open accounts
    maxOpenAccounts: 3,
    historyMonths: 3, // the current month and the 2 before it
    // Budgets only for the current month
    budgetsAnyMonth: false,
    // Cannot copy last month's budgets
    copyBudgets: false,
    // No CSV export
    csvExport: false,
    // Balance chart: 30 or 90 days
    chartDays: [30, 90],
  },
  // Premium plan (and admins)
  premium: {
    maxOpenAccounts: 100, // "unlimited" for a person, with a technical ceiling
    historyMonths: null, // no limit
    // Budgets for any month
    budgetsAnyMonth: true,
    // Can copy last month's budgets
    copyBudgets: true,
    // CSV export allowed
    csvExport: true,
    // Balance chart: 30, 90 or 365 days
    chartDays: [30, 90, 365],
  },
};

/** "premium" for admins and users with an active subscription, otherwise "free". */
// Returns "premium" or "free" for a user
export function planOf(user) {
  // No user: free
  if (!user) return "free";
  // Admin or active subscription: premium, otherwise free
  return user.role === "admin" || user.isPremium ? "premium" : "free";
}

// Returns the limits of the user's plan
export function perksOf(user) {
  // Look them up in PERKS
  return PERKS[planOf(user)];
}

/** First day of the oldest month a free user may see, e.g. Sep 1 when today is in November. */
// First date a free user may see in the history
export function historyStart(perks, now = new Date()) {
  // No limit (Premium): null
  if (!perks.historyMonths) return null;
  // 1st day of the month, 2 months back
  return new Date(now.getFullYear(), now.getMonth() - (perks.historyMonths - 1), 1);
}

// Turns a date into a month key like "2026-12"
export function monthKeyOf(date = new Date()) {
  // Year + "-" + month with 2 digits
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
}
