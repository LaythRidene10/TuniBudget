// SVG icons
import Icon from "./Icon.jsx";

// Icon for each step status
const MARKERS = { ok: "check", failed: "cross", rolledback: "undo" };

/**
 * The journal of a transfer. A step without a status is still pending (preview).
 * status: "ok" | "failed" | "rolledback"
 */
// Shows the transfer journal (begin, lock, debit...)
export default function TransferSteps({ steps, compact = false }) {
  // What is shown
  return (
    // Numbered list (smaller if compact)
    <ol className={"journal" + (compact ? " journal--compact" : "")}>
      {/* One item per step */}
      {steps.map((step) => (
        // The step
        <li key={step.key} className="journal__item">
          {/* Left side: marker and line */}
          <div className="journal__rail">
            {/* Circle colored by status */}
            <span className={"journal__marker" + (step.status ? " journal__marker--" + step.status : "")}>
              {/* Check, cross or undo icon */}
              {step.status && <Icon name={MARKERS[step.status]} size={14} />}
            </span>
            {/* Line to the next step */}
            <span className="journal__line" />
          </div>
          {/* Right side: text */}
          <div className="journal__body">
            {/* Step title (grey if not done yet) */}
            <p className={"journal__title" + (step.status ? "" : " journal__title--pending")}>{step.title}</p>
            {/* Step detail */}
            <p className="muted small num">{step.detail}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
