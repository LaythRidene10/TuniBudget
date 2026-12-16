// Money helpers
import { formatMillimes, splitMillimes } from "../utils/money.js";

/** Large balance: the whole dinars are big, the millimes are lighter. */
// Shows a big amount, e.g. the total balance
export function BigMoney({ millimes, size = 38, unit = "TND" }) {
  // Split into sign, dinars and millimes
  const { negative, whole, fraction } = splitMillimes(millimes);
  // What is shown
  return (
    // Paragraph; the font size comes from a CSS variable
    <p className="big-money" style={{ "--money-size": size + "px" }}>
      {/* Dinars, with a minus sign if negative */}
      <span className="big-money__whole">{(negative ? "−" : "") + whole}</span>
      {/* Millimes ".350" */}
      <span className="big-money__fraction">{fraction}</span>
      {/* Unit (TND) if given */}
      {unit && <span className="big-money__unit">{unit}</span>}
    </p>
  );
}

/**
 * Amount of a ledger entry. Debits and credits always carry a sign (colour is not the
 * only signal). With neutral: true (transfers between own accounts) there is no sign.
 */
// Shows a signed amount: green + for credit, red - for debit
export function Amount({ millimes, type, neutral = false }) {
  // Neutral: no sign, no color
  if (neutral) return <span className="num neutral">{formatMillimes(millimes)}</span>;
  // Is it money coming in?
  const credit = type === "credit";
  // What is shown
  return (
    // Green (pos) or red (neg) class
    <span className={"num " + (credit ? "pos" : "neg")}>
      {/* Amount with + or - sign */}
      {formatMillimes(credit ? millimes : -millimes, { signed: true })}
    </span>
  );
}
