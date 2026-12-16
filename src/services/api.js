// The only place that talks to the server.
//   - The session lives in an HttpOnly cookie set by the server: this code never sees or stores a token.
//   - Every request carries the X-Requested-With header the server requires (CSRF protection).
//   - Money movements carry a random Idempotency-Key, so a retried request never moves money twice.
// Error type used by the front-end
import { ServiceError } from "./errors.js";

// All API addresses start with /api
export const API_URL = "/api";

// Function called when the session has ended (set by App)
let onUnauthenticated = () => {};
/** App registers a callback here: it shows the login page when the session has ended. */
// App gives the function to call on logout
export function setUnauthenticatedHandler(handler) {
  // Save it
  onUnauthenticated = handler;
}

// Turns { page: 2 } into "?page=2"
function queryString(params = {}) {
  // Empty query builder
  const search = new URLSearchParams();
  // For each parameter
  for (const [key, value] of Object.entries(params)) {
    // Skip empty values, add the others
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  // The query as text
  const text = search.toString();
  // Add "?" if not empty
  return text ? "?" + text : "";
}

/**
 * Downloads a file from the API (the CSV export). It goes through fetch, not a plain link, so the
 * request carries the CSRF header and a refused request shows a readable error.
 */
// Downloads a file (CSV export) from the API
export async function downloadFile(path, { query, filename }) {
  // Will hold the answer
  let response;
  // Try the request
  try {
    // Call the API
    response = await fetch(API_URL + path + queryString(query), {
      // Header required by the server (CSRF protection)
      headers: { "X-Requested-With": "TuniBudget" },
      // Send the session cookie
      credentials: "same-origin",
    });
  // No network
  } catch {
    // Throw a readable error
    throw new ServiceError("NETWORK_ERROR", "Cannot reach the server. Check your connection and try again.");
  }
  // Server answered with an error
  if (!response.ok) {
    // Read the JSON error (or null)
    const data = await response.json().catch(() => null);
    // Get the code and message
    const { code = "SERVER_ERROR", message = "The download failed. Please try again.", ...extra } = (data && data.error) || {};
    // Session ended: go back to login
    if (code === "UNAUTHENTICATED") onUnauthenticated();
    // Throw the error
    throw new ServiceError(code, message, extra);
  }
  // Make a temporary link to the file
  const url = URL.createObjectURL(await response.blob());
  // Create an <a> element
  const link = document.createElement("a");
  // Point it to the file
  link.href = url;
  // File name to save
  link.download = filename;
  // Add it to the page
  document.body.appendChild(link);
  // Click it: the download starts
  link.click();
  // Remove it
  link.remove();
  // Free the memory after 1 second
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Sends one API request and returns the JSON answer
export async function request(method, path, { body, query, idempotent = false } = {}) {
  // Headers: we want JSON, plus the CSRF header
  const headers = { Accept: "application/json", "X-Requested-With": "TuniBudget" };
  // Sending a body: say it is JSON
  if (body !== undefined) headers["Content-Type"] = "application/json";
  // Money operations: add a random key against duplicates
  if (idempotent) headers["Idempotency-Key"] = crypto.randomUUID();

  // Will hold the answer
  let response;
  // Try the request
  try {
    // Call the API
    response = await fetch(API_URL + path + queryString(query), {
      // GET, POST, PUT, PATCH or DELETE
      method,
      // The headers
      headers,
      // Send the session cookie
      credentials: "same-origin",
      // Body as JSON text
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  // No network
  } catch {
    // Throw a readable error
    throw new ServiceError("NETWORK_ERROR", "Cannot reach the server. Check your connection and try again.");
  }

  // 204 No Content: nothing to read
  if (response.status === 204) return null;
  // Read the JSON (or null)
  const data = await response.json().catch(() => null);
  // No JSON at all: the API server is not running (Vite answers instead of it).
  // No JSON: the API server is not running
  if (data === null) {
    // Throw an error
    throw new ServiceError(
      // Code
      "SERVER_UNAVAILABLE",
      // Message
      "The TuniBudget server is not responding. Start it with npm run project (it needs a .env file: see the README)."
    );
  }
  // Server answered with an error
  if (!response.ok) {
    // Get the code, message and extra data
    const { code = "SERVER_ERROR", message = "Something went wrong. Please try again.", ...extra } = (data && data.error) || {};
    // Session ended: go back to login
    if (code === "UNAUTHENTICATED") onUnauthenticated();
    // Throw the error
    throw new ServiceError(code, message, extra);
  }
  // Success: return the data
  return data;
}

/** Downloads a file (a premium CSV report) with the same session cookie and CSRF header. */
// Downloads a file and returns it (premium report)
export async function downloadRequest(path, query) {
  // Will hold the answer
  let response;
  // Try the request
  try {
    // Call the API
    response = await fetch(API_URL + path + queryString(query), {
      // CSRF header
      headers: { "X-Requested-With": "TuniBudget" },
      // Send the session cookie
      credentials: "same-origin",
    });
  // No network
  } catch {
    // Throw a readable error
    throw new ServiceError("NETWORK_ERROR", "Cannot reach the server. Check your connection and try again.");
  }
  // Server answered with an error
  if (!response.ok) {
    // Read the JSON error
    const data = await response.json().catch(() => null);
    // Get the code and message
    const { code = "SERVER_ERROR", message = "The download failed. Please try again.", ...extra } = (data && data.error) || {};
    // Session ended: go back to login
    if (code === "UNAUTHENTICATED") onUnauthenticated();
    // Throw the error
    throw new ServiceError(code, message, extra);
  }
  // Header with the file name
  const disposition = response.headers.get("content-disposition") || "";
  // Find the file name in it
  const match = /filename="([^"]+)"/.exec(disposition);
  // Return the file and its name
  return { blob: await response.blob(), filename: match ? match[1] : "tunibudget-report.csv" };
}
