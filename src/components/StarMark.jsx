// The eight-point star (khatem) used by the logo and the zellige pattern.
// SVG path of the 8-point zellige star
const STAR =
  "M50 28 L39.09 32.59 L43.56 43.56 L32.59 39.09 L28 50 L23.41 39.09 L12.44 43.56 L16.91 32.59 L6 28 L16.91 23.41 L12.44 12.44 L23.41 16.91 L28 6 L32.59 16.91 L43.56 12.44 L39.09 23.41 Z";

// One gold star (logo)
export function StarMark({ size = 30, color = "#e2c36c", dot = "#0b0d0c" }) {
  // What is shown
  return (
    // SVG of the given size
    <svg width={size} height={size} viewBox="0 0 56 56" aria-hidden="true">
      {/* The star */}
      <path d={STAR} fill={color} />
      {/* The dot in the middle */}
      <circle cx="28" cy="28" r="6" fill={dot} />
    </svg>
  );
}

/** A tiled background of outlined stars, drawn behind the content of a dark panel. */
// Background made of repeated stars
export function StarPattern({ id, opacity = 0.08 }) {
  // What is shown
  return (
    // SVG that covers its parent
    <svg
      // Hidden from screen readers
      aria-hidden="true"
      // Fill the whole parent
      style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%" }}
    >
      {/* Definitions */}
      <defs>
        {/* A pattern repeated every 56 px */}
        <pattern id={id} width="56" height="56" patternUnits="userSpaceOnUse">
          {/* White star outline */}
          <path d={STAR} fill="none" stroke="#ffffff" strokeOpacity={opacity} strokeWidth="1" />
        </pattern>
      </defs>
      {/* Rectangle filled with the pattern */}
      <rect width="100%" height="100%" fill={"url(#" + id + ")"} />
    </svg>
  );
}
