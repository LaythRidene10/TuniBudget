// SVG icons
import Icon from "./Icon.jsx";

/**
 * A small "this is a Premium feature" line with a button to the Premium page.
 * It only explains: the server enforces every limit (a hidden button is not a security check).
 */
// Box telling a free user that a feature is Premium
export default function PremiumHint({ children, goTo, compact = false }) {
  // What is shown
  return (
    // Paragraph (smaller if compact)
    <p className={"premium-hint" + (compact ? " premium-hint--compact" : "")}>
      {/* Lock icon */}
      <Icon name="lock" />
      {/* The message given by the parent */}
      <span>{children}</span>
      {/* Button that opens the plan page */}
      <button type="button" className="btn btn--small btn--primary" onClick={() => goTo("plan")}>
        Go Premium
      </button>
    </p>
  );
}

/** The gold "Premium" pill shown next to a Premium user's name. */
// Small gold Premium badge
export function PremiumBadge({ label = "Premium" }) {
  // Show the label
  return <span className="premium-badge">{label}</span>;
}
