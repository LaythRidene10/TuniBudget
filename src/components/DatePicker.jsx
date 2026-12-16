// The two allowed hooks
import { useEffect, useState } from "react";
// SVG icons
import Icon from "./Icon.jsx";

// A date field drawn in the app's own style (the browser's built-in calendar cannot be styled).
// value and onChange use the same "YYYY-MM-DD" text as <input type="date">, or "" for no date.

// Week days, Monday first
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
// Adds a 0 in front
const pad = (n) => String(n).padStart(2, "0");
// Date to "YYYY-MM-DD"
const keyOf = (date) => date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());

// "YYYY-MM-DD" to a Date (or null)
function dateOf(key) {
  // Empty: null
  if (!key) return null;
  // Split
  const [y, m, d] = key.split("-").map(Number);
  // Build the date
  return new Date(y, m - 1, d);
}

// Custom calendar to pick a date
export default function DatePicker({ id, value, onChange, labelledBy, invalid = false, placeholder = "Any date" }) {
  // The chosen date as a Date
  const selected = dateOf(value);
  // Today as "YYYY-MM-DD"
  const todayKey = keyOf(new Date());
  // Is the calendar open?
  const [open, setOpen] = useState(false);
  // Month shown in the calendar
  const [view, setView] = useState(() => {
    // Start from the chosen date or today
    const start = selected || new Date();
    // Year and month
    return { year: start.getFullYear(), month: start.getMonth() };
  });

  // Close on a click outside the picker, or on Escape.
  // While open: close on outside click or Escape
  useEffect(() => {
    // Closed: nothing to do
    if (!open) return undefined;
    // Click somewhere
    function onPointerDown(event) {
      // Outside this calendar: close it
      if (!event.target.closest || !event.target.closest('[data-datepicker="' + id + '"]')) setOpen(false);
    }
    // Key pressed
    function onKeyDown(event) {
      // Escape: close
      if (event.key === "Escape") setOpen(false);
    }
    // Listen to clicks on the page
    document.addEventListener("pointerdown", onPointerDown);
    // Listen to keys
    document.addEventListener("keydown", onKeyDown);
    // When closing or changing:
    return () => {
      // Stop listening to clicks
      document.removeEventListener("pointerdown", onPointerDown);
      // Stop listening to keys
      document.removeEventListener("keydown", onKeyDown);
    };
  // Run again when open or id changes
  }, [open, id]);

  // Opens or closes the calendar
  function toggle() {
    // Opening?
    if (!open) {
      // Start from the chosen date or today
      const start = selected || new Date();
      // Show that month
      setView({ year: start.getFullYear(), month: start.getMonth() });
    }
    // Switch open/closed
    setOpen(!open);
  }

  // Shows the previous or next month
  function moveMonth(delta) {
    // First day of the new month
    const d = new Date(view.year, view.month + delta, 1);
    // Save year and month
    setView({ year: d.getFullYear(), month: d.getMonth() });
  }

  // Picks a date
  function pick(key) {
    // Tell the parent
    onChange(key);
    // Close the calendar
    setOpen(false);
  }

  // 6 weeks of days, starting on the Monday on or before the 1st of the month.
  // First day of the shown month
  const first = new Date(view.year, view.month, 1);
  // How many days to skip before it (week starts Monday)
  const offset = (first.getDay() + 6) % 7;
  // 42 days = 6 weeks shown in the grid
  const days = Array.from({ length: 42 }, (_, i) => new Date(view.year, view.month, 1 - offset + i));
  // "December 2026"
  const monthTitle = first.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  // Chosen date as text (or empty)
  const shown = selected ? selected.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";

  // What is shown
  return (
    // Container (used to detect outside clicks)
    <div className="datepicker" data-datepicker={id}>
      {/* Button that opens the calendar */}
      <button
        // Not a submit button
        type="button"
        // Id used by the label
        id={id}
        // Red border if invalid
        className={"input datepicker__trigger" + (invalid ? " is-invalid" : "")}
        // It opens a dialog
        aria-haspopup="dialog"
        // Open or not
        aria-expanded={open}
        // Read with its label
        aria-labelledby={labelledBy + " " + id}
        // Invalid or not
        aria-invalid={invalid ? "true" : "false"}
        // Click: open/close
        onClick={toggle}
      >
        {/* Chosen date or placeholder */}
        <span className={shown ? "" : "datepicker__placeholder"}>{shown || placeholder}</span>
        {/* Calendar icon */}
        <span className="datepicker__icon" aria-hidden="true">
          <Icon name="calendar" size={15} />
        </span>
      </button>

      {/* Only when open */}
      {open && (
        // The calendar panel
        <div className="datepicker__panel" role="dialog" aria-label="Choose a date">
          {/* Header */}
          <div className="datepicker__head">
            {/* Previous month button */}
            <button type="button" className="datepicker__nav" onClick={() => moveMonth(-1)} aria-label="Previous month">
              {/* Left arrow */}
              <Icon name="chevronLeft" size={14} />
            </button>
            {/* Month title (announced when it changes) */}
            <span className="datepicker__title" aria-live="polite">
              {/* "December 2026" */}
              {monthTitle}
            </span>
            {/* Next month button */}
            <button type="button" className="datepicker__nav" onClick={() => moveMonth(1)} aria-label="Next month">
              {/* Right arrow */}
              <Icon name="chevronRight" size={14} />
            </button>
          </div>

          {/* Grid of days */}
          <div className="datepicker__grid" key={view.year + "-" + view.month}>
            {/* Week day names */}
            {WEEKDAYS.map((w) => (
              // One name
              <span key={w} className="datepicker__weekday" aria-hidden="true">
                {/* Mo, Tu... */}
                {w}
              </span>
            ))}
            {/* One button per day */}
            {days.map((day) => {
              // Day key
              const key = keyOf(day);
              // CSS classes
              const classes = ["datepicker__day"];
              // Day from another month: grey
              if (day.getMonth() !== view.month) classes.push("is-outside");
              // Today: highlighted
              if (key === todayKey) classes.push("is-today");
              // Chosen day: selected
              if (key === value) classes.push("is-selected");
              // The day button
              return (
                // Button
                <button
                  // Key for React
                  key={key}
                  // Not a submit button
                  type="button"
                  // Its classes
                  className={classes.join(" ")}
                  // Pressed if chosen
                  aria-pressed={key === value}
                  // Full date for screen readers
                  aria-label={day.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
                  // Click: pick this day
                  onClick={() => pick(key)}
                >
                  {/* Day number */}
                  {day.getDate()}
                </button>
              );
            })}
          </div>

          {/* Footer */}
          <div className="datepicker__foot">
            {/* Clear button: no date */}
            <button type="button" className="link-button" onClick={() => pick("")}>
              Clear
            </button>
            {/* Today button */}
            <button type="button" className="btn btn--small btn--primary" onClick={() => pick(todayKey)}>
              Today
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
