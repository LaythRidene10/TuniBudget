// Reads and checks the environment variables once, at start-up.
// The server refuses to start when a required value is missing or unsafe, and it never prints secret values.
// existsSync checks if a file exists
import { existsSync } from "node:fs";
// fileURLToPath turns a file URL into a normal path
import { fileURLToPath } from "node:url";

// Path of the .env file
const ENV_FILE = fileURLToPath(new URL("../.env", import.meta.url));

// Fake secret values that must be replaced
const PLACEHOLDERS = ["change-me", "changeme", "secret", "password", "your-secret", "replace-me"];

// Reads a whole number setting with a default
function int(env, name, fallback, { min, max }, errors) {
  // The raw text value
  const raw = env[name];
  // Missing: use the default
  if (raw === undefined || raw === "") return fallback;
  // Turn it into a number
  const value = Number(raw);
  // Not a whole number or out of range?
  if (!Number.isInteger(value) || value < min || value > max) {
    // Add an error
    errors.push(`${name} must be a whole number between ${min} and ${max}.`);
    // Use the default
    return fallback;
  }
  // Return the number
  return value;
}

/** Builds the config from an env object. Exported separately so it can be tested without process.env. */
// Builds the config from the environment and lists errors and warnings
export function buildConfig(env) {
  // Problems that stop the server
  const errors = [];
  // Problems that are only shown
  const warnings = [];
  // Reads one variable as trimmed text
  const read = (name) => (env[name] === undefined ? "" : String(env[name]).trim());

  // development, production or test
  const nodeEnv = read("NODE_ENV") || "development";
  // Any other value: error
  if (!["development", "production", "test"].includes(nodeEnv)) errors.push("NODE_ENV must be development, production or test.");
  // True in production
  const isProduction = nodeEnv === "production";

  // --- MongoDB ---
  // MongoDB address
  const mongoUri = read("MONGODB_URI");
  // Missing?
  if (!mongoUri) {
    // Error
    errors.push("MONGODB_URI is missing (for example mongodb+srv://user:password@cluster.mongodb.net).");
  // Does not start with mongodb:// or mongodb+srv://?
  } else if (!/^mongodb(\+srv)?:\/\//.test(mongoUri)) {
    // Error
    errors.push("MONGODB_URI must start with mongodb:// or mongodb+srv://.");
  // In production, more checks
  } else if (isProduction) {
    // Is it a local database?
    const local = /@?(localhost|127\.0\.0\.1|\[::1\])/.test(mongoUri);
    // Does it contain a user and password?
    const hasCredentials = /^mongodb(\+srv)?:\/\/[^/@]+:[^/@]+@/.test(mongoUri);
    // Does it use TLS (encryption)?
    const usesTls = mongoUri.startsWith("mongodb+srv://") || /[?&](tls|ssl)=true/i.test(mongoUri);
    // No user/password: error
    if (!hasCredentials) errors.push("In production, MONGODB_URI must contain a database user and password.");
    // No TLS on a remote database: error
    if (!usesTls && !local) errors.push("In production, MONGODB_URI must use TLS (mongodb+srv:// or ?tls=true).");
  }
  // Database name (default tunibudget)
  const mongoDb = read("MONGODB_DB") || "tunibudget";
  // Bad characters in the name: error
  if (!/^[A-Za-z0-9_-]{1,38}$/.test(mongoDb)) errors.push("MONGODB_DB may only contain letters, digits, - and _.");

  // --- Secrets ---
  // Secret key for sessions
  const sessionSecret = read("SESSION_SECRET");
  // Missing?
  if (!sessionSecret) {
    // Error with the command to create one
    errors.push("SESSION_SECRET is missing. Create one with: node -e \"console.log(require('crypto').randomBytes(48).toString('base64url'))\"");
  // Shorter than 32 characters?
  } else if (sessionSecret.length < 32) {
    // Error
    errors.push("SESSION_SECRET is too short: use at least 32 random characters.");
  // Still a fake value like "changeme"?
  } else if (PLACEHOLDERS.some((p) => sessionSecret.toLowerCase().includes(p))) {
    // Error
    errors.push("SESSION_SECRET still contains a placeholder value: replace it with a random secret.");
  }

  // --- Public URL of the app (used for the Origin check and the reset links) ---
  // Public address of the app (default localhost:5173 in dev)
  const appUrlText = read("APP_URL") || (isProduction ? "" : "http://localhost:5173");
  // Will hold the origin, e.g. http://localhost:5173
  let appOrigin = "";
  // Missing?
  if (!appUrlText) {
    // Error
    errors.push("APP_URL is missing (the public address of the app, for example https://tunibudget.example.com).");
  // Otherwise
  } else {
    // Try to read it
    try {
      // Parse the address
      const url = new URL(appUrlText);
      // Keep only protocol + host + port
      appOrigin = url.origin;
      // Production needs https
      if (isProduction && url.protocol !== "https:") errors.push("In production, APP_URL must start with https://.");
    // Not a valid address
    } catch {
      // Error
      errors.push("APP_URL is not a valid address.");
    }
  }

  // --- HTTPS ---
  // HTTPS certificate file
  const tlsCertFile = read("TLS_CERT_FILE");
  // HTTPS key file
  const tlsKeyFile = read("TLS_KEY_FILE");
  // Only one of the two set: error
  if (Boolean(tlsCertFile) !== Boolean(tlsKeyFile)) errors.push("Set both TLS_CERT_FILE and TLS_KEY_FILE, or neither.");
  // Certificate file missing: error
  if (tlsCertFile && !existsSync(tlsCertFile)) errors.push("TLS_CERT_FILE points to a file that does not exist.");
  // Key file missing: error
  if (tlsKeyFile && !existsSync(tlsKeyFile)) errors.push("TLS_KEY_FILE points to a file that does not exist.");
  // No payment provider is connected in this project. "test" confirms a payment immediately and
  // labels every payment record as test data; "disabled" closes the checkout entirely.
  // Payment mode (test by default)
  const paymentMode = read("PAYMENT_MODE") || "test";
  // Only test or disabled are allowed
  if (!["test", "disabled"].includes(paymentMode)) errors.push("PAYMENT_MODE must be test or disabled.");

  // Number of proxies in front of the server
  const trustProxy = int(env, "TRUST_PROXY", 0, { min: 0, max: 5 }, errors);
  // Production without HTTPS?
  if (isProduction && !tlsCertFile && trustProxy === 0) {
    // Error
    errors.push("In production, HTTPS is required: set TLS_CERT_FILE/TLS_KEY_FILE, or TRUST_PROXY=1 when a host or proxy terminates HTTPS for you.");
  }

  // The final config object
  const config = {
    // Environment name
    nodeEnv,
    // Production or not
    isProduction,
    // Port (4000 by default)
    port: int(env, "PORT", 4000, { min: 1, max: 65535 }, errors),
    // MongoDB address
    mongoUri,
    // Database name
    mongoDb,
    // Session secret
    sessionSecret,
    // App origin (used by the CSRF check)
    appOrigin,
    // App address (used in reset links)
    appUrl: appOrigin,
    // Certificate file
    tlsCertFile,
    // Key file
    tlsKeyFile,
    // Payment mode
    paymentMode,
    // Proxy count
    trustProxy,
    // Session length in hours (8 by default)
    sessionHours: int(env, "SESSION_TTL_HOURS", 8, { min: 1, max: 72 }, errors),
    // Idle time in minutes (30 by default)
    sessionIdleMinutes: int(env, "SESSION_IDLE_MINUTES", 30, { min: 5, max: 1440 }, errors),
    // Reset link lifetime in minutes (15 by default)
    resetTokenMinutes: int(env, "RESET_TOKEN_MINUTES", 15, { min: 5, max: 60 }, errors),
    // IPs allowed on admin routes
    adminIpAllowlist: read("ADMIN_IP_ALLOWLIST")
      // Split the list by commas
      .split(",")
      // Trim spaces
      .map((ip) => ip.trim())
      // Remove empty items
      .filter(Boolean),
    // Webhook for security alerts
    alertWebhookUrl: read("ALERT_WEBHOOK_URL"),
  };

  // Webhook not https?
  if (config.alertWebhookUrl && !config.alertWebhookUrl.startsWith("https://")) {
    // Error
    errors.push("ALERT_WEBHOOK_URL must start with https://.");
  }
  // Production without an admin IP list?
  if (isProduction && config.adminIpAllowlist.length === 0) {
    // Warning
    warnings.push("ADMIN_IP_ALLOWLIST is empty: admin routes are reachable from any IP (they still need an admin login).");
  }
  // Production without an alert webhook?
  if (isProduction && !config.alertWebhookUrl) {
    // Warning
    warnings.push("ALERT_WEBHOOK_URL is empty: suspicious activity is only written to the logs and the database.");
  }
  // Production with simulated payments?
  if (isProduction && config.paymentMode === "test") {
    // Warning
    warnings.push("PAYMENT_MODE=test: subscription payments are simulated. Connect a real provider before charging users.");
  }

  // Return the config and the problems
  return { config, errors, warnings };
}

/** Loads .env (if present), checks it, and stops the process with a clear list of problems. */
// Loads .env, checks it and stops if something is wrong
export function loadConfig() {
  // Read the .env file if it exists
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  // Build and check the config
  const { config, errors, warnings } = buildConfig(process.env);
  // Print the warnings
  for (const warning of warnings) console.warn("[config] warning: " + warning);
  // Any errors?
  if (errors.length) {
    // Print a title
    console.error("[config] The server cannot start. Fix these environment variables (see .env.example):");
    // Print each error
    for (const error of errors) console.error("  - " + error);
    // Stop the server
    process.exit(1);
  }
  // Return the config, frozen so it cannot be changed
  return Object.freeze(config);
}
