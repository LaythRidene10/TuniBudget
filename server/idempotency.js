// Idempotency keys for money movements. The browser sends a random Idempotency-Key header with
// each transfer or operation. If the same request arrives twice (double click, network retry),
// the second one gets the first answer back instead of moving the money a second time.
// Access to the MongoDB tables
import { collections } from "./db.js";
// Error with a code
import { ApiError } from "./errors.js";

// Builds the key used in the database
function keyOf(req) {
  // Read the Idempotency-Key header
  const key = req.get("idempotency-key");
  // No header: no protection for this request
  if (!key) return null;
  // Refuse a key with a strange format
  if (!/^[A-Za-z0-9-]{16,64}$/.test(key)) throw new ApiError("INVALID_REQUEST", "The Idempotency-Key header is not valid.");
  // Key = user id + key, so users cannot see each other's keys
  return req.user._id + ":" + key;
}

/** Returns the stored answer of an earlier identical request, or null. */
// Returns the saved answer if this request was already done
export async function previousResponse(req) {
  // Build the key
  const id = keyOf(req);
  // No key: nothing to look for
  if (!id) return null;
  // Look for this key in the database
  const entry = await collections.idempotencyKeys.findOne({ _id: id });
  // Return the saved answer, or null
  return entry && entry.response ? entry.response : null;
}

/** Called inside the money transaction: claims the key, so a parallel duplicate fails. */
// Saves the key inside the transaction (a parallel duplicate fails)
export async function claim(req, session) {
  // Build the key
  const id = keyOf(req);
  // No key: nothing to save
  if (!id) return null;
  // Try to save it
  try {
    // Insert the key with no answer yet
    await collections.idempotencyKeys.insertOne({ _id: id, createdAt: new Date(), response: null }, { session });
  // The insert failed
  } catch (err) {
    // Error 11000 = key already exists: same request sent twice
    if (err.code === 11000) throw new ApiError("DUPLICATE_REQUEST", "This operation was already sent. Refresh to see the result.");
    // Any other error: pass it on
    throw err;
  }
  // Return the key
  return id;
}

/** Called inside the same transaction, once the answer is known. */
// Saves the answer inside the same transaction
export async function remember(id, response, session) {
  // Store the answer next to the key
  if (id) await collections.idempotencyKeys.updateOne({ _id: id }, { $set: { response } }, { session });
}
