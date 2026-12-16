/** Progress bar of a budget. The fill is capped at 100 %. */
// A progress bar (e.g. budget used)
export default function Meter({ percent, status = "ok", label }) {
  // Keep the percent between 0 and 100
  const width = Math.min(Math.max(percent, 0), 100);
  // What is shown
  return (
    // Bar with a color for its status, and a text for screen readers
    <div className={"meter" + (status === "ok" ? "" : " meter--" + status)} role="img" aria-label={label || percent + " % used"}>
      {/* Filled part, as wide as the percent */}
      <div className="meter__fill" style={{ width: width + "%" }} />
    </div>
  );
}
