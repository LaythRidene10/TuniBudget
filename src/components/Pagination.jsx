// SVG icons
import Icon from "./Icon.jsx";

// Which page numbers to show
function pageNumbers(page, totalPages) {
  // 7 pages or less: show them all
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  // Otherwise 5 pages around the current one
  const start = Math.min(Math.max(page - 2, 1), totalPages - 4);
  // The 5 numbers
  return Array.from({ length: 5 }, (_, i) => start + i);
}

// Previous / numbers / Next buttons under a list
export default function Pagination({ page, totalPages, total, limit, onChange }) {
  // Number of the first row shown
  const first = total === 0 ? 0 : (page - 1) * limit + 1;
  // Number of the last row shown
  const last = Math.min(page * limit, total);
  // What is shown
  return (
    // Navigation area
    <nav className="pagination" aria-label="Pagination">
      {/* Text */}
      <p className="muted small">
        {/* "11 to 20 of 57" */}
        {first} to {last} of {total}
      </p>
      {/* Buttons */}
      <div className="pagination__pages">
        {/* Previous button (disabled on page 1) */}
        <button type="button" className="btn btn--small" disabled={page <= 1} onClick={() => onChange(page - 1)}>
          {/* Left arrow */}
          <Icon name="chevronLeft" size={14} />
          Previous
        </button>
        {/* One button per page number */}
        {pageNumbers(page, totalPages).map((n) => (
          // Page button
          <button
            // Key for React
            key={n}
            // Not a submit button
            type="button"
            // Highlight the current page
            className={"btn btn--small pagination__page" + (n === page ? " btn--primary" : "")}
            // Tell screen readers it is the current page
            aria-current={n === page ? "page" : undefined}
            // Text for screen readers
            aria-label={"Page " + n}
            // Go to this page
            onClick={() => onChange(n)}
          >
            {/* The number */}
            {n}
          </button>
        ))}
        {/* Next button (disabled on the last page) */}
        <button type="button" className="btn btn--small" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
          Next
          {/* Right arrow */}
          <Icon name="chevronRight" size={14} />
        </button>
      </div>
    </nav>
  );
}
