// All money is stored as integer millimes (1 TND = 1000 millimes).
// This file is the only place where millimes are converted to or from text.

// 1 TND = 1000 millimes
export const MILLIMES_PER_TND = 1000;

// Adds commas: "7847" becomes "7,847"
function groupThousands(digits) {
  // Put a comma before each group of 3 digits
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Splits an amount into display parts: { negative, whole: "7,847", fraction: ".350" }. */
// Splits an amount into sign, dinars and millimes
export function splitMillimes(millimes) {
  // Positive whole number
  const abs = Math.abs(Math.trunc(millimes));
  // Dinars part
  const whole = Math.floor(abs / MILLIMES_PER_TND);
  // Millimes part with 3 digits
  const fraction = String(abs % MILLIMES_PER_TND).padStart(3, "0");
  // Return the parts
  return {
    // Negative?
    negative: millimes < 0,
    // Dinars with commas
    whole: groupThousands(String(whole)),
    // ".350"
    fraction: "." + fraction,
  };
}

/** 7847350 -> "7,847.350". With signed: true, adds "+" or "−" in front. */
// 7847350 becomes "7,847.350"
export function formatMillimes(millimes, { signed = false } = {}) {
  // Get the parts
  const { negative, whole, fraction } = splitMillimes(millimes);
  // Join them
  const text = whole + fraction;
  // Negative: add a minus sign
  if (negative) return "− " + text;
  // signed option: add a plus sign
  if (signed && millimes > 0) return "+ " + text;
  // Return the text
  return text;
}

/** 7847350 -> "7,847.350 TND" */
// 7847350 becomes "7,847.350 TND"
export function formatTnd(millimes, options) {
  // Add " TND"
  return formatMillimes(millimes, options) + " TND";
}

/**
 * Converts text typed by a user (in dinars) to integer millimes.
 * Accepts "12", "12.5", "12,5", "1,250.500". Returns null if the text is not a
 * valid non-negative amount with at most 3 decimals.
 */
// Turns typed text like "12,5" into millimes (or null)
export function parseTndToMillimes(input) {
  // Not text: invalid
  if (typeof input !== "string") return null;
  // Remove spaces and a final "TND"
  let text = input.replace(/[\s  ]/g, "").replace(/TND$/i, "");
  // Empty: invalid
  if (text === "") return null;
  // Has a dot?
  if (text.includes(".")) {
    // Then commas are thousand separators: remove them
    text = text.replace(/,/g, "");
  // No dot
  } else {
    // Then a comma is the decimal sign: make it a dot
    text = text.replace(",", ".");
  }
  // Must be digits with at most 3 decimals
  if (!/^\d+(\.\d{1,3})?$/.test(text)) return null;
  // Split dinars and decimals
  const [whole, decimals = ""] = text.split(".");
  // dinars x 1000 + decimals padded to 3 digits
  return Number(whole) * MILLIMES_PER_TND + Number(decimals.padEnd(3, "0"));
}
