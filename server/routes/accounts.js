// Accounts of the logged-in user. Every query is filtered by req.user._id, so nobody can read or
// change another user's account by guessing its id.
// Express: the web framework used to create routes
import express from "express";
// collections = MongoDB tables; inTransaction = all-or-nothing block
import { collections, inTransaction } from "../db.js";
// ApiError: an error with a code and an HTTP status
import { ApiError } from "../errors.js";
// moneyLimiter: at most 30 money operations per minute per IP
import { moneyLimiter } from "../security/rateLimits.js";
// newId creates ids like "acc_..."; nextSeq gives an order number
import { newId, nextSeq } from "../security/tokens.js";
// v contains all the input checks
import * as v from "../validate.js";
// perksOf tells what the user's plan allows
import { perksOf } from "../plans.js";

// The allowed account types
const ACCOUNT_TYPES = ["checking", "savings", "cash"];
// Rule for account names: 2 to 40 characters
const nameRule = { min: 2, max: 40, message: "The account name needs 2 to 40 characters." };

// Chooses which account fields are sent to the browser
export function publicAccount(account, lastMovementAt = null) {
  // Return a clean object
  return {
    // Account id
    _id: account._id,
    // Account name
    name: account.name,
    // checking, savings or cash
    type: account.type,
    // Balance when the account was opened
    openingBalance: account.openingBalance,
    // Current balance in millimes
    balance: account.balance,
    // Always TND
    currency: account.currency,
    // active or closed
    status: account.status,
    // When it was closed (or null)
    closedAt: account.closedAt,
    // Date of the last movement on this account
    lastMovementAt,
  };
}

// Finds an account only if it belongs to this user
export async function findOwnedAccount(userId, accountId, session) {
  // Search by account id AND user id (optionally inside a transaction)
  const account = await collections.accounts.findOne({ _id: accountId, userId }, { session });
  // Not found or not the user's: 404 error
  if (!account) throw new ApiError("ACCOUNT_NOT_FOUND", "This account does not exist.");
  // Return the account
  return account;
}

// Builds the router for /api/accounts (used in app.js)
export function accountRoutes() {
  // Creates an empty router
  const router = express.Router();

  // GET /api/accounts: list my accounts
  router.get("/", async (req, res) => {
    // The logged-in user's id
    const userId = req.user._id;
    // All accounts of this user
    const accounts = await collections.accounts.find({ userId }).toArray();
    // Ask MongoDB for the date of the last movement per account
    const last = await collections.transactions
      // Keep my movements, group them by account, take the latest date
      .aggregate([{ $match: { userId } }, { $group: { _id: "$accountId", lastMovementAt: { $max: "$date" } } }])
      // Get the result as an array
      .toArray();
    // Turn the result into { accountId: date }
    const lastById = Object.fromEntries(last.map((row) => [row._id, row.lastMovementAt]));
    // Build the final list
    const list = accounts
      // Clean each account and add its last movement date
      .map((a) => publicAccount(a, lastById[a._id] || null))
      // Active accounts first, closed ones last
      .sort((a, b) => (a.status === b.status ? 0 : a.status === "active" ? -1 : 1));
    // Send the list as JSON
    res.json(list);
  });

  // POST /api/accounts: open a new account
  router.post("/", moneyLimiter, async (req, res) => {
    // Accept only these 3 fields
    const body = v.onlyFields(req.body, ["name", "type", "initialDeposit"]);
    // Check the name
    const name = v.text(body.name, nameRule);
    // Check the type is checking, savings or cash
    const type = v.oneOf(body.type, ACCOUNT_TYPES, "Choose an account type.");
    // Initial deposit:
    const initialDeposit =
      // 0 if not given, otherwise a whole number of millimes (0 or more)
      body.initialDeposit === undefined ? 0 : v.millimes(body.initialDeposit, { min: 0, message: "The initial deposit must be 0 or more." });
    // The logged-in user's id
    const userId = req.user._id;

    // Count the user's open accounts
    const open = await collections.accounts.countDocuments({ userId, status: "active" });
    // Maximum allowed by the plan (3 free, 100 Premium)
    const max = perksOf(req.user).maxOpenAccounts;
    // Limit reached?
    if (open >= max) {
      // Free plan: ask to go Premium (403 PLAN_LIMIT)
      throw max < 100
        // Error message for the free plan
        ? new ApiError("PLAN_LIMIT", `The free plan allows ${max} open accounts. Go Premium for unlimited accounts.`, { feature: "maxOpenAccounts" })
        // Premium: simple error about the maximum
        : new ApiError("VALIDATION_ERROR", `You can have at most ${max} open accounts.`);
    }

    // Create the account and its deposit as one transaction
    const account = await inTransaction(async (session) => {
      // Current date
      const now = new Date();
      // The new account document
      const doc = {
        // New id like "acc_..."
        _id: newId("acc"),
        // Owner
        userId,
        // Name typed by the user
        name,
        // Type chosen by the user
        type,
        // Opening balance is 0
        openingBalance: 0,
        // Starts with the initial deposit
        balance: initialDeposit,
        // Currency
        currency: "TND",
        // Open
        status: "active",
        // Not closed
        closedAt: null,
        // Creation date
        createdAt: now,
      };
      // Save the account in MongoDB
      await collections.accounts.insertOne(doc, { session });
      // If there is a deposit, record it in the ledger
      if (initialDeposit > 0) {
        // Add a ledger line
        await collections.transactions.insertOne(
          {
            // New id for this ledger line
            _id: newId("txn"),
            // Owner
            userId,
            // The new account
            accountId: doc._id,
            // Money comes in
            type: "credit",
            // The deposit amount
            amount: initialDeposit,
            // Category: other income
            categoryId: "cat_other_income",
            // Description shown in the history
            description: "Initial deposit",
            // Date
            date: now,
            // Not a transfer
            transferId: null,
            // Balance after this line
            balanceAfter: initialDeposit,
            // Order number for sorting
            seq: nextSeq(),
          },
          // Inside the transaction
          { session }
        );
      }
      // Return the new account
      return doc;
    });
    // Send 201 Created with the new account
    res.status(201).json(publicAccount(account));
  });

  // PATCH /api/accounts/:accountId: rename an account
  router.patch("/:accountId", async (req, res) => {
    // Check the account id from the URL
    const accountId = v.id(req.params.accountId, { prefix: "acc", code: "ACCOUNT_NOT_FOUND", message: "This account does not exist." });
    // Accept only the name field
    const body = v.onlyFields(req.body, ["name"]);
    // Check the new name
    const name = v.text(body.name, nameRule);
    // Rename in one write
    const account = await collections.accounts.findOneAndUpdate(
      // Only if the account belongs to this user
      { _id: accountId, userId: req.user._id },
      // Set the new name
      { $set: { name } },
      // Return the account after the change
      { returnDocument: "after" }
    );
    // Not found or not mine: 404
    if (!account) throw new ApiError("ACCOUNT_NOT_FOUND", "This account does not exist.");
    // Send the renamed account
    res.json(publicAccount(account));
  });

  // Closing needs a balance of exactly 0; the condition is checked by MongoDB in the same write.
  // POST /api/accounts/:accountId/close: close an account
  router.post("/:accountId/close", async (req, res) => {
    // Check the account id from the URL
    const accountId = v.id(req.params.accountId, { prefix: "acc", code: "ACCOUNT_NOT_FOUND", message: "This account does not exist." });
    // The logged-in user's id
    const userId = req.user._id;
    // Close it in one write, only if all conditions are true
    const account = await collections.accounts.findOneAndUpdate(
      // Mine, still active, and balance exactly 0
      { _id: accountId, userId, status: "active", balance: 0 },
      // Mark it closed with the date
      { $set: { status: "closed", closedAt: new Date() } },
      // Return the account after the change
      { returnDocument: "after" }
    );
    // It worked: send the closed account
    if (account) return res.json(publicAccount(account));

    // It failed: load the account to explain why (404 if not mine)
    const current = await findOwnedAccount(userId, accountId);
    // Already closed: 409
    if (current.status === "closed") throw new ApiError("ACCOUNT_CLOSED", "This account is already closed.");
    // Otherwise money is left in it: 409
    throw new ApiError("ACCOUNT_NOT_EMPTY", "Move the remaining money out of this account before closing it.");
  });

  // Give the router to app.js
  return router;
}
