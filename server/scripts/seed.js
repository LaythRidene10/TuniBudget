// Fills MongoDB with the demo data of src/data.js (the same data the app used before the backend).
//   npm run seed             only when the database is empty
//   npm run seed -- --reset  wipes the app's collections first (refused in production)
// Reads .env
import { loadConfig } from "../config.js";
// MongoDB connection
import { client, collections, connect } from "../db.js";
// Password hashing
import { hashPassword } from "../security/password.js";
// Subscription helpers
import { addDays, ensureDefaultPlans } from "../subscriptions.js";
// Demo data from src/data.js
import * as seed from "../../src/data.js";

// Password of the demo users
const DEMO_PASSWORD = "demo1234";
// Development-only admin login (the seed refuses to run in production).
// Amine is a Premium demo user (paid yearly with the 4242 test card); Salma stays on the free plan.
// Id of the Premium demo user
const PREMIUM_DEMO = "usr_amine";
// The demo admin
const DEMO_ADMIN = { _id: "usr_admin", fullName: "TuniBudget Admin", email: "admin@tunibudget.tn", password: "admin1234" };
// --reset wipes the data first
const reset = process.argv.includes("--reset");
// Read .env
const config = loadConfig();

// Production?
if (config.isProduction) {
  // Refuse: demo users with known passwords must never go live
  console.error("[seed] Refused: never load demo users with a known password into a production database.");
  // Stop
  process.exit(1);
}

// Connect to MongoDB
await connect(config);
// Try
try {
  // How many users already exist
  const existing = await collections.users.countDocuments();
  // Users exist and no --reset?
  if (existing > 0 && !reset) {
    // Refuse
    console.error("[seed] The database already has users. Run `npm run seed -- --reset` to wipe it and start again.");
    // Stop
    process.exit(1);
  }
  // --reset given?
  if (reset) {
    // For each app collection
    for (const name of ["users", "accounts", "categories", "transactions", "budgets", "sessions", "passwordResets", "loginThrottle", "idempotencyKeys", "payments", "offers", "subscriptions", "subscriptionEvents", "savingsGoals"]) {
      // Delete all its documents
      await collections[name].deleteMany({});
    }
  }

  // Same ledger rules as before: order by date, then compute each balanceAfter and each balance.
  // Start each account at its opening balance
  const balances = Object.fromEntries(seed.accounts.map((a) => [a._id, a.openingBalance]));
  // { accountId: userId }
  const owner = Object.fromEntries(seed.accounts.map((a) => [a._id, a.userId]));
  // Ledger lines in date order:
  const ordered = seed.transactions
    // Keep the original order as a tie-breaker
    .map((t, index) => ({ ...t, seq: index + 1 }))
    // Sort by date
    .sort((a, b) => new Date(a.date) - new Date(b.date) || a.seq - b.seq)
    // For each line
    .map((t, index) => {
      // Update the running balance
      balances[t.accountId] += t.type === "credit" ? t.amount : -t.amount;
      // Add the user, a real date, an order number and the balance after
      return { ...t, userId: owner[t.accountId], date: new Date(t.date), seq: index + 1, balanceAfter: balances[t.accountId] };
    });

  // Hash the demo password once
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  // Now
  const now = new Date();
  // Insert the demo users
  await collections.users.insertMany(
    // For each demo user
    seed.users.map((u) => ({
      // Id
      _id: u._id,
      // Name
      fullName: u.fullName,
      // Email
      email: u.email,
      // Hashed password
      passwordHash,
      // Normal role
      role: "user",
      // Created on
      createdAt: now,
      // Password set on
      passwordChangedAt: now,
    }))
  );
  // A sample promo code the admin can pause or copy: 20 % off both plans.
  // Insert the WELCOME20 promo code
  await collections.offers.insertOne({
    // Id
    _id: "off_seed_welcome",
    // Name
    name: "Welcome offer",
    // Code
    code: "WELCOME20",
    // 20 % off
    percentOff: 20,
    // Monthly and yearly
    intervals: ["monthly", "yearly"],
    // Starts now
    startsAt: now,
    // No end
    endsAt: null,
    // No use limit
    maxUses: null,
    // No uses yet
    uses: 0,
    // For everyone
    userId: null,
    // No target email
    targetEmail: null,
    // On
    active: true,
    // Created on
    createdAt: now,
    // Created by the admin
    createdBy: DEMO_ADMIN._id,
  });
  // Amine's Premium: a yearly subscription paid with the Visa test card (one payment, one event).
  // Make sure the plans exist
  await ensureDefaultPlans();
  // Load the yearly plan
  const yearly = await collections.subscriptionPlans.findOne({ _id: "plan_yearly" });
  // End date one year from now
  const yearEnd = addDays(now, yearly.days);
  // Insert a paid demo payment
  await collections.payments.insertOne({
    // Id
    _id: "pay_seed_amine",
    // Premium demo user
    userId: PREMIUM_DEMO,
    // Its subscription
    subscriptionId: "sub_seed_amine",
    // Plan
    planId: yearly._id,
    // Plan name
    planName: yearly.name,
    // Billing period
    interval: yearly.interval,
    // Amount
    amount: yearly.price,
    // Price before discount
    originalAmount: yearly.price,
    // No offer
    offer: null,
    // Currency
    currency: "TND",
    // Simulated provider
    provider: "test",
    // Reference
    providerRef: "test_seed",
    // Paid
    status: "succeeded",
    // Test Visa card
    card: { brand: "Visa", last4: "4242" },
    // Card holder
    holder: "Amine Ben Salah",
    // Test payment
    testMode: true,
    // End of the paid period
    periodEnd: yearEnd,
    // Paid on
    paidAt: now,
    // Created on
    createdAt: now,
  });
  // Insert the demo subscription
  await collections.subscriptions.insertOne({
    // Id
    _id: "sub_seed_amine",
    // User
    userId: PREMIUM_DEMO,
    // Plan
    planId: yearly._id,
    // Plan code
    planCode: yearly.code,
    // Plan name
    planName: yearly.name,
    // Price
    price: yearly.price,
    // Currency
    currency: "TND",
    // Billing period
    interval: yearly.interval,
    // Duration
    days: yearly.days,
    // Active
    status: "active",
    // Start
    startedAt: now,
    // End
    expiresAt: yearEnd,
    // Renews
    autoRenew: true,
    // Not cancelled
    cancelledAt: null,
    // Not suspended
    suspendedAt: null,
    // Last payment
    lastPaymentId: "pay_seed_amine",
    // Created on
    createdAt: now,
    // Updated on
    updatedAt: now,
  });
  // Insert its history event
  await collections.subscriptionEvents.insertOne({
    // Id
    _id: "sev_seed_amine",
    // User
    userId: PREMIUM_DEMO,
    // Subscription
    subscriptionId: "sub_seed_amine",
    // Purchased
    type: "purchased",
    // When
    at: now,
    // Done by the user
    actorId: null,
    // Details
    details: { planId: yearly._id, paymentId: "pay_seed_amine", testMode: true },
  });
  // Insert the demo accounts
  await collections.accounts.insertMany(
    // With their computed balance and real dates
    seed.accounts.map((a) => ({ ...a, balance: balances[a._id], closedAt: a.closedAt ? new Date(a.closedAt) : null, createdAt: now }))
  );
  // Insert the demo admin
  await collections.users.insertOne({
    // Id
    _id: DEMO_ADMIN._id,
    // Name
    fullName: DEMO_ADMIN.fullName,
    // Email
    email: DEMO_ADMIN.email,
    // Hashed password
    passwordHash: await hashPassword(DEMO_ADMIN.password),
    // Admin role
    role: "admin",
    // Created on
    createdAt: now,
    // Password set on
    passwordChangedAt: now,
  });
  // Give the admin a checking account
  await collections.accounts.insertOne({
    // Id
    _id: "acc_admin_checking",
    // Owner
    userId: DEMO_ADMIN._id,
    // Name
    name: "Checking account",
    // Type
    type: "checking",
    // Opening balance
    openingBalance: 0,
    // Balance
    balance: 0,
    // Currency
    currency: "TND",
    // Open
    status: "active",
    // Not closed
    closedAt: null,
    // Created on
    createdAt: now,
  });
  // Insert the categories
  await collections.categories.insertMany(seed.categories.map((c) => ({ ...c })));
  // Insert the ledger lines
  await collections.transactions.insertMany(ordered);
  // Insert the budgets
  await collections.budgets.insertMany(seed.budgets.map((b) => ({ ...b })));

  // Print what was created
  console.log(`[seed] Done: ${seed.users.length} users, ${seed.accounts.length} accounts, ${ordered.length} transactions, ${seed.budgets.length} budgets.`);
  // Print the demo logins
  console.log(`[seed] Demo logins: ${seed.users.map((u) => u.email).join(", ")} with password ${DEMO_PASSWORD}`);
  // Print which user is Premium
  console.log("[seed] amine@tunibudget.tn is Premium (with one payment), salma@tunibudget.tn is on the free plan.");
  // Print the admin login
  console.log(`[seed] Admin login: ${DEMO_ADMIN.email} with password ${DEMO_ADMIN.password}`);
// Always
} finally {
  // Close the connection
  await client.close();
}
