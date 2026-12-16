// SVG icons
import Icon from "./Icon.jsx";

/** Status of a budget. Always an icon and a text, never colour alone. */
// Shows the budget status with an icon and text (never color alone)
export default function BudgetStatus({ status, percent }) {
  // Budget exceeded
  if (status === "exceeded") {
    // Show:
    return (
      // Red badge
      <span className="badge badge--exceeded">
        {/* Warning icon */}
        <Icon name="warning" size={14} />
        Exceeded, {percent} %
      </span>
    );
  }
  // Near the limit
  if (status === "near") {
    // Show:
    return (
      // Orange badge
      <span className="badge badge--near">
        {/* Clock icon */}
        <Icon name="clock" size={14} />
        Near the limit, {percent} %
      </span>
    );
  }
  // Ok: just the percent
  return <span className="muted small num">{percent} %</span>;
}
