// SVG icons
import Icon from "./Icon.jsx";

// Loading message with a spinner
export function Loading({ label = "Loading" }) {
  // What is shown
  return (
    // Centered box, read by screen readers
    <div className="state state--center" role="status">
      {/* Spinning circle */}
      <span className="spinner" aria-hidden="true" />
      {/* Text, e.g. "Loading…" */}
      <p>{label}…</p>
    </div>
  );
}

// Error message with an optional retry button
export function ErrorState({ message, onRetry }) {
  // What is shown
  return (
    // Centered box, read as an alert
    <div className="state state--center" role="alert">
      {/* Warning icon */}
      <Icon name="warning" size={24} />
      {/* Title */}
      <p className="state__title">Something went wrong</p>
      {/* The error message */}
      <p>{message}</p>
      {/* Retry button only if a retry function is given */}
      {onRetry && (
        // The button
        <button type="button" className="btn btn--small" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

// Message when a list is empty
export function EmptyState({ title, children }) {
  // What is shown
  return (
    // Box
    <div className="state">
      {/* Title */}
      <p className="state__title">{title}</p>
      {/* Extra text if given */}
      {children && <p>{children}</p>}
    </div>
  );
}
