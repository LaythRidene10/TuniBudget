// Password hashing with scrypt (built into Node.js, memory-hard, recommended by OWASP).
// Stored format: scrypt$N$r$p$salt$hash   (salt and hash in base64url)
// Crypto tools: random bytes, scrypt hashing, safe comparison
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
// promisify turns a callback function into an async one
import { promisify } from "node:util";

// scrypt usable with await
const scrypt = promisify(scryptCallback);
// scrypt cost settings (higher = slower = harder to crack)
const PARAMS = { N: 2 ** 15, r: 8, p: 1 };
// Length of the hash in bytes
const KEY_LENGTH = 64;
const MAX_MEMORY = 128 * PARAMS.N * PARAMS.r * 2; // what scrypt needs, with room to spare

// Hashes a new password
export async function hashPassword(password) {
  // Random salt: same password gives a different hash
  const salt = randomBytes(16);
  // Compute the scrypt hash
  const key = await scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, { ...PARAMS, maxmem: MAX_MEMORY });
  // Store as scrypt$N$r$p$salt$hash
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

/** Constant-time comparison. Returns false for any malformed stored hash. */
// Checks a typed password against the stored hash
export async function verifyPassword(password, stored) {
  // Split the stored hash into its parts
  const parts = typeof stored === "string" ? stored.split("$") : [];
  // Wrong format: refuse
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  // Read each part
  const [, n, r, p, saltText, keyText] = parts;
  // Cost N as a number
  const N = Number(n);
  // Setting r as a number
  const R = Number(r);
  // Setting p as a number
  const P = Number(p);
  // Refuse strange or too expensive settings
  if (![N, R, P].every(Number.isInteger) || N > 2 ** 20 || R > 16 || P > 4) return false;
  // The stored hash as bytes
  const expected = Buffer.from(keyText, "base64url");
  // Hash the typed password with the same salt and settings
  const actual = await scrypt(password.normalize("NFKC"), Buffer.from(saltText, "base64url"), expected.length, {
    // Same cost N
    N,
    // Same r
    r: R,
    // Same p
    p: P,
    // Memory scrypt may use
    maxmem: 128 * N * R * 2,
  });
  // Compare in constant time (no timing attack)
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** True when a hash was made with weaker settings than today's: it is upgraded at the next login. */
// True if the hash was made with older settings
export function needsRehash(stored) {
  // Check the start of the stored hash
  return stored !== undefined && !String(stored).startsWith(`scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$`);
}

// A real hash of a random password. Checking it when the email is unknown makes the
// response time the same as for a wrong password, so attackers cannot guess which emails exist.
// A fake hash, created once
let dummyHash = null;
// Wastes the same time as a real check (unknown email)
export async function burnTime(password) {
  // Create the fake hash the first time
  if (!dummyHash) dummyHash = await hashPassword(randomBytes(16).toString("hex"));
  // Check the password against it (result ignored)
  await verifyPassword(password, dummyHash);
}
