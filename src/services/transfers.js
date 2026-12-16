// Transfers run on the server as one MongoDB transaction (see server/routes/transfers.js).
// The server sends back the journal of steps (begin, lock, debit, credit, commit or rollback),
// also when the transfer fails, so the Transfer page can show where it stopped.
// The function that calls the API
import { request } from "./api.js";
// Formats millimes as TND text
import { formatTnd } from "../utils/money.js";

/** The five steps of a transfer, with their titles. Used for the "what will happen" preview. */
// Builds the 5 steps shown before a transfer (preview)
export function planTransferSteps({ fromName, toName, amount, simulateFailure }) {
  // Amount as text
  const money = formatTnd(amount);
  // The list of steps
  return [
    // Step 1: begin
    { key: "begin", title: "Start of the transaction", detail: "Everything that follows is one single block." },
    // Step 2: lock
    { key: "lock", title: "Both accounts are locked", detail: "No other transfer can change them meanwhile." },
    // Step 3: debit
    { key: "debit", title: "Debit " + fromName, detail: "− " + money },
    // Step 4 depends on the crash switch:
    simulateFailure
      // crash before the credit
      ? { key: "credit", title: "Crash before the credit", detail: toName + " was never credited." }
      // or credit
      : { key: "credit", title: "Credit " + toName, detail: "+ " + money },
    // Step 5 depends on the crash switch:
    simulateFailure
      // rollback
      ? { key: "rollback", title: "Rollback", detail: "The debit is undone: no balance changes." }
      // or commit
      : { key: "commit", title: "Commit", detail: "Debit and credit are saved together." },
  ];
}

// Sends a transfer to the server
export function transfer({ fromAccountId, toAccountId, amount, description = "", simulateFailure = false }) {
  // POST /api/transfers
  return request("POST", "/transfers", {
    // Accounts, amount, note and crash switch
    body: { fromAccountId, toAccountId, amount, description: String(description || ""), simulateFailure: Boolean(simulateFailure) },
    // Add an Idempotency-Key (no double transfer)
    idempotent: true,
  });
}
