// MOCK DATA: the only seed of the project. None of it is real.
// Money is in integer millimes (1 TND = 1000 millimes). Ids are strings named _id,
// dates are ISO 8601 strings, months are "YYYY-MM": this is the shape MongoDB will use.
// Dates are generated relative to today, so the current month always has data.
//
// Demo logins (password for both: demo1234):
//   amine@tunibudget.tn   3 active accounts, 1 closed account, 4 months of history
//   salma@tunibudget.tn   2 accounts

// Now (demo dates are relative to today)
const NOW = new Date();

/** Date (ISO) in a month "monthsAgo" months before now. The day is clamped so it is never in the future. */
// Date N months ago on a given day and hour, as ISO text
function at(monthsAgo, day, hour = 10) {
  // First day of that month
  const target = new Date(NOW.getFullYear(), NOW.getMonth() - monthsAgo, 1);
  // Last day of that month
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  // Day, kept inside the month
  target.setDate(Math.min(day, lastDay));
  // Hour
  target.setHours(hour, 0, 0, 0);
  // In the future? use one minute ago
  if (target > NOW) return new Date(NOW.getTime() - 60000).toISOString();
  // ISO text
  return target.toISOString();
}

// First day of the month N months ago
function monthsAgo(n) {
  // Build it
  return new Date(NOW.getFullYear(), NOW.getMonth() - n, 1);
}

// Date to "YYYY-MM"
function monthKey(date) {
  // Year + month with 2 digits
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
}

// Creates one ledger line (not a transfer)
function tx(_id, accountId, type, amount, categoryId, description, date) {
  // Line with its fields
  return { _id, accountId, type, amount, categoryId, description, date, transferId: null };
}

/** A transfer is two linked ledger entries (a debit and a credit) sharing one transferId. */
// Creates the two linked lines of a transfer
function transferPair(transferId, debitId, creditId, fromId, toId, amount, fromName, toName, date) {
  // Return
  return [
    // The debit line
    { _id: debitId, accountId: fromId, type: "debit", amount, categoryId: "cat_transfer", description: "Transfer to " + toName, date, transferId },
    // The credit line
    { _id: creditId, accountId: toId, type: "credit", amount, categoryId: "cat_transfer", description: "Transfer from " + fromName, date, transferId },
  ];
}

// Old fake hash, never valid (seed.js sets real hashes)
const PASSWORD_HASH_DEMO1234 = "mock$2a5b1094";

// Demo users
export const users = [
  // Amine (becomes Premium in seed.js)
  { _id: "usr_amine", fullName: "Amine Ben Salah", email: "amine@tunibudget.tn", passwordHash: PASSWORD_HASH_DEMO1234 },
  // Salma (free plan)
  { _id: "usr_salma", fullName: "Salma Trabelsi", email: "salma@tunibudget.tn", passwordHash: PASSWORD_HASH_DEMO1234 },
];

// Demo accounts
export const accounts = [
  // Amine: Checking account (checking)
  { _id: "acc_amine_checking", userId: "usr_amine", name: "Checking account", type: "checking", openingBalance: 313380, currency: "TND", status: "active", closedAt: null },
  // Amine: Savings (savings)
  { _id: "acc_amine_savings", userId: "usr_amine", name: "Savings", type: "savings", openingBalance: 4200000, currency: "TND", status: "active", closedAt: null },
  // Amine: Cash (cash)
  { _id: "acc_amine_cash", userId: "usr_amine", name: "Cash", type: "cash", openingBalance: 39800, currency: "TND", status: "active", closedAt: null },
  // Amine: Travel fund (savings)
  { _id: "acc_amine_travel", userId: "usr_amine", name: "Travel fund", type: "savings", openingBalance: 0, currency: "TND", status: "closed", closedAt: at(1, 2, 12) },
  // Salma: Main account (checking)
  { _id: "acc_salma_main", userId: "usr_salma", name: "Main account", type: "checking", openingBalance: 350000, currency: "TND", status: "active", closedAt: null },
  // Salma: Rainy day fund (savings)
  { _id: "acc_salma_rainy", userId: "usr_salma", name: "Rainy day fund", type: "savings", openingBalance: 1000000, currency: "TND", status: "active", closedAt: null },
];

// All categories
export const categories = [
  // Income: salary
  { _id: "cat_salary", name: "Salary", kind: "income" },
  // Income: freelance
  { _id: "cat_freelance", name: "Freelance", kind: "income" },
  // Income: other
  { _id: "cat_other_income", name: "Other income", kind: "income" },
  // Expense: rent
  { _id: "cat_rent", name: "Rent", kind: "expense" },
  // Expense: food
  { _id: "cat_food", name: "Food", kind: "expense" },
  // Expense: transport
  { _id: "cat_transport", name: "Transport", kind: "expense" },
  // Expense: bills
  { _id: "cat_bills", name: "Bills", kind: "expense" },
  // Expense: leisure
  { _id: "cat_leisure", name: "Leisure", kind: "expense" },
  // Expense: health
  { _id: "cat_health", name: "Health", kind: "expense" },
  // Expense: shopping
  { _id: "cat_shopping", name: "Shopping", kind: "expense" },
  // Expense: education
  { _id: "cat_education", name: "Education", kind: "expense" },
  // Expense: other
  { _id: "cat_other_expense", name: "Other expenses", kind: "expense" },
  // Neutral category for transfers
  { _id: "cat_transfer", name: "Transfer", kind: "transfer" },
];

// Listed oldest to newest. The ledger order matters: balances are computed in this order.
// Demo ledger lines (3 months back to now)
export const transactions = [
  // ----- 3 month(s) ago -----
  // Amine: income of 1950.000 TND (Salary, August)
  tx("txn_001", "acc_amine_checking", "credit", 1950000, "cat_salary", "Salary, August", at(3, 1, 8)),
  // Amine: expense of 650.000 TND (Rent, August)
  tx("txn_002", "acc_amine_checking", "debit", 650000, "cat_rent", "Rent, August", at(3, 1, 9)),
  // Amine: expense of 91.400 TND (Groceries)
  tx("txn_003", "acc_amine_checking", "debit", 91400, "cat_food", "Groceries", at(3, 2, 10)),
  // Amine: expense of 101.200 TND (Electricity and water)
  tx("txn_004", "acc_amine_checking", "debit", 101200, "cat_bills", "Electricity and water", at(3, 4, 10)),
  // Amine: expense of 29.900 TND (Mobile internet plan)
  tx("txn_005", "acc_amine_checking", "debit", 29900, "cat_bills", "Mobile internet plan", at(3, 5, 10)),
  // Amine: expense of 45.000 TND (Monthly transport pass)
  tx("txn_006", "acc_amine_checking", "debit", 45000, "cat_transport", "Monthly transport pass", at(3, 6, 10)),
  // Amine: expense of 98.300 TND (Weekly groceries)
  tx("txn_007", "acc_amine_checking", "debit", 98300, "cat_food", "Weekly groceries", at(3, 8, 10)),
  // Amine: transfer of 60.000 TND between two own accounts
  ...transferPair("trf_001", "txn_008", "txn_009", "acc_amine_checking", "acc_amine_cash", 60000, "Checking account", "Cash", at(3, 10, 12)),
  // Amine: expense of 48.000 TND (Cinema and coffee)
  tx("txn_010", "acc_amine_checking", "debit", 48000, "cat_leisure", "Cinema and coffee", at(3, 11, 18)),
  // Amine: expense of 9.500 TND (Coffee and snacks)
  tx("txn_011", "acc_amine_cash", "debit", 9500, "cat_leisure", "Coffee and snacks", at(3, 12, 15)),
  // Amine: expense of 72.500 TND (Restaurant dinner)
  tx("txn_012", "acc_amine_checking", "debit", 72500, "cat_food", "Restaurant dinner", at(3, 14, 20)),
  // Amine: expense of 119.500 TND (Back-to-school shopping)
  tx("txn_013", "acc_amine_checking", "debit", 119500, "cat_shopping", "Back-to-school shopping", at(3, 16, 15)),
  // Amine: expense of 34.000 TND (Weekend outing)
  tx("txn_014", "acc_amine_checking", "debit", 34000, "cat_leisure", "Weekend outing", at(3, 18, 16)),
  // Amine: expense of 7.200 TND (Street food)
  tx("txn_015", "acc_amine_cash", "debit", 7200, "cat_food", "Street food", at(3, 19, 13)),
  // Amine: income of 300.000 TND (Freelance gig, logo design)
  tx("txn_016", "acc_amine_checking", "credit", 300000, "cat_freelance", "Freelance gig, logo design", at(3, 20, 9)),
  // Amine: expense of 81.200 TND (Groceries)
  tx("txn_017", "acc_amine_checking", "debit", 81200, "cat_food", "Groceries", at(3, 20, 11)),
  // Amine: expense of 21.500 TND (Taxi rides)
  tx("txn_018", "acc_amine_checking", "debit", 21500, "cat_transport", "Taxi rides", at(3, 22, 17)),
  // Amine: transfer of 250.000 TND between two own accounts
  ...transferPair("trf_002", "txn_019", "txn_020", "acc_amine_checking", "acc_amine_savings", 250000, "Checking account", "Savings", at(3, 25, 10)),
  // Amine: expense of 6.000 TND (Taxi (cash))
  tx("txn_021", "acc_amine_cash", "debit", 6000, "cat_transport", "Taxi (cash)", at(3, 27, 14)),
  // Amine: expense of 26.800 TND (Pharmacy)
  tx("txn_022", "acc_amine_checking", "debit", 26800, "cat_health", "Pharmacy", at(3, 28, 11)),

  // ----- 2 month(s) ago -----
  // Amine: income of 1950.000 TND (Salary, September)
  tx("txn_023", "acc_amine_checking", "credit", 1950000, "cat_salary", "Salary, September", at(2, 1, 8)),
  // Salma: income of 1450.000 TND (Salary, September)
  tx("txn_024", "acc_salma_main", "credit", 1450000, "cat_salary", "Salary, September", at(2, 1, 8)),
  // Amine: expense of 650.000 TND (Rent, September)
  tx("txn_025", "acc_amine_checking", "debit", 650000, "cat_rent", "Rent, September", at(2, 1, 9)),
  // Salma: expense of 480.000 TND (Rent, September)
  tx("txn_026", "acc_salma_main", "debit", 480000, "cat_rent", "Rent, September", at(2, 2, 9)),
  // Amine: expense of 86.700 TND (Groceries)
  tx("txn_027", "acc_amine_checking", "debit", 86700, "cat_food", "Groceries", at(2, 2, 10)),
  // Amine: transfer of 180.000 TND between two own accounts
  ...transferPair("trf_003", "txn_028", "txn_029", "acc_amine_checking", "acc_amine_travel", 180000, "Checking account", "Travel fund", at(2, 3, 11)),
  // Amine: expense of 112.800 TND (Electricity and water)
  tx("txn_030", "acc_amine_checking", "debit", 112800, "cat_bills", "Electricity and water", at(2, 4, 10)),
  // Amine: expense of 29.900 TND (Mobile internet plan)
  tx("txn_031", "acc_amine_checking", "debit", 29900, "cat_bills", "Mobile internet plan", at(2, 5, 10)),
  // Salma: expense of 132.000 TND (Groceries)
  tx("txn_032", "acc_salma_main", "debit", 132000, "cat_food", "Groceries", at(2, 5, 10)),
  // Amine: expense of 45.000 TND (Monthly transport pass)
  tx("txn_033", "acc_amine_checking", "debit", 45000, "cat_transport", "Monthly transport pass", at(2, 6, 10)),
  // Amine: expense of 104.100 TND (Weekly groceries)
  tx("txn_034", "acc_amine_checking", "debit", 104100, "cat_food", "Weekly groceries", at(2, 8, 10)),
  // Salma: expense of 36.500 TND (Phone and internet)
  tx("txn_035", "acc_salma_main", "debit", 36500, "cat_bills", "Phone and internet", at(2, 9, 11)),
  // Amine: transfer of 60.000 TND between two own accounts
  ...transferPair("trf_004", "txn_036", "txn_037", "acc_amine_checking", "acc_amine_cash", 60000, "Checking account", "Cash", at(2, 10, 12)),
  // Amine: expense of 61.000 TND (Cinema and coffee)
  tx("txn_038", "acc_amine_checking", "debit", 61000, "cat_leisure", "Cinema and coffee", at(2, 11, 18)),
  // Amine: expense of 12.300 TND (Coffee and snacks)
  tx("txn_039", "acc_amine_cash", "debit", 12300, "cat_leisure", "Coffee and snacks", at(2, 12, 15)),
  // Salma: expense of 62.000 TND (Dinner and cinema)
  tx("txn_040", "acc_salma_main", "debit", 62000, "cat_leisure", "Dinner and cinema", at(2, 13, 18)),
  // Amine: expense of 88.400 TND (Restaurant dinner)
  tx("txn_041", "acc_amine_checking", "debit", 88400, "cat_food", "Restaurant dinner", at(2, 14, 20)),
  // Amine: income of 350.000 TND (Freelance gig, landing page)
  tx("txn_042", "acc_amine_checking", "credit", 350000, "cat_freelance", "Freelance gig, landing page", at(2, 15, 9)),
  // Amine: expense of 132.000 TND (Winter clothes)
  tx("txn_043", "acc_amine_checking", "debit", 132000, "cat_shopping", "Winter clothes", at(2, 16, 15)),
  // Salma: expense of 71.200 TND (Shoes)
  tx("txn_044", "acc_salma_main", "debit", 71200, "cat_shopping", "Shoes", at(2, 18, 12)),
  // Amine: expense of 29.500 TND (Weekend outing)
  tx("txn_045", "acc_amine_checking", "debit", 29500, "cat_leisure", "Weekend outing", at(2, 18, 16)),
  // Amine: expense of 8.800 TND (Street food)
  tx("txn_046", "acc_amine_cash", "debit", 8800, "cat_food", "Street food", at(2, 19, 13)),
  // Salma: transfer of 200.000 TND between two own accounts
  ...transferPair("trf_005", "txn_047", "txn_048", "acc_salma_main", "acc_salma_rainy", 200000, "Main account", "Rainy day fund", at(2, 20, 10)),
  // Amine: expense of 79.800 TND (Groceries)
  tx("txn_049", "acc_amine_checking", "debit", 79800, "cat_food", "Groceries", at(2, 20, 11)),
  // Amine: expense of 180.000 TND (Weekend trip, hotel)
  tx("txn_050", "acc_amine_travel", "debit", 180000, "cat_leisure", "Weekend trip, hotel", at(2, 20, 12)),
  // Amine: expense of 27.300 TND (Taxi rides)
  tx("txn_051", "acc_amine_checking", "debit", 27300, "cat_transport", "Taxi rides", at(2, 22, 17)),
  // Amine: transfer of 300.000 TND between two own accounts
  ...transferPair("trf_006", "txn_052", "txn_053", "acc_amine_checking", "acc_amine_savings", 300000, "Checking account", "Savings", at(2, 25, 10)),
  // Amine: expense of 38.400 TND (Pharmacy and dentist)
  tx("txn_054", "acc_amine_checking", "debit", 38400, "cat_health", "Pharmacy and dentist", at(2, 26, 11)),
  // Amine: expense of 9.500 TND (Taxi (cash))
  tx("txn_055", "acc_amine_cash", "debit", 9500, "cat_transport", "Taxi (cash)", at(2, 27, 14)),

  // ----- 1 month(s) ago -----
  // Amine: income of 1950.000 TND (Salary, October)
  tx("txn_056", "acc_amine_checking", "credit", 1950000, "cat_salary", "Salary, October", at(1, 1, 8)),
  // Salma: income of 1450.000 TND (Salary, October)
  tx("txn_057", "acc_salma_main", "credit", 1450000, "cat_salary", "Salary, October", at(1, 1, 8)),
  // Amine: expense of 650.000 TND (Rent, October)
  tx("txn_058", "acc_amine_checking", "debit", 650000, "cat_rent", "Rent, October", at(1, 1, 9)),
  // Salma: expense of 480.000 TND (Rent, October)
  tx("txn_059", "acc_salma_main", "debit", 480000, "cat_rent", "Rent, October", at(1, 2, 9)),
  // Amine: expense of 94.900 TND (Groceries)
  tx("txn_060", "acc_amine_checking", "debit", 94900, "cat_food", "Groceries", at(1, 2, 10)),
  // Amine: expense of 96.500 TND (Electricity and water)
  tx("txn_061", "acc_amine_checking", "debit", 96500, "cat_bills", "Electricity and water", at(1, 4, 10)),
  // Amine: expense of 29.900 TND (Mobile internet plan)
  tx("txn_062", "acc_amine_checking", "debit", 29900, "cat_bills", "Mobile internet plan", at(1, 5, 10)),
  // Salma: expense of 125.000 TND (Groceries)
  tx("txn_063", "acc_salma_main", "debit", 125000, "cat_food", "Groceries", at(1, 5, 10)),
  // Amine: expense of 45.000 TND (Monthly transport pass)
  tx("txn_064", "acc_amine_checking", "debit", 45000, "cat_transport", "Monthly transport pass", at(1, 6, 10)),
  // Amine: expense of 92.600 TND (Weekly groceries)
  tx("txn_065", "acc_amine_checking", "debit", 92600, "cat_food", "Weekly groceries", at(1, 8, 10)),
  // Salma: expense of 36.500 TND (Phone and internet)
  tx("txn_066", "acc_salma_main", "debit", 36500, "cat_bills", "Phone and internet", at(1, 9, 11)),
  // Amine: transfer of 60.000 TND between two own accounts
  ...transferPair("trf_007", "txn_067", "txn_068", "acc_amine_checking", "acc_amine_cash", 60000, "Checking account", "Cash", at(1, 10, 12)),
  // Amine: expense of 52.500 TND (Cinema and coffee)
  tx("txn_069", "acc_amine_checking", "debit", 52500, "cat_leisure", "Cinema and coffee", at(1, 11, 18)),
  // Amine: income of 420.000 TND (Freelance gig, e-commerce site)
  tx("txn_070", "acc_amine_checking", "credit", 420000, "cat_freelance", "Freelance gig, e-commerce site", at(1, 12, 9)),
  // Amine: expense of 11.000 TND (Coffee and snacks)
  tx("txn_071", "acc_amine_cash", "debit", 11000, "cat_leisure", "Coffee and snacks", at(1, 12, 15)),
  // Salma: expense of 58.000 TND (Dinner and cinema)
  tx("txn_072", "acc_salma_main", "debit", 58000, "cat_leisure", "Dinner and cinema", at(1, 13, 18)),
  // Amine: expense of 79.300 TND (Restaurant dinner)
  tx("txn_073", "acc_amine_checking", "debit", 79300, "cat_food", "Restaurant dinner", at(1, 14, 20)),
  // Amine: expense of 64.500 TND (Autumn jacket)
  tx("txn_074", "acc_amine_checking", "debit", 64500, "cat_shopping", "Autumn jacket", at(1, 16, 15)),
  // Salma: expense of 71.200 TND (Shoes)
  tx("txn_075", "acc_salma_main", "debit", 71200, "cat_shopping", "Shoes", at(1, 18, 12)),
  // Amine: expense of 41.000 TND (Weekend outing)
  tx("txn_076", "acc_amine_checking", "debit", 41000, "cat_leisure", "Weekend outing", at(1, 18, 16)),
  // Amine: expense of 9.100 TND (Street food)
  tx("txn_077", "acc_amine_cash", "debit", 9100, "cat_food", "Street food", at(1, 19, 13)),
  // Salma: transfer of 200.000 TND between two own accounts
  ...transferPair("trf_008", "txn_078", "txn_079", "acc_salma_main", "acc_salma_rainy", 200000, "Main account", "Rainy day fund", at(1, 20, 10)),
  // Amine: expense of 85.200 TND (Groceries)
  tx("txn_080", "acc_amine_checking", "debit", 85200, "cat_food", "Groceries", at(1, 20, 11)),
  // Amine: expense of 19.800 TND (Taxi rides)
  tx("txn_081", "acc_amine_checking", "debit", 19800, "cat_transport", "Taxi rides", at(1, 22, 17)),
  // Amine: transfer of 350.000 TND between two own accounts
  ...transferPair("trf_009", "txn_082", "txn_083", "acc_amine_checking", "acc_amine_savings", 350000, "Checking account", "Savings", at(1, 25, 10)),
  // Amine: expense of 5.500 TND (Taxi (cash))
  tx("txn_084", "acc_amine_cash", "debit", 5500, "cat_transport", "Taxi (cash)", at(1, 27, 14)),

  // ----- current month -----
  // Amine: income of 1950.000 TND (Salary, November)
  tx("txn_085", "acc_amine_checking", "credit", 1950000, "cat_salary", "Salary, November", at(0, 1, 8)),
  // Salma: income of 1450.000 TND (Salary, November)
  tx("txn_086", "acc_salma_main", "credit", 1450000, "cat_salary", "Salary, November", at(0, 1, 8)),
  // Amine: expense of 650.000 TND (Rent, November)
  tx("txn_087", "acc_amine_checking", "debit", 650000, "cat_rent", "Rent, November", at(0, 1, 9)),
  // Salma: expense of 480.000 TND (Rent, November)
  tx("txn_088", "acc_salma_main", "debit", 480000, "cat_rent", "Rent, November", at(0, 2, 9)),
  // Amine: expense of 84.300 TND (Groceries)
  tx("txn_089", "acc_amine_checking", "debit", 84300, "cat_food", "Groceries", at(0, 2, 10)),
  // Amine: expense of 118.450 TND (Electricity and water)
  tx("txn_090", "acc_amine_checking", "debit", 118450, "cat_bills", "Electricity and water", at(0, 3, 10)),
  // Amine: expense of 26.200 TND (Taxi rides)
  tx("txn_091", "acc_amine_checking", "debit", 26200, "cat_transport", "Taxi rides", at(0, 4, 10)),
  // Amine: expense of 24.000 TND (Streaming and gaming)
  tx("txn_092", "acc_amine_checking", "debit", 24000, "cat_leisure", "Streaming and gaming", at(0, 4, 21)),
  // Amine: expense of 45.000 TND (Monthly transport pass)
  tx("txn_093", "acc_amine_checking", "debit", 45000, "cat_transport", "Monthly transport pass", at(0, 5, 10)),
  // Salma: expense of 118.000 TND (Groceries)
  tx("txn_094", "acc_salma_main", "debit", 118000, "cat_food", "Groceries", at(0, 5, 10)),
  // Amine: expense of 97.200 TND (Weekly groceries)
  tx("txn_095", "acc_amine_checking", "debit", 97200, "cat_food", "Weekly groceries", at(0, 6, 10)),
  // Amine: expense of 87.900 TND (Clothes shopping)
  tx("txn_096", "acc_amine_checking", "debit", 87900, "cat_shopping", "Clothes shopping", at(0, 7, 15)),
  // Amine: expense of 56.000 TND (Cinema and coffee)
  tx("txn_097", "acc_amine_checking", "debit", 56000, "cat_leisure", "Cinema and coffee", at(0, 8, 18)),
  // Amine: expense of 32.000 TND (Weekend outing)
  tx("txn_098", "acc_amine_checking", "debit", 32000, "cat_leisure", "Weekend outing", at(0, 8, 20)),
  // Amine: expense of 42.600 TND (Pharmacy)
  tx("txn_099", "acc_amine_checking", "debit", 42600, "cat_health", "Pharmacy", at(0, 9, 11)),
  // Salma: expense of 36.500 TND (Phone and internet)
  tx("txn_100", "acc_salma_main", "debit", 36500, "cat_bills", "Phone and internet", at(0, 9, 11)),
  // Amine: income of 400.000 TND (Freelance gig, showcase website)
  tx("txn_101", "acc_amine_checking", "credit", 400000, "cat_freelance", "Freelance gig, showcase website", at(0, 10, 9)),
  // Amine: expense of 92.530 TND (Restaurant dinner)
  tx("txn_102", "acc_amine_checking", "debit", 92530, "cat_food", "Restaurant dinner", at(0, 10, 20)),
  // Amine: expense of 12.000 TND (Coffee with friends)
  tx("txn_103", "acc_amine_cash", "debit", 12000, "cat_leisure", "Coffee with friends", at(0, 11, 16)),
  // Amine: expense of 29.900 TND (Mobile internet plan)
  tx("txn_104", "acc_amine_checking", "debit", 29900, "cat_bills", "Mobile internet plan", at(0, 12, 10)),
  // Salma: expense of 28.000 TND (Taxi rides)
  tx("txn_105", "acc_salma_main", "debit", 28000, "cat_transport", "Taxi rides", at(0, 12, 13)),
  // Amine: expense of 25.000 TND (Taxi ride home)
  tx("txn_106", "acc_amine_checking", "debit", 25000, "cat_transport", "Taxi ride home", at(0, 12, 19)),
  // Amine: transfer of 300.000 TND between two own accounts
  ...transferPair("trf_010", "txn_107", "txn_108", "acc_amine_checking", "acc_amine_savings", 300000, "Checking account", "Savings", at(0, 13, 10)),
  // Salma: expense of 54.000 TND (Dinner and cinema)
  tx("txn_109", "acc_salma_main", "debit", 54000, "cat_leisure", "Dinner and cinema", at(0, 13, 18)),
  // Amine: expense of 38.450 TND (Neighborhood supermarket)
  tx("txn_110", "acc_amine_checking", "debit", 38450, "cat_food", "Neighborhood supermarket", at(0, 14, 10)),
  // Salma: expense of 71.200 TND (Shoes)
  tx("txn_111", "acc_salma_main", "debit", 71200, "cat_shopping", "Shoes", at(0, 18, 12)),
  // Salma: transfer of 200.000 TND between two own accounts
  ...transferPair("trf_011", "txn_112", "txn_113", "acc_salma_main", "acc_salma_rainy", 200000, "Main account", "Rainy day fund", at(0, 20, 10)),
];

// Demo budgets
export const budgets = [
  // Amine: food budget of 350.000 TND for last month
  { _id: "bud_001", userId: "usr_amine", categoryId: "cat_food", month: monthKey(monthsAgo(1)), limit: 350000 },
  // Amine: transport budget of 120.000 TND for last month
  { _id: "bud_002", userId: "usr_amine", categoryId: "cat_transport", month: monthKey(monthsAgo(1)), limit: 120000 },
  // Amine: bills budget of 200.000 TND for last month
  { _id: "bud_003", userId: "usr_amine", categoryId: "cat_bills", month: monthKey(monthsAgo(1)), limit: 200000 },
  // Amine: leisure budget of 100.000 TND for last month
  { _id: "bud_004", userId: "usr_amine", categoryId: "cat_leisure", month: monthKey(monthsAgo(1)), limit: 100000 },
  // Amine: shopping budget of 150.000 TND for last month
  { _id: "bud_005", userId: "usr_amine", categoryId: "cat_shopping", month: monthKey(monthsAgo(1)), limit: 150000 },
  // Amine: health budget of 80.000 TND for last month
  { _id: "bud_006", userId: "usr_amine", categoryId: "cat_health", month: monthKey(monthsAgo(1)), limit: 80000 },
  // Amine: food budget of 350.000 TND for this month
  { _id: "bud_007", userId: "usr_amine", categoryId: "cat_food", month: monthKey(monthsAgo(0)), limit: 350000 },
  // Amine: transport budget of 120.000 TND for this month
  { _id: "bud_008", userId: "usr_amine", categoryId: "cat_transport", month: monthKey(monthsAgo(0)), limit: 120000 },
  // Amine: bills budget of 200.000 TND for this month
  { _id: "bud_009", userId: "usr_amine", categoryId: "cat_bills", month: monthKey(monthsAgo(0)), limit: 200000 },
  // Amine: leisure budget of 100.000 TND for this month
  { _id: "bud_010", userId: "usr_amine", categoryId: "cat_leisure", month: monthKey(monthsAgo(0)), limit: 100000 },
  // Amine: shopping budget of 150.000 TND for this month
  { _id: "bud_011", userId: "usr_amine", categoryId: "cat_shopping", month: monthKey(monthsAgo(0)), limit: 150000 },
  // Amine: health budget of 80.000 TND for this month
  { _id: "bud_012", userId: "usr_amine", categoryId: "cat_health", month: monthKey(monthsAgo(0)), limit: 80000 },
  // Salma: food budget of 300.000 TND for this month
  { _id: "bud_013", userId: "usr_salma", categoryId: "cat_food", month: monthKey(monthsAgo(0)), limit: 300000 },
  // Salma: leisure budget of 90.000 TND for this month
  { _id: "bud_014", userId: "usr_salma", categoryId: "cat_leisure", month: monthKey(monthsAgo(0)), limit: 90000 },
];
