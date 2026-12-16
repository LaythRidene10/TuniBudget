// useState hook
import { useState } from "react";
// Date helpers
import { formatDay, formatDayYear, startOfDay } from "../utils/dates.js";
// Formats millimes as TND
import { formatTnd } from "../utils/money.js";

// Width of the drawing
const WIDTH = 640;
// Height of the drawing
const HEIGHT = 110;
// Space at the top
const TOP = 10;
// Space at the bottom
const BOTTOM = 6;

// Hand-drawn SVG line chart, made to sit on the green hero panel (white line, yellow marker).
// Balance curve drawn by hand in SVG (no chart library)
export default function BalanceChart({ points }) {
  // Index of the point under the mouse (null = none)
  const [hover, setHover] = useState(null);

  // Just the balances
  const balances = points.map((p) => p.balance);
  // Lowest balance
  const min = Math.min(...balances);
  // Highest balance
  const max = Math.max(...balances);
  // Range (1 if flat, to avoid dividing by 0)
  const span = max - min || 1;
  // Index of the last point
  const last = points.length - 1;
  // x position of point i
  const x = (i) => (last === 0 ? WIDTH : (i / last) * WIDTH);
  // y position of a balance (higher balance = higher on screen)
  const y = (value) => TOP + (1 - (value - min) / span) * (HEIGHT - TOP - BOTTOM);

  // SVG path of the line: M first point, then L to each point
  const line = points.map((p, i) => (i === 0 ? "M" : "L") + x(i).toFixed(1) + " " + y(p.balance).toFixed(1)).join(" ");
  // Same path closed at the bottom, for the filled area
  const area = line + " L" + WIDTH + " " + HEIGHT + " L0 " + HEIGHT + " Z";

  // Axis labels: the first day, the start of each month, and today.
  // Labels under the chart: first the start date
  const labels = [{ i: 0, text: formatDay(startOfDay(points[0].date)), align: "start" }];
  // For each point
  points.forEach((p, i) => {
    // First day of a month, not too close to the edges?
    if (i > last * 0.1 && i < last * 0.92 && p.date.endsWith("-01")) {
      // Add the month name
      labels.push({ i, text: startOfDay(p.date).toLocaleDateString("en-US", { month: "short" }) });
    }
  });
  // Last label: Today
  labels.push({ i: last, text: "Today", align: "end" });

  // Finds the point under the mouse
  function moveTo(clientX, rect) {
    // Mouse position as a fraction of the width
    const fraction = (clientX - rect.left) / rect.width;
    // Nearest point index
    setHover(Math.min(last, Math.max(0, Math.round(fraction * last))));
  }

  // Keyboard control of the chart
  function onKeyDown(event) {
    // Left arrow: previous point
    if (event.key === "ArrowLeft") setHover(Math.max(0, (hover === null ? last : hover) - 1));
    // Right arrow: next point
    if (event.key === "ArrowRight") setHover(Math.min(last, (hover === null ? last : hover) + 1));
    // Escape: hide the tooltip
    if (event.key === "Escape") setHover(null);
  }

  // Point to highlight (hovered or the last one)
  const active = hover === null ? last : hover;
  // Its data
  const activePoint = points[active];
  // Text for screen readers
  const summary =
    "Balance over the last " + points.length + " days, from " + formatTnd(points[0].balance) + " to " + formatTnd(points[last].balance) + ". Use the left and right arrow keys to read each day.";

  // What is shown
  return (
    // Chart box
    <div className="chart">
      {/* Show a tooltip while hovering */}
      {hover !== null && (
        // Tooltip placed above the point
        <div className="chart__tooltip" style={{ left: Math.min(88, Math.max(12, (x(hover) / WIDTH) * 100)) + "%" }}>
          {/* Balance */}
          <strong className="num">{formatTnd(activePoint.balance)}</strong>
          {/* Date */}
          <span className="muted">{formatDayYear(startOfDay(activePoint.date))}</span>
        </div>
      )}
      {/* The SVG drawing */}
      <svg
        // CSS class
        className="chart__svg"
        // Drawing area
        viewBox={"0 0 " + WIDTH + " " + HEIGHT}
        // Seen as an image by screen readers
        role="img"
        // Its description
        aria-label={summary}
        // Can get keyboard focus
        tabIndex={0}
        // Mouse move: find the point
        onPointerMove={(e) => moveTo(e.clientX, e.currentTarget.getBoundingClientRect())}
        // Mouse out: hide the tooltip
        onPointerLeave={() => setHover(null)}
        // Keyboard control
        onKeyDown={onKeyDown}
        // Focus: highlight the last point
        onFocus={() => setHover(last)}
        // Blur: hide the tooltip
        onBlur={() => setHover(null)}
      >
        {/* Filled area under the line */}
        <path d={area} fill="#ffffff" fillOpacity="0.12" />
        {/* The line */}
        <path d={line} fill="none" stroke="#ffffff" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {/* Vertical guide line while hovering */}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={HEIGHT} stroke="#ffffff" strokeOpacity="0.4" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
        {/* Dot on the active point */}
        <circle cx={x(active)} cy={y(activePoint.balance)} r="6" fill="#fbf38c" stroke="#173b2c" strokeWidth="2.5" />
      </svg>
      {/* Labels under the chart */}
      <div className="chart__axis" aria-hidden="true">
        {/* One per label */}
        {labels.map((label) => (
          // The label
          <span
            // Key for React
            key={label.i}
            // Position:
            style={
              // Last label?
              label.align === "end"
                // Stick to the right
                ? { right: 0, transform: "none" }
                // First label?
                : label.align === "start"
                  // Stick to the left
                  ? { left: 0, transform: "none" }
                  // Others: under their point
                  : { left: (x(label.i) / WIDTH) * 100 + "%" }
            }
          >
            {/* Label text */}
            {label.text}
          </span>
        ))}
      </div>
    </div>
  );
}
