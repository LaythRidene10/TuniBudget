// Formats millimes
import { formatMillimes } from "../utils/money.js";

/** Ranked horizontal bars: one hue, the length carries the amount. */
// Shows spending per category as horizontal bars
export default function CategoryBars({ items }) {
  // Biggest total (at least 1, to avoid dividing by 0)
  const max = Math.max(...items.map((i) => i.total), 1);
  // What is shown
  return (
    // List of bars
    <ul className="bars">
      {/* One row per category */}
      {items.map((item) => (
        // Row (key helps React track items)
        <li key={item.categoryId} className="bars__row">
          {/* Category name */}
          <span>{item.name}</span>
          {/* Grey track */}
          <span className="bars__track">
            {/* Filled part, relative to the biggest */}
            <span className="bars__fill" style={{ width: (item.total / max) * 100 + "%" }} />
          </span>
          {/* Amount */}
          <span className="bars__value num">{formatMillimes(item.total)}</span>
        </li>
      ))}
    </ul>
  );
}
