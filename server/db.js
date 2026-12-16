// MongoDB connection, collections and indexes.
// Node's DNS module (used to change DNS servers if needed)
import dns from "node:dns";
// The official MongoDB driver
import { MongoClient } from "mongodb";

// The MongoDB connection, shared with other files
export let client = null;
// One entry per collection, filled in by connect()
export const collections = {};

// Names of all the collections the app uses
const NAMES = [
  // People who have an account
  "users",
  // Bank accounts (checking, savings, cash)
  "accounts",
  // Categories like food or salary
  "categories",
  // The ledger: every money movement
  "transactions",
  // Monthly budgets per category
  "budgets",
  // Premium plans (monthly, yearly)
  "subscriptionPlans",
  // Premium subscriptions of users
  "subscriptions",
  // Card payments (simulated)
  "payments",
  // History of subscription changes
  "subscriptionEvents",
  // Premium savings goals
  "savingsGoals",
  // Logged-in sessions
  "sessions",
  // Password reset links
  "passwordResets",
  // Failed login counters
  "loginThrottle",
  // Security log
  "auditLogs",
  // Keys that stop duplicate money requests
  "idempotencyKeys",
  // Listed twice by mistake (harmless)
  "payments",
  // Discounts and promo codes
  "offers",
];

// Creates a MongoDB client with our settings
function newClient(config) {
  // Connect using the address from .env
  return new MongoClient(config.mongoUri, {
    // Name shown in MongoDB logs
    appName: "tunibudget",
    // Give up after 8 seconds if no server answers
    serverSelectionTimeoutMS: 8000,
    // Retry a write once if the network drops
    retryWrites: true,
  });
}

// mongodb+srv:// addresses need a DNS "SRV" lookup. Some home routers and internet providers
// refuse it (error "querySrv ECONNREFUSED"). In that case, retry once through public DNS servers.
// True when the DNS lookup of a mongodb+srv address failed
function isSrvLookupError(err) {
  // Check the error type and code
  return err && err.syscall === "querySrv" && ["ECONNREFUSED", "ETIMEOUT", "ESERVFAIL", "ENOTFOUND"].includes(err.code);
}

// Connects to MongoDB at start-up
export async function connect(config) {
  // Create the client
  client = newClient(config);
  // Try to connect
  try {
    // Open the connection
    await client.connect();
  // The connection failed
  } catch (err) {
    // Not a DNS problem: stop with the error
    if (!config.mongoUri.startsWith("mongodb+srv://") || !isSrvLookupError(err)) throw err;
    // Warn that we retry with public DNS
    console.warn("[db] Your network's DNS refused the MongoDB address lookup. Retrying with public DNS (1.1.1.1, 8.8.8.8).");
    // Use Cloudflare and Google DNS
    dns.setServers(["1.1.1.1", "8.8.8.8"]);
    // Same for the promise-based DNS API
    dns.promises.setServers(["1.1.1.1", "8.8.8.8"]);
    // Create a new client
    client = newClient(config);
    // Try to connect again
    await client.connect();
  }
  // Select the database by name (from .env)
  const db = client.db(config.mongoDb);
  // Fill collections.users, collections.accounts, ...
  for (const name of NAMES) collections[name] = db.collection(name);

  // Transfers need multi-document transactions, which only work on a replica set (Atlas always is one).
  // Ask MongoDB what kind of server it is
  const hello = await db.admin().command({ hello: 1 });
  // No replica set and not a cluster: transactions would not work
  if (!hello.setName && hello.msg !== "isdbgrid") {
    // Stop the server with a clear message
    throw new Error(
      "MongoDB is running as a standalone server, so transactions are not available. " +
        "Use MongoDB Atlas, or start mongod with --replSet rs0 and run rs.initiate() once."
    );
  }

  // Create the indexes
  await createIndexes();
  // Return the database
  return db;
}

// Creates all indexes (fast searches and rules)
async function createIndexes() {
  // Short name for the collections
  const c = collections;
  // Create them all in parallel
  await Promise.all([
    // One account per email (unique)
    c.users.createIndex({ email: 1 }, { unique: true }),
    // Fast search of a user's accounts
    c.accounts.createIndex({ userId: 1, status: 1 }),
    // Fast history, newest first
    c.transactions.createIndex({ userId: 1, date: -1, seq: -1 }),
    // Fast movements of one account
    c.transactions.createIndex({ accountId: 1, date: -1 }),
    // One budget per user, category and month (unique)
    c.budgets.createIndex({ userId: 1, categoryId: 1, month: 1 }, { unique: true }),
    // Plans sorted for display
    c.subscriptionPlans.createIndex({ sortOrder: 1, createdAt: 1 }),
    // A user's subscriptions, newest first
    c.subscriptions.createIndex({ userId: 1, createdAt: -1 }),
    // Find a user's active subscription fast
    c.subscriptions.createIndex({ userId: 1, status: 1, expiresAt: -1 }),
    // Find subscriptions that have expired
    c.subscriptions.createIndex({ status: 1, expiresAt: 1 }),
    // A user's payments, newest first
    c.payments.createIndex({ userId: 1, paidAt: -1 }),
    // Payments by status
    c.payments.createIndex({ status: 1, paidAt: -1 }),
    // A user's subscription history
    c.subscriptionEvents.createIndex({ userId: 1, at: -1 }),
    // History of one subscription
    c.subscriptionEvents.createIndex({ subscriptionId: 1, at: -1 }),
    // A user's savings goals
    c.savingsGoals.createIndex({ userId: 1, status: 1, createdAt: -1 }),
    // Expired documents are deleted by MongoDB itself (TTL indexes).
    // Sessions are deleted automatically when they expire
    c.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // Find all sessions of a user (to log out everywhere)
    c.sessions.createIndex({ userId: 1 }),
    // Reset links are deleted automatically when they expire
    c.passwordResets.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // Find a user's reset links
    c.passwordResets.createIndex({ userId: 1 }),
    // Login locks are deleted automatically when they expire
    c.loginThrottle.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // Idempotency keys are deleted after 24 hours
    c.idempotencyKeys.createIndex({ createdAt: 1 }, { expireAfterSeconds: 24 * 3600 }),
    // Security logs are deleted after 180 days
    c.auditLogs.createIndex({ at: 1 }, { expireAfterSeconds: 180 * 24 * 3600 }),
    // Count events from one IP (attack detection)
    c.auditLogs.createIndex({ ip: 1, event: 1, at: -1 }),
    // Filter logs by level
    c.auditLogs.createIndex({ level: 1, at: -1 }),
    // A user's payments by creation date
    c.payments.createIndex({ userId: 1, createdAt: -1 }),
    // All payments, newest first
    c.payments.createIndex({ createdAt: -1 }),
    // Promo codes are unique; offers without a code (automatic ones) are not part of this index.
    // Promo codes are unique, only when the offer has a code
    c.offers.createIndex({ code: 1 }, { unique: true, partialFilterExpression: { code: { $type: "string" } } }),
    // Find active offers fast
    c.offers.createIndex({ active: 1, code: 1 }),
  ]);
}

/** Runs `work(session)` inside one ACID transaction. MongoDB retries it on a write conflict. */
// Runs work(session) as one ACID transaction
export async function inTransaction(work) {
  // Start a session (needed for a transaction)
  const session = client.startSession();
  // Will hold what work() returns
  let result;
  try {
    // Start the transaction; MongoDB retries it on a write conflict
    await session.withTransaction(
      // The code to run inside the transaction
      async () => {
        // Run the work with the session
        result = await work(session);
      },
      // Snapshot reads (Isolation), majority writes (Durability), use the main server
      { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, readPreference: "primary" }
    );
    // Committed: return the result
    return result;
  // Always run this, success or error
  } finally {
    // Close the session
    await session.endSession();
  }
}
