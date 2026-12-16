// Security log and monitoring.
// Every security event is written as one JSON line to the console (for the host's log viewer)
// and stored in the auditLogs collection (for the admin routes). Passwords, tokens and
// cookies are never logged.
//
// Monitoring: when one IP produces too many suspicious events in a short time, a
// "suspicious_activity" alert is raised, and sent to ALERT_WEBHOOK_URL if it is set.
// Access to the MongoDB tables
import { collections } from "../db.js";

// Events that may mean an attack
const SUSPICIOUS_EVENTS = [
  // Wrong password
  "login_failed",
  // Email locked after too many failures
  "account_locked",
  // Too many requests
  "rate_limited",
  // Blocked CSRF request
  "csrf_blocked",
  // Blocked injection attempt
  "injection_blocked",
  // Non-admin tried an admin route
  "admin_denied",
  // Bad reset link
  "reset_link_invalid",
  // Access refused
  "access_denied",
  // HTTP used instead of HTTPS
  "https_required",
];
// Time window: 15 minutes
const WINDOW_MS = 15 * 60 * 1000;
// 10 suspicious events in the window = alert
const THRESHOLD = 10;
const recentAlerts = new Map(); // ip -> time of the last alert, so one attacker does not flood the alerts

// Alert settings (webhook address)
let settings = { alertWebhookUrl: "" };
// Called by index.js with the config
export function configureAudit(config) {
  // Save the webhook address
  settings = { alertWebhookUrl: config.alertWebhookUrl };
}

// Removes secret fields before logging
function clean(details) {
  // Copy the details
  const copy = { ...details };
  // Look at each key
  for (const key of Object.keys(copy)) {
    // Delete keys about passwords, tokens, cookies, secrets or hashes
    if (/password|token|cookie|secret|hash/i.test(key)) delete copy[key];
  }
  // Return the clean copy
  return copy;
}

/**
 * Records a security event.
 * level: "info" (normal), "warn" (something was blocked), "alert" (needs a human).
 */
// Writes one security event
export async function audit(req, event, { level = "info", userId = null, details = {} } = {}) {
  // The log entry
  const entry = {
    // When
    at: new Date(),
    // What happened
    event,
    // info, warn or alert
    level,
    // Which user (given, or the logged-in one)
    userId: userId || (req && req.user ? req.user._id : null),
    // IP address
    ip: req ? req.ip : null,
    // HTTP method
    method: req ? req.method : null,
    // Path without the query, max 120 characters
    path: req ? String(req.originalUrl || req.path).split("?")[0].slice(0, 120) : null,
    // Browser name, max 200 characters
    userAgent: req ? String(req.get("user-agent") || "").slice(0, 200) : null,
    // Request id
    requestId: req ? req.id : null,
    // Extra details, without secrets
    details: clean(details),
  };
  // Turn the entry into one JSON line
  const line = JSON.stringify({ type: "security", ...entry });
  // Normal event: print it
  if (level === "info") console.log(line);
  // Warning or alert: print it as a warning
  else console.warn(line);

  // Try to save it
  try {
    // Save it in the auditLogs collection
    if (collections.auditLogs) await collections.auditLogs.insertOne(entry);
    // Suspicious event: check if this IP is attacking
    if (SUSPICIOUS_EVENTS.includes(event) && entry.ip) await checkForAttack(req, entry.ip);
  // Saving failed
  } catch (err) {
    // Print the error (the request still continues)
    console.error(JSON.stringify({ level: "error", message: "audit log write failed", error: err.message }));
  }
}

// Raises an alert if one IP has too many suspicious events
async function checkForAttack(req, ip) {
  // When we last alerted for this IP
  const last = recentAlerts.get(ip) || 0;
  // Already alerted in the last 15 minutes: stop
  if (Date.now() - last < WINDOW_MS) return;
  // Start of the 15-minute window
  const since = new Date(Date.now() - WINDOW_MS);
  // Count this IP's suspicious events in the window
  const count = await collections.auditLogs.countDocuments({ ip, event: { $in: SUSPICIOUS_EVENTS }, at: { $gte: since } });
  // Below 10: no alert
  if (count < THRESHOLD) return;

  // Remember the time of this alert
  recentAlerts.set(ip, Date.now());
  // The alert entry
  const alert = {
    // When
    at: new Date(),
    // Type of event
    event: "suspicious_activity",
    // Highest level
    level: "alert",
    // No user
    userId: null,
    // The attacking IP
    ip,
    // No method
    method: null,
    // No path
    path: null,
    // Browser name
    userAgent: String(req.get("user-agent") || "").slice(0, 200),
    // Request id
    requestId: req.id,
    // How many blocked events
    details: { blockedEventsInLast15Minutes: count },
  };
  // Print the alert
  console.warn(JSON.stringify({ type: "security", ...alert }));
  // Save the alert
  await collections.auditLogs.insertOne(alert);
  // Send it to the webhook
  await notify(alert);
}

// Sends the alert to Slack/Discord if a webhook is set
async function notify(alert) {
  // No webhook: do nothing
  if (!settings.alertWebhookUrl) return;
  // Try to send
  try {
    // Plain JSON body: works with Slack/Discord-style incoming webhooks and most alerting tools.
    // Call the webhook address
    await fetch(settings.alertWebhookUrl, {
      // POST request
      method: "POST",
      // The body is JSON
      headers: { "Content-Type": "application/json" },
      // The message
      body: JSON.stringify({
        // Text field (Slack style)
        text: `TuniBudget security alert: ${alert.details.blockedEventsInLast15Minutes} blocked requests from ${alert.ip} in 15 minutes.`,
        // Content field (Discord style)
        content: `TuniBudget security alert: ${alert.details.blockedEventsInLast15Minutes} blocked requests from ${alert.ip} in 15 minutes.`,
      }),
      // Give up after 5 seconds
      signal: AbortSignal.timeout(5000),
    });
  // Sending failed
  } catch (err) {
    // Print the error
    console.error(JSON.stringify({ level: "error", message: "alert webhook failed", error: err.message }));
  }
}
