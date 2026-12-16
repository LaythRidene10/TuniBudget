// Entry point: check the environment, connect to MongoDB, then listen (HTTPS when a certificate is configured).
// readFileSync reads the HTTPS certificate files
import { readFileSync } from "node:fs";
// Node's HTTP server
import http from "node:http";
// Node's HTTPS server
import https from "node:https";
// loadConfig reads and checks the .env file
import { loadConfig } from "./config.js";
// client = MongoDB connection; connect opens it
import { client, connect } from "./db.js";
// createApp builds the Express app
import { createApp } from "./app.js";
// Creates the two default Premium plans if missing
import { ensureDefaultPlans } from "./subscriptions.js";
// Settings for the security log
import { configureAudit } from "./security/audit.js";
// Settings for sessions (cookie, durations)
import { configureSessions } from "./security/sessions.js";
// Settings for the reset email
import { configureMailer } from "./mailer.js";

// Read and check .env (stops the server if something is wrong)
const config = loadConfig();
// Give the settings to the security log
configureAudit(config);
// Give the settings to the sessions
configureSessions(config);
// Give the settings to the mailer
configureMailer(config);

// Try to prepare the database
try {
  // Connect to MongoDB
  await connect(config);
  await ensureDefaultPlans(); // the two default subscription plans exist even without `npm run migrate`
// The database cannot be used
} catch (err) {
  // Print the reason
  console.error("[db] Cannot use MongoDB: " + err.message);
  // Stop the server with an error code
  process.exit(1);
}

// Build the Express app
const app = createApp(config);
// Create the server: HTTPS if a certificate is set...
const server = config.tlsCertFile
  // ...with the certificate, the key and TLS 1.2 minimum
  ? https.createServer({ cert: readFileSync(config.tlsCertFile), key: readFileSync(config.tlsKeyFile), minVersion: "TLSv1.2" }, app)
  // ...otherwise plain HTTP
  : http.createServer(app);

// Slow-client protection: requests must arrive within 30 s.
// A request must be fully received within 30 seconds
server.requestTimeout = 30_000;
// Headers must be received within 20 seconds
server.headersTimeout = 20_000;

// Port already taken: almost always an older TuniBudget server still running in the background,
// which would keep answering with old code. Say so clearly instead of a stack trace.
// When the server cannot start
server.on("error", (err) => {
  // The port is already used
  if (err.code === "EADDRINUSE") {
    // Print a clear message
    console.error(
      `\n[server] Port ${config.port} is already used, probably by an OLD TuniBudget server still running.\n` +
        `[server] Close it, then run npm run project again. On Windows (PowerShell):\n` +
        `         Stop-Process -Id (Get-NetTCPConnection -LocalPort ${config.port}).OwningProcess -Force\n`
    );
    // Stop with an error code
    process.exit(1);
  }
  // Any other error: crash with it
  throw err;
});

// Start listening on the port (4000 by default)
server.listen(config.port, () => {
  // http or https, for the message
  const scheme = config.tlsCertFile ? "https" : "http";
  // Print the address of the API
  console.log(`[server] TuniBudget API (${config.nodeEnv}) listening on ${scheme}://localhost:${config.port}`);
});

// Clean stop of the server
async function shutdown(signal) {
  // Print which signal was received
  console.log(`[server] ${signal} received, closing.`);
  // Stop accepting new requests
  server.close();
  // Close the MongoDB connection
  if (client) await client.close();
  // Exit without error
  process.exit(0);
}
// Ctrl+C: stop cleanly
process.on("SIGINT", () => shutdown("SIGINT"));
// Stop signal from the system: stop cleanly
process.on("SIGTERM", () => shutdown("SIGTERM"));
