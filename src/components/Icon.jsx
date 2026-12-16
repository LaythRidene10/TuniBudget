// Small inline SVG icons (no icon library). Always decorative: the text next to them carries the meaning.
// Drawing of each icon (inline SVG, no icon library)
const SHAPES = {
  // Check mark
  check: <path d="M3 8.5 L6.5 12 L13 4.5" />,
  // Cross
  cross: <path d="M4 4 L12 12 M12 4 L4 12" />,
  // Undo arrow
  undo: <path d="M5 3 L2.5 6 L5 9 M3 6 H9.5 A3.5 3.5 0 0 1 9.5 13 H6" />,
  // Warning triangle
  warning: (
    <>
      {/* Triangle */}
      <path d="M8 1.8 L15 14 H1 Z" />
      {/* Exclamation mark */}
      <path d="M8 6.5 V9.5 M8 11.8 V12" />
    </>
  ),
  // Clock
  clock: (
    <>
      {/* Circle */}
      <circle cx="8" cy="8" r="6.2" />
      {/* Hands */}
      <path d="M8 4.5 V8.4 L10.4 9.8" />
    </>
  ),
  // Lock
  lock: (
    <>
      {/* Body */}
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
      {/* Shackle */}
      <path d="M5.5 7 V5 a2.5 2.5 0 0 1 5 0 V7" />
    </>
  ),
  // Info
  info: (
    <>
      {/* Circle */}
      <circle cx="8" cy="8" r="6.2" />
      {/* i letter */}
      <path d="M8 7.2 V11 M8 4.8 V5" />
    </>
  ),
  // Calendar
  calendar: (
    <>
      {/* Page */}
      <rect x="2.5" y="3.5" width="11" height="10" rx="2" />
      {/* Top line and rings */}
      <path d="M2.5 7 H13.5 M5.5 2 V5 M10.5 2 V5" />
    </>
  ),
  // Left arrow
  chevronLeft: <path d="M10 3 L5 8 L10 13" />,
  // Right arrow
  chevronRight: <path d="M6 3 L11 8 L6 13" />,
};

// Shows one icon by name
export default function Icon({ name, size = 16 }) {
  // What is shown
  return (
    // SVG element
    <svg
      // CSS class
      className="icon"
      // Width
      width={size}
      // Height
      height={size}
      // Drawing area
      viewBox="0 0 16 16"
      // Hidden from screen readers
      aria-hidden="true"
      // No fill
      fill="none"
      // Same color as the text
      stroke="currentColor"
      // Line thickness
      strokeWidth="1.8"
      // Round line ends
      strokeLinecap="round"
      // Round corners
      strokeLinejoin="round"
    >
      {/* The shapes of this icon */}
      {SHAPES[name]}
    </svg>
  );
}
