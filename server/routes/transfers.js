// The ACID transfer engine, now on a real MongoDB multi-document transaction.
//
//   Atomicity  : debit, credit and both ledger entries are written in one transaction. Any error
//                (including the "simulate a crash" switch) aborts it and MongoDB undoes everything.
//   Consistency: the debit is a conditional write { balance: { $gte: amount } }: a balance can never go negative.
//   Isolation  : both accounts are written first ("lock" step). A concurrent transfer on the same
//                account hits a write conflict and is retried by MongoDB on the up-to-date balance.
//   Durability : committed with writeConcern "majority"; ledger entries are never edited.
//
// The amount and the balances are always taken from the server, never from the browser.
// Express: the web framework used to create routes
import express from "express";
// inTransaction runs code as one ACID transaction; collections gives access to the MongoDB tables
import { inTransaction, collections } from "../db.js";
// ApiError: an error with a code and an HTTP status
import { ApiError } from "../errors.js";
// Helpers that stop the same transfer from running twice
import { claim, previousResponse, remember } from "../idempotency.js";
// audit writes an event in the security log
import { audit } from "../security/audit.js";
// moneyLimiter: at most 30 money operations per minute per IP
import { moneyLimiter } from "../security/rateLimits.js";
// newId creates ids like "trf_..."; nextSeq gives an order number for ledger entries
import { newId, nextSeq } from "../security/tokens.js";
// v contains all the input checks (ids, amounts, text...)
import * as v from "../validate.js";
// formatTnd turns millimes into text like "50.000 TND"
import { formatTnd } from "../../src/utils/money.js";
// findOwnedAccount finds an account only if it belongs to the user
import { findOwnedAccount } from "./accounts.js";

// Builds the router for /api/transfers (used in app.js)
export function transferRoutes() {
  // Creates an empty router
  const router = express.Router();

  // POST /api/transfers: rate limit first, then this function
  router.post("/", moneyLimiter, async (req, res) => {
    // Was this exact request already done? (same Idempotency-Key)
    const replay = await previousResponse(req);
    // Yes: send back the saved answer and do not move the money again
    if (replay) return res.status(201).json(replay);

    // 1. Input checks: they fail before any transaction starts.
    // Accept only these 5 fields from the browser, refuse any other
    const body = v.onlyFields(req.body, ["fromAccountId", "toAccountId", "amount", "description", "simulateFailure"]);
    // Error to use when an account id is not valid
    const notFound = { prefix: "acc", code: "ACCOUNT_NOT_FOUND", message: "This account does not exist." };
    // Check the source account id format
    const fromAccountId = v.id(body.fromAccountId, notFound);
    // Check the destination account id format
    const toAccountId = v.id(body.toAccountId, notFound);
    // Check the amount: a whole number of millimes greater than 0
    const amount = v.millimes(body.amount);
    // Check the optional note: at most 120 characters
    const note = v.text(body.description, { min: 0, max: 120, message: "The note can have at most 120 characters." });
    // Check the crash switch: must be true or false
    const simulateFailure = v.bool(body.simulateFailure);
    // Refuse a transfer to the same account
    if (fromAccountId === toAccountId) throw new ApiError("SAME_ACCOUNT", "Choose two different accounts.");
    // The logged-in user's id (set by requireAuth, never sent by the browser)
    const userId = req.user._id;

    // List of steps shown on the Transfer page (begin, lock, debit...)
    let steps = [];
    // Small helper that adds one step to the list
    const step = (key, title, detail, status) => steps.push({ key, title, detail, status });

    // Catch errors to attach the steps before sending the error
    try {
      // Start the MongoDB transaction: everything inside is all or nothing
      const result = await inTransaction(async (session) => {
        // Empty the step list (MongoDB may restart this function after a conflict)
        steps = []; // MongoDB may run this function again after a write conflict
        // Save the Idempotency-Key inside the transaction (a duplicate fails here)
        const key = await claim(req, session);

        // 2. BEGIN
        // Record the BEGIN step
        step("begin", "Start of the transaction", "Everything that follows is one single block.", "ok");
        // Load the source account (error if it is not the user's)
        const source = await findOwnedAccount(userId, fromAccountId, session);
        // Load the destination account (error if it is not the user's)
        const target = await findOwnedAccount(userId, toAccountId, session);
        // A closed account cannot send or receive money
        if (source.status === "closed" || target.status === "closed") {
          // Stop with an error: the transaction is rolled back
          throw new ApiError("ACCOUNT_CLOSED", "A closed account cannot send or receive money.");
        }

        // 3. LOCK: writing to both accounts takes MongoDB's write lock on them until commit.
        // Write on both accounts now so a parallel transfer gets a conflict
        await collections.accounts.updateMany(
          // Filter: the two accounts, and only if they belong to this user
          { _id: { $in: [source._id, target._id] }, userId },
          // Set a lockedAt date (the write itself is what locks)
          { $set: { lockedAt: new Date() } },
          // Run this write inside the transaction
          { session }
        );
        // Record the LOCK step
        step("lock", "Both accounts are locked", "No other transfer can change them meanwhile.", "ok");

        // 4. DEBIT, only if the up-to-date balance is enough.
        // Take the money out of the source account, in one atomic write
        const debited = await collections.accounts.findOneAndUpdate(
          // Only if the account is the user's, active, and has enough money ($gte)
          { _id: source._id, userId, status: "active", balance: { $gte: amount } },
          // Subtract the amount from the balance
          { $inc: { balance: -amount } },
          // Inside the transaction; return the account after the change
          { session, returnDocument: "after" }
        );
        // No account matched: the balance was too low
        if (!debited) {
          // Read the current balance to show it in the message
          const fresh = await collections.accounts.findOne({ _id: source._id }, { session });
          // Record the failed DEBIT step
          step("debit", "Debit " + source.name, "Balance too low: " + formatTnd(fresh.balance) + " available.", "failed");
          // Record the ROLLBACK step
          step("rollback", "Rollback", "Nothing was changed.", "rolledback");
          // Throw the error: MongoDB cancels the whole transaction
          throw new ApiError("INSUFFICIENT_FUNDS", "Insufficient balance: " + formatTnd(fresh.balance) + " available.");
        }
        // One date shared by the debit and the credit
        const when = new Date();
        // One transfer id that links the debit and the credit
        const transferId = newId("trf");
        // Add the debit line to the ledger (history)
        await collections.transactions.insertOne(
          {
            // New id for this ledger line
            _id: newId("txn"),
            // Owner of the line
            userId,
            // The account that loses the money
            accountId: source._id,
            // Money goes out
            type: "debit",
            // How much, in millimes
            amount,
            // Transfers use the neutral Transfer category
            categoryId: "cat_transfer",
            // The user's note, or a default text
            description: note || "Transfer to " + target.name,
            // When it happened
            date: when,
            // Link to the matching credit line
            transferId,
            // The balance right after this debit
            balanceAfter: debited.balance,
            // Order number to sort lines written at the same time
            seq: nextSeq(),
          },
          // Inside the transaction
          { session }
        );
        // Record the successful DEBIT step
        step("debit", "Debit " + source.name, "− " + formatTnd(amount), "ok");

        // 5. The "simulate a crash" switch: abort between debit and credit. MongoDB rolls the debit back.
        // Demo switch: crash after the debit, before the credit
        if (simulateFailure) {
          // Record the failed CREDIT step
          step("credit", "Crash before the credit", target.name + " was never credited.", "failed");
          // Record the ROLLBACK step
          step("rollback", "Rollback", "The debit is undone: no balance changes.", "rolledback");
          // Throw: MongoDB undoes the debit, no balance changes
          throw new ApiError("TRANSFER_FAILED", "The transfer failed before the credit and was rolled back. No balance changed.");
        }

        // 6. CREDIT
        // Add the money to the destination account
        const credited = await collections.accounts.findOneAndUpdate(
          // Only if it belongs to the user and is active
          { _id: target._id, userId, status: "active" },
          // Add the amount to the balance
          { $inc: { balance: amount } },
          // Inside the transaction; return the account after the change
          { session, returnDocument: "after" }
        );
        // Add the credit line to the ledger
        await collections.transactions.insertOne(
          {
            // New id for this ledger line
            _id: newId("txn"),
            // Owner of the line
            userId,
            // The account that receives the money
            accountId: target._id,
            // Money comes in
            type: "credit",
            // How much, in millimes
            amount,
            // Neutral Transfer category
            categoryId: "cat_transfer",
            // The user's note, or a default text
            description: note || "Transfer from " + source.name,
            // Same date as the debit
            date: when,
            // Same transfer id as the debit
            transferId,
            // The balance right after this credit
            balanceAfter: credited.balance,
            // Order number for sorting
            seq: nextSeq(),
          },
          // Inside the transaction
          { session }
        );
        // Record the successful CREDIT step
        step("credit", "Credit " + target.name, "+ " + formatTnd(amount), "ok");

        // 7. COMMIT happens when this function returns.
        // Record the COMMIT step
        step("commit", "Commit", "Debit and credit are saved together.", "ok");
        // The answer sent back to the browser
        const response = {
          // Id of this transfer
          transferId,
          // Amount moved
          amount,
          // All the steps, for the Transfer page
          steps,
          // Source account and its new balance
          from: { _id: source._id, name: source.name, balance: debited.balance },
          // Destination account and its new balance
          to: { _id: target._id, name: target.name, balance: credited.balance },
        };
        // Save the answer with the Idempotency-Key (for duplicate requests)
        await remember(key, response, session);
        // Returning ends the function: MongoDB commits everything at once
        return response;
      });
      // Write the successful transfer in the security log
      await audit(req, "transfer_committed", { details: { transferId: result.transferId, amount } });
      // Send 201 Created with the result
      res.status(201).json(result);
    // Something failed: the transaction was already rolled back
    } catch (err) {
      // The journal goes back to the page, so it can show where the transfer stopped.
      // Attach the steps to the error so the page shows where it stopped
      if (err instanceof ApiError && steps.length) err.extra = { ...err.extra, steps };
      // Pass the error on: the error handler sends it as JSON
      throw err;
    }
  });

  // Give the router to app.js
  return router;
}
