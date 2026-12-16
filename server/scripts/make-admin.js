// Gives (or removes) the admin role. There is deliberately no API route for this: only someone with
// access to the server and its .env can create an admin.
//   npm run make-admin -- someone@example.com
//   npm run make-admin -- someone@example.com --remove
// Reads .env
import { loadConfig } from "../config.js";
// MongoDB connection
import { client, collections, connect } from "../db.js";
// Session tools
import { configureSessions, endAllSessions } from "../security/sessions.js";
// Email check
import { email } from "../validate.js";

// Words typed after the command
const args = process.argv.slice(2);
// --remove takes the admin role back
const remove = args.includes("--remove");
// The email (the word that is not an option)
const target = args.find((a) => !a.startsWith("--"));
// No email given?
if (!target) {
  // Show how to use it
  console.error("Usage: npm run make-admin -- someone@example.com [--remove]");
  // Stop with an error
  process.exit(1);
}

// Read .env
const config = loadConfig();
// Set up sessions
configureSessions(config);
// Connect to MongoDB
await connect(config);
// Try
try {
  // Check the email
  const mail = email(target);
  // New role
  const role = remove ? "user" : "admin";
  // Change the role of this user
  const result = await collections.users.updateOne({ email: mail }, { $set: { role } });
  // No such user?
  if (result.matchedCount === 0) {
    // Error message
    console.error(`[make-admin] No user with the email ${mail}. They must register first.`);
    // Error exit code
    process.exitCode = 1;
  // User found
  } else {
    // Load the user
    const user = await collections.users.findOne({ email: mail });
    await endAllSessions(user._id); // the new role applies from the next login
    // Write it in the security log
    await collections.auditLogs.insertOne({ at: new Date(), event: remove ? "admin_role_removed" : "admin_role_granted", level: "warn", userId: user._id, ip: "cli", details: {} });
    // Success message
    console.log(`[make-admin] ${mail} is now "${role}". They must log in again.`);
  }
// Always
} finally {
  // Close the connection
  await client.close();
}
