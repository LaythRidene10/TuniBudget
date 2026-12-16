// Creates (or refreshes) the three ready-to-use demo accounts:
//   admin@demo.com    AdminDemo123!    admin role
//   premium@demo.com  PremiumDemo123!  active yearly Premium subscription
//   user@demo.com     UserDemo123!     free account
//
//   npm run seed:demo
//
// Only the data of these three demo users is replaced. Real users, their accounts and their
// transactions are never touched. Refused in production, because the passwords are public.
// Reads .env
import { loadConfig } from "../config.js";
// MongoDB connection
import { client, collections, connect } from "../db.js";
// Password hashing
import { hashPassword } from "../security/password.js";
// Subscription helpers
import { addDays, ensureDefaultPlans } from "../subscriptions.js";
// Categories from src/data.js
import { categories as seedCategories } from "../../src/data.js";

// The three demo users
const DEMO_USERS = [
  // Admin
  { _id: "usr_demo_admin", fullName: "Demo Admin", email: "admin@demo.com", password: "AdminDemo123!", role: "admin" },
  // Premium
  { _id: "usr_demo_premium", fullName: "Leila Ben Amor", email: "premium@demo.com", password: "PremiumDemo123!", role: "user" },
  // Free
  { _id: "usr_demo_user", fullName: "Youssef Trabelsi", email: "user@demo.com", password: "UserDemo123!", role: "user" },
];

// Demo accounts of each user
const DEMO_ACCOUNTS = {
  // Admin: one checking account
  usr_demo_admin: [{ _id: "acc_demo_admin_checking", name: "Checking account", type: "checking", openingBalance: 0 }],
  // Premium user:
  usr_demo_premium: [
    // Checking
    { _id: "acc_demo_premium_checking", name: "Checking account", type: "checking", openingBalance: 3200000 },
    // Savings
    { _id: "acc_demo_premium_savings", name: "Savings", type: "savings", openingBalance: 12000000 },
    // Cash
    { _id: "acc_demo_premium_cash", name: "Cash", type: "cash", openingBalance: 250000 },
  ],
  // Free user:
  usr_demo_user: [
    // Checking
    { _id: "acc_demo_user_checking", name: "Checking account", type: "checking", openingBalance: 1200000 },
    // Savings
    { _id: "acc_demo_user_savings", name: "Savings", type: "savings", openingBalance: 3500000 },
  ],
};

// Now
const NOW = new Date();

// Date N months ago on a given day and hour (never in the future)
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
  return target > NOW ? new Date(NOW.getTime() - 60000) : target;
}

// Date to "YYYY-MM"
function monthKey(date) {
  // Year + month with 2 digits
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
}

// Date N months from now as "YYYY-MM-DD"
function futureDate(months, day = 1) {
  // Build and format it
  return new Date(NOW.getFullYear(), NOW.getMonth() + months, day).toISOString().slice(0, 10);
}

// Counter for readable ids
let counter = 0;
// Creates ids like "txn_demo_0001"
function nextId(prefix) {
  // Next number
  counter += 1;
  // Prefix + number with 4 digits
  return prefix + "_demo_" + String(counter).padStart(4, "0");
}

// Creates one ledger line
function tx(accountId, type, amount, categoryId, description, date, transferId = null) {
  // Line with its fields
  return { _id: nextId("txn"), accountId, type, amount, categoryId, description, date, transferId };
}

// Creates the two lines of a transfer
function transferPair(fromId, toId, amount, fromName, toName, date) {
  // One shared transfer id
  const transferId = nextId("trf");
  // Return
  return [
    // The debit line
    tx(fromId, "debit", amount, "cat_transfer", "Transfer to " + toName, date, transferId),
    // The credit line
    tx(toId, "credit", amount, "cat_transfer", "Transfer from " + fromName, date, transferId),
  ];
}

/** Several months of realistic movements for one profile. */
// Builds several months of realistic history
function buildHistory({ checking, savings, cash, months, salary, rent, withFreelance }) {
  // The lines
  const rows = [];
  // From the oldest month to now
  for (let m = months; m >= 0; m -= 1) {
    // Salary on the 1st
    rows.push(tx(checking, "credit", salary, "cat_salary", "Salary", at(m, 1, 8)));
    // Rent on the 2nd
    rows.push(tx(checking, "debit", rent, "cat_rent", "Rent", at(m, 2, 9)));
    // Bills (amount varies a bit)
    rows.push(tx(checking, "debit", 185000 + ((m * 7000) % 40000), "cat_bills", "Electricity and water", at(m, 4, 10)));
    // Phone plan
    rows.push(tx(checking, "debit", 29900, "cat_bills", "Mobile internet plan", at(m, 5, 10)));
    // Transport pass
    rows.push(tx(checking, "debit", 45000, "cat_transport", "Monthly transport pass", at(m, 6, 10)));
    // Groceries
    rows.push(tx(checking, "debit", 92000 + ((m * 9000) % 50000), "cat_food", "Groceries", at(m, 7, 10)));
    // Leisure
    rows.push(tx(checking, "debit", 54000 + ((m * 5000) % 30000), "cat_leisure", "Cinema and coffee", at(m, 10, 18)));
    // More groceries
    rows.push(tx(checking, "debit", 84000 + ((m * 8000) % 40000), "cat_food", "Weekly groceries", at(m, 14, 10)));
    // Shopping
    rows.push(tx(checking, "debit", 138000 + ((m * 6000) % 60000), "cat_shopping", "Clothes and shoes", at(m, 16, 15)));
    // Pharmacy
    rows.push(tx(checking, "debit", 41000 + ((m * 3000) % 20000), "cat_health", "Pharmacy", at(m, 18, 11)));
    // Weekend outing
    rows.push(tx(checking, "debit", 38000 + ((m * 4000) % 25000), "cat_leisure", "Weekend outing", at(m, 20, 16)));
    // Restaurant
    rows.push(tx(checking, "debit", 88000 + ((m * 5000) % 35000), "cat_food", "Restaurant dinner", at(m, 24, 20)));
    // Monthly transfer to savings
    rows.push(...transferPair(checking, savings, 400000, "Checking account", "Savings", at(m, 25, 10)));
    // Has a cash account?
    if (cash) {
      // Transfer some cash
      rows.push(...transferPair(checking, cash, 100000, "Checking account", "Cash", at(m, 11, 12)));
      // Street food in cash
      rows.push(tx(cash, "debit", 18000 + ((m * 2000) % 12000), "cat_food", "Street food", at(m, 13, 13)));
      // Taxi in cash
      rows.push(tx(cash, "debit", 9000 + ((m * 1000) % 6000), "cat_transport", "Taxi (cash)", at(m, 22, 14)));
    }
    // Freelance income every 2 months
    if (withFreelance && m % 2 === 0) {
      // Freelance line
      rows.push(tx(checking, "credit", 350000, "cat_freelance", "Freelance project", at(m, 12, 9)));
    }
  }
  // Return the lines
  return rows;
}

// History of the Premium demo user
const PREMIUM_TRANSACTIONS = buildHistory({
  // Checking
  checking: "acc_demo_premium_checking",
  // Savings
  savings: "acc_demo_premium_savings",
  // Cash
  cash: "acc_demo_premium_cash",
  // 8 months
  months: 8,
  // Salary
  salary: 2400000,
  // Rent
  rent: 750000,
  // With freelance
  withFreelance: true,
});

// History of the free demo user
const NORMAL_TRANSACTIONS = buildHistory({
  // Checking
  checking: "acc_demo_user_checking",
  // Savings
  savings: "acc_demo_user_savings",
  // No cash account
  cash: null,
  // 4 months
  months: 4,
  // Salary
  salary: 1600000,
  // Rent
  rent: 550000,
  // No freelance
  withFreelance: false,
});

// Sorts lines by date and adds user and order number
function ledger(userId, transactions) {
  // Sorted lines:
  const ordered = transactions
    // Keep the original order as tie-breaker
    .map((t, index) => ({ ...t, seq: index + 1 }))
    // Sort by date
    .sort((a, b) => a.date - b.date || a.seq - b.seq)
    // Add user id and order number
    .map((t, index) => ({ ...t, userId, seq: index + 1 }));
  // Return them
  return ordered;
}

// Computes the final balance of each account
function balancesFor(accounts, transactions) {
  // Start from the opening balances
  const balances = Object.fromEntries(accounts.map((account) => [account._id, account.openingBalance]));
  // Add credits, subtract debits
  for (const t of transactions) balances[t.accountId] += t.type === "credit" ? t.amount : -t.amount;
  // Return the balances
  return balances;
}

// Demo budgets for this month
const DEMO_BUDGETS = {
  // Premium user:
  usr_demo_premium: [
    // Food
    ["cat_food", 500000],
    // Transport
    ["cat_transport", 150000],
    // Bills
    ["cat_bills", 260000],
    // Leisure
    ["cat_leisure", 160000],
    // Shopping
    ["cat_shopping", 220000],
    // Health
    ["cat_health", 100000],
  ],
  // Free user:
  usr_demo_user: [
    // Food
    ["cat_food", 320000],
    // Transport
    ["cat_transport", 110000],
    // Bills
    ["cat_bills", 200000],
    // Leisure
    ["cat_leisure", 90000],
  ],
};

// Demo savings goals (Premium user)
const DEMO_GOALS = [
  // Goal 1
  {
    // Id
    _id: "goal_demo_emergency",
    // Owner
    userId: "usr_demo_premium",
    // Name
    name: "Emergency fund",
    // Target
    targetAmount: 6000000,
    // Saved
    savedAmount: 3200000,
    // Target date
    targetDate: futureDate(10),
    // Note
    note: "Six months of essential expenses.",
    // Status
    status: "active",
  },
  // Goal 2
  {
    // Id
    _id: "goal_demo_trip",
    // Owner
    userId: "usr_demo_premium",
    // Name
    name: "Trip to Istanbul",
    // Target
    targetAmount: 2500000,
    // Saved
    savedAmount: 900000,
    // Target date
    targetDate: futureDate(6),
    // Note
    note: "Flights and hotel for two.",
    // Status
    status: "active",
  },
  // Goal 3
  {
    // Id
    _id: "goal_demo_laptop",
    // Owner
    userId: "usr_demo_premium",
    // Name
    name: "New laptop",
    // Target
    targetAmount: 1800000,
    // Saved
    savedAmount: 1800000,
    // Target date (past)
    targetDate: futureDate(-1),
    // Note
    note: "Already fully saved.",
    // Achieved
    status: "achieved",
  },
];

// Read .env
const config = loadConfig();
// Production?
if (config.isProduction) {
  // Refuse
  console.error("[seed:demo] Refused: never load demo users with known passwords into a production database.");
  // Stop
  process.exit(1);
}

// Connect to MongoDB
await connect(config);
// Try
try {
  // Make sure the plans exist
  await ensureDefaultPlans();

  // Categories are shared by every user: add the missing ones, never delete existing ones.
  // For each category
  for (const category of seedCategories) {
    // Create it if missing
    await collections.categories.updateOne(
      // Same id
      { _id: category._id },
      // Name and kind, only when created
      { $setOnInsert: { name: category.name, kind: category.kind } },
      // Create if missing
      { upsert: true }
    );
  }

  // Now
  const now = new Date();
  // Real ids of the demo users
  const resolvedUsers = {};
  // For each demo user
  for (const demo of DEMO_USERS) {
    // Hash the password
    const passwordHash = await hashPassword(demo.password);
    // Does this email already exist?
    const existing = await collections.users.findOne({ email: demo.email });
    // Yes
    if (existing) {
      // Update it
      await collections.users.updateOne(
        // That user
        { _id: existing._id },
        // Reset name, password, role and enable it
        { $set: { fullName: demo.fullName, passwordHash, role: demo.role, disabled: false } }
      );
      // Keep its real id
      resolvedUsers[demo._id] = { ...demo, _id: existing._id };
    // No
    } else {
      // Create it
      await collections.users.insertOne({
        // Id
        _id: demo._id,
        // Name
        fullName: demo.fullName,
        // Email
        email: demo.email,
        // Hashed password
        passwordHash,
        // Role
        role: demo.role,
        // Created on
        createdAt: now,
        // Password set on
        passwordChangedAt: now,
        // Never logged in
        lastLoginAt: null,
      });
      // Keep it
      resolvedUsers[demo._id] = demo;
    }
  }

  // For each demo user
  for (const demo of DEMO_USERS) {
    // Its real id
    const userId = resolvedUsers[demo._id]._id;
    // Replace only this demo user's data. Real users and other demo users are untouched.
    // Delete its old demo data, all at the same time
    await Promise.all([
      // Accounts
      collections.accounts.deleteMany({ userId }),
      // Ledger
      collections.transactions.deleteMany({ userId }),
      // Budgets
      collections.budgets.deleteMany({ userId }),
      // Goals
      collections.savingsGoals.deleteMany({ userId }),
      // Subscriptions
      collections.subscriptions.deleteMany({ userId }),
      // Payments
      collections.payments.deleteMany({ userId }),
      // Subscription history
      collections.subscriptionEvents.deleteMany({ userId }),
    ]);

    // Build its accounts
    const accounts = (DEMO_ACCOUNTS[demo._id] || []).map((account) => ({
      // Account fields
      ...account,
      // Owner
      userId,
      // Opening balance
      openingBalance: account.openingBalance,
      // Currency
      currency: "TND",
      // Open
      status: "active",
      // Not closed
      closedAt: null,
      // Created on
      createdAt: now,
    }));
    // Pick its history
    const source = demo._id === "usr_demo_premium" ? PREMIUM_TRANSACTIONS : demo._id === "usr_demo_user" ? NORMAL_TRANSACTIONS : [];
    // Sort it
    const transactions = ledger(userId, source);
    // Compute the balances
    const balances = balancesFor(accounts, transactions);

    // Has accounts?
    if (accounts.length) {
      // Insert them with their balance
      await collections.accounts.insertMany(accounts.map((account) => ({ ...account, balance: balances[account._id] })));
    }
    // Insert the ledger
    if (transactions.length) await collections.transactions.insertMany(transactions);

    // Build its budgets
    const budgets = (DEMO_BUDGETS[demo._id] || []).map(([categoryId, limit], index) => ({
      // Readable id
      _id: "bud_demo_" + demo._id.replace("usr_demo_", "") + "_" + String(index + 1).padStart(2, "0"),
      // Owner
      userId,
      // Category
      categoryId,
      // This month
      month: monthKey(now),
      // Limit
      limit,
    }));
    // Insert them
    if (budgets.length) await collections.budgets.insertMany(budgets);

    // Premium demo user only:
    if (demo._id === "usr_demo_premium") {
      // Subscription started 2 months ago
      const startedAt = at(2, 15);
      // Ends one year later
      const expiresAt = addDays(startedAt, 365);
      // The payment
      const payment = {
        // Id
        _id: "pay_demo_premium",
        // User
        userId,
        // Subscription
        subscriptionId: "sub_demo_premium",
        // Plan
        planId: "plan_yearly",
        // 120.000 TND
        amount: 120000,
        // Currency
        currency: "TND",
        // Simulated provider
        provider: "test",
        // Reference
        providerRef: "test_demo_premium",
        // Paid
        status: "succeeded",
        // Test payment
        testMode: true,
        // Paid on
        paidAt: startedAt,
        // Created on
        createdAt: startedAt,
      };
      // Insert the subscription
      await collections.subscriptions.insertOne({
        // Id
        _id: "sub_demo_premium",
        // User
        userId,
        // Plan
        planId: "plan_yearly",
        // Plan code
        planCode: "yearly",
        // Plan name
        planName: "Yearly Premium",
        // Price
        price: 120000,
        // Currency
        currency: "TND",
        // Yearly
        interval: "year",
        // Duration
        days: 365,
        // Active
        status: "active",
        // Start
        startedAt,
        // End
        expiresAt,
        // Renews
        autoRenew: true,
        // Not cancelled
        cancelledAt: null,
        // Not suspended
        suspendedAt: null,
        // Last payment
        lastPaymentId: payment._id,
        // Created on
        createdAt: startedAt,
        // Updated on
        updatedAt: startedAt,
      });
      // Insert the payment
      await collections.payments.insertOne(payment);
      // Insert the history event
      await collections.subscriptionEvents.insertOne({
        // Id
        _id: "sev_demo_premium_purchase",
        // User
        userId,
        // Subscription
        subscriptionId: "sub_demo_premium",
        // Purchased
        type: "purchased",
        // When
        at: startedAt,
        // Done by the user
        actorId: null,
        // Details
        details: { planId: "plan_yearly", paymentId: payment._id, testMode: true },
      });
      // Insert the goals
      await collections.savingsGoals.insertMany(
        // Each goal
        DEMO_GOALS.map((goal) => ({
          // Goal fields
          ...goal,
          // Owner
          userId,
          // Target date
          targetDate: goal.targetDate,
          // Created on
          createdAt: now,
          // Updated on
          updatedAt: now,
          // Last contribution
          lastContributionAt: now,
        }))
      );
    }
  }

  // Print a summary
  console.log("[seed:demo] Done. Only the three demo users were replaced; real users were kept.");
  // Admin login
  console.log("[seed:demo] admin@demo.com / AdminDemo123!");
  // Premium login
  console.log("[seed:demo] premium@demo.com / PremiumDemo123!");
  // Free login
  console.log("[seed:demo] user@demo.com / UserDemo123!");
// Always
} finally {
  // Close the connection
  await client.close();
}
