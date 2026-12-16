// Non-destructive database migration for the premium release.
//   npm run migrate
// Adds the new collections and indexes, creates the two default plans when they are missing, and
// gives a role to users created before roles existed. Existing users and financial data are kept.
// Reads .env
import { loadConfig } from "../config.js";
// MongoDB connection
import { client, collections, connect } from "../db.js";
// Creates the default plans
import { ensureDefaultPlans } from "../subscriptions.js";

// Read .env
const config = loadConfig();

// Connect (also creates the indexes)
await connect(config);
// Try
try {
  // Create the 2 Premium plans if missing
  await ensureDefaultPlans();
  // Give the "user" role to old accounts without a role
  const roleFix = await collections.users.updateMany(
    // Users with no role
    { $or: [{ role: { $exists: false } }, { role: null }] },
    // Set it to user
    { $set: { role: "user" } }
  );
  // Count the plans
  const plans = await collections.subscriptionPlans.countDocuments();
  // Print a summary
  console.log(`[migrate] Done. Plans: ${plans}. Users given the default role: ${roleFix.modifiedCount}.`);
  // Print the new collections
  console.log("[migrate] New collections: subscriptionPlans, subscriptions, payments, subscriptionEvents, savingsGoals.");
// Always
} finally {
  // Close the connection
  await client.close();
}
