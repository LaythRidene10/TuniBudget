// Date helpers. Month keys look like "2026-11"; day keys like "2026-11-14".
// All keys use the local time zone of the browser.

// Adds a 0 in front: 5 becomes "05"
const pad = (n) => String(n).padStart(2, "0");

// Date to "YYYY-MM-DD"
export function dayKey(date) {
  // Make a Date
  const d = new Date(date);
  // Build the text
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

// Date to "YYYY-MM"
export function monthKey(date) {
  // Make a Date
  const d = new Date(date);
  // Build the text
  return d.getFullYear() + "-" + pad(d.getMonth() + 1);
}

// This month as "YYYY-MM"
export function currentMonthKey() {
  // Use today
  return monthKey(new Date());
}

// Moves a month key forward or back
export function addMonths(key, delta) {
  // Split
  const [year, month] = key.split("-").map(Number);
  // New month key
  return monthKey(new Date(year, month - 1 + delta, 1));
}

// "2026-12" to "December 2026"
export function monthLabel(key) {
  // Split
  const [year, month] = key.split("-").map(Number);
  // Format in English
  return new Date(year, month - 1, 1).toLocaleDateString("en-US", {
    // Full month name
    month: "long",
    // With the year
    year: "numeric",
  });
}

// "2026-12" to "December"
export function monthName(key) {
  // Split
  const [year, month] = key.split("-").map(Number);
  // Month name only
  return new Date(year, month - 1, 1).toLocaleDateString("en-US", { month: "long" });
}

/** "Nov 14" */
// Date to "Dec 16"
export function formatDay(iso) {
  // Short month and day
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** "Nov 14, 2026" */
// Date to "Dec 16, 2026"
export function formatDayYear(iso) {
  // Format
  return new Date(iso).toLocaleDateString("en-US", {
    // Short month
    month: "short",
    // Day
    day: "numeric",
    // Year
    year: "numeric",
  });
}

/** "Saturday, November 14, 2026" */
// Date to "Wednesday, December 16, 2026"
export function formatLongDate(date) {
  // Format
  return new Date(date).toLocaleDateString("en-US", {
    // Day name
    weekday: "long",
    // Month name
    month: "long",
    // Day
    day: "numeric",
    // Year
    year: "numeric",
  });
}

/** Start of a local day from a "YYYY-MM-DD" string. */
// "YYYY-MM-DD" to that day at 00:00
export function startOfDay(dayText) {
  // Split
  const [y, m, d] = dayText.split("-").map(Number);
  // Start of the day
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

/** End of a local day from a "YYYY-MM-DD" string. */
// "YYYY-MM-DD" to that day at 23:59:59
export function endOfDay(dayText) {
  // Split
  const [y, m, d] = dayText.split("-").map(Number);
  // End of the day
  return new Date(y, m - 1, d, 23, 59, 59, 999);
}
