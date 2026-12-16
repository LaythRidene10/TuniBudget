// useEffect hook
import { useEffect } from "react";
// SVG icons
import Icon from "./Icon.jsx";

/** A short message in the corner. It closes itself after 5 seconds. */
// Popup message that closes by itself
export default function Toast({ toast, onClose }) {
  // Run when the message changes
  useEffect(() => {
    // No message: nothing to do
    if (!toast) return undefined;
    // Close it after 5 seconds
    const timer = setTimeout(onClose, 5000);
    // Cancel the timer if it changes
    return () => clearTimeout(timer);
  // Run again for each new message
  }, [toast]);

  // No message: show nothing
  if (!toast) return null;
  // Is it an error?
  const isError = toast.type === "error";
  // What is shown
  return (
    // Box; red for errors; read by screen readers
    <div className={"toast" + (isError ? " toast--error" : "")} role={isError ? "alert" : "status"}>
      {/* Warning or check icon */}
      <Icon name={isError ? "warning" : "check"} size={18} />
      {/* The message */}
      <span>{toast.message}</span>
      {/* Close button */}
      <button type="button" className="toast__close" onClick={onClose} aria-label="Close message">
        {/* Cross icon */}
        <Icon name="cross" size={16} />
      </button>
    </div>
  );
}
