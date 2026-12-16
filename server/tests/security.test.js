// Unit tests of the security building blocks that do not need a database: `npm test`.
// Node's built-in test runner
import { test } from "node:test";
// Assertion helpers (strict)
import assert from "node:assert/strict";
// Password functions to test
import { hashPassword, needsRehash, verifyPassword } from "../security/password.js";
// Token functions to test
import { fingerprint, newId, randomToken, sha256 } from "../security/tokens.js";
// Validation functions to test
import * as v from "../validate.js";
// Config check to test
import { buildConfig } from "../config.js";

// A valid .env used by the tests
const goodEnv = {
  // Development
  NODE_ENV: "development",
  // Local replica set
  MONGODB_URI: "mongodb://localhost:27017/?replicaSet=rs0",
  // Long random-looking secret
  SESSION_SECRET: "x9Fq2LmZp8Rt5Wv1Yb7Nc3Kd6Hj0Gs4Ae2Uo",
  // App address
  APP_URL: "http://localhost:5173",
};

// Test: hashing and checking passwords
test("passwords are salted, verified, and wrong passwords are refused", async () => {
  // Hash a password
  const a = await hashPassword("demo1234");
  // Hash the same password again
  const b = await hashPassword("demo1234");
  // The two hashes differ (random salt)
  assert.notEqual(a, b, "two hashes of the same password differ (random salt)");
  // Format with today's scrypt settings
  assert.ok(a.startsWith("scrypt$32768$8$1$"));
  // Right password: true
  assert.equal(await verifyPassword("demo1234", a), true);
  // Wrong password: false
  assert.equal(await verifyPassword("demo1235", a), false);
  // Malformed hash: false
  assert.equal(await verifyPassword("demo1234", "mock$2a5b1094"), false, "old fake hashes never match");
  // Up-to-date hash: no rehash
  assert.equal(needsRehash(a), false);
  // Old settings: needs rehash
  assert.equal(needsRehash("scrypt$16384$8$1$abc$def"), true);
});

// Test: tokens and fingerprints
test("tokens are random and only their fingerprint is stored", () => {
  // Make a token
  const t = randomToken();
  // 43 URL-safe characters
  assert.match(t, /^[A-Za-z0-9_-]{43}$/);
  // Two tokens differ
  assert.notEqual(randomToken(), t);
  // Same secret + token = same fingerprint
  assert.equal(fingerprint("secret-a", t), fingerprint("secret-a", t));
  // Other secret = other fingerprint
  assert.notEqual(fingerprint("secret-a", t), fingerprint("secret-b", t));
  // SHA-256 is 64 hex characters
  assert.equal(sha256("x").length, 64);
  // Id shape "acc_" + 24 hex
  assert.match(newId("acc"), /^acc_[0-9a-f]{24}$/);
});

// Test: text validation
test("text fields refuse HTML, control characters and bad lengths", () => {
  // Rule: 2 to 40 characters
  const rule = { min: 2, max: 40, message: "bad" };
  // Spaces are cleaned
  assert.equal(v.text("  Savings   account ", rule), "Savings account");
  // HTML is refused
  assert.throws(() => v.text("<script>alert(1)</script>", rule), /not allowed/);
  // Control characters are refused
  assert.throws(() => v.text("a\u0000b", rule), /special characters/);
  // Too short is refused
  assert.throws(() => v.text("x", rule), /bad/);
  // An object is refused (NoSQL injection)
  assert.throws(() => v.text({ $gt: "" }, rule), /bad/, "objects are refused (NoSQL injection)");
});

// Test: emails, ids and amounts
test("emails, ids and amounts are strictly typed", () => {
  // Email is trimmed and lowercased
  assert.equal(v.email(" Amine@TuniBudget.tn "), "amine@tunibudget.tn");
  // Object email refused
  assert.throws(() => v.email({ $ne: null }));
  // Bad email refused
  assert.throws(() => v.email("not-an-email"));
  // Valid id accepted
  assert.equal(v.id("acc_amine_checking", { prefix: "acc" }), "acc_amine_checking");
  // Object id refused
  assert.throws(() => v.id({ $ne: "" }));
  // Wrong prefix refused
  assert.throws(() => v.id("usr_amine", { prefix: "acc" }));
  // Whole number accepted
  assert.equal(v.millimes(1500), 1500);
  // Digit string accepted
  assert.equal(v.millimes("1500"), 1500);
  // Each bad amount...
  for (const bad of [0, -5, 1.5, "1e3", "12.5", NaN, Infinity, v.MAX_MILLIMES + 1, { $gt: 0 }, null]) {
    // ...is refused
    assert.throws(() => v.millimes(bad), undefined, "amount " + String(bad));
  }
});

// Test: password rules
test("password policy", () => {
  // Good password accepted
  assert.equal(v.newPassword("demo1234"), "demo1234");
  // Too short refused
  assert.throws(() => v.newPassword("short1"), /8 characters/);
  // No digit refused
  assert.throws(() => v.newPassword("onlyletters"), /letter and one digit/);
  // Common password refused
  assert.throws(() => v.newPassword("password123"), /too common/);
  // Too long refused
  assert.throws(() => v.newPassword("a".repeat(129) + "1"), /128/);
});

// Test: unexpected fields
test("unexpected fields are refused (mass assignment)", () => {
  // Allowed field accepted
  assert.deepEqual(v.onlyFields({ name: "x" }, ["name"]), { name: "x" });
  // Extra role field refused
  assert.throws(() => v.onlyFields({ name: "x", role: "admin" }, ["name"]), /Unexpected field: role/);
  // Array body refused
  assert.throws(() => v.onlyFields([1], ["name"]));
});

// Test: dates and tokens
test("dates, months and reset tokens", () => {
  // Valid month
  assert.equal(v.month("2026-11"), "2026-11");
  // Month 13 refused
  assert.throws(() => v.month("2026-13"));
  // Valid day
  assert.equal(v.optionalDay("2026-02-28"), "2026-02-28");
  // Feb 30 refused
  assert.throws(() => v.optionalDay("2026-02-30"));
  // Short token refused
  assert.throws(() => v.token("short"), /invalid or has expired/);
  // Real token accepted
  assert.equal(v.token(randomToken()).length, 43);
});

// Test: a good .env passes
test("environment check accepts a good .env", () => {
  // Build the config
  const { errors, config } = buildConfig(goodEnv);
  // No errors
  assert.deepEqual(errors, []);
  // Default port 4000
  assert.equal(config.port, 4000);
  // Origin read from APP_URL
  assert.equal(config.appOrigin, "http://localhost:5173");
});

// Test: missing or weak secrets
test("environment check refuses missing or weak secrets", () => {
  // Missing MongoDB address
  assert.ok(buildConfig({ ...goodEnv, MONGODB_URI: "" }).errors.some((e) => e.includes("MONGODB_URI is missing")));
  // Missing secret
  assert.ok(buildConfig({ ...goodEnv, SESSION_SECRET: "" }).errors.some((e) => e.includes("SESSION_SECRET is missing")));
  // Secret too short
  assert.ok(buildConfig({ ...goodEnv, SESSION_SECRET: "too-short" }).errors.some((e) => e.includes("too short")));
  // Placeholder secret
  assert.ok(buildConfig({ ...goodEnv, SESSION_SECRET: "change-me-change-me-change-me-change-me" }).errors.some((e) => e.includes("placeholder")));
  // Bad port
  assert.ok(buildConfig({ ...goodEnv, PORT: "abc" }).errors.some((e) => e.includes("PORT")));
});

// Test: production rules
test("production requires HTTPS and a protected database", () => {
  // Unsafe production settings
  const prod = { ...goodEnv, NODE_ENV: "production", APP_URL: "http://example.com", MONGODB_URI: "mongodb://db.example.com:27017" };
  // Build the config
  const { errors } = buildConfig(prod);
  // HTTPS address required
  assert.ok(errors.some((e) => e.includes("APP_URL must start with https://")));
  // Database user and password required
  assert.ok(errors.some((e) => e.includes("user and password")));
  // TLS required
  assert.ok(errors.some((e) => e.includes("must use TLS")));
  // HTTPS required for the server
  assert.ok(errors.some((e) => e.includes("HTTPS is required")));

  // Safe production settings
  const ok = buildConfig({
    // Valid base
    ...goodEnv,
    // Production
    NODE_ENV: "production",
    // HTTPS address
    APP_URL: "https://tunibudget.example.com",
    // Database with user, password and TLS
    MONGODB_URI: "mongodb+srv://app:Str0ngPass@cluster0.example.mongodb.net",
    // Behind a proxy that does HTTPS
    TRUST_PROXY: "1",
  });
  // No errors
  assert.deepEqual(ok.errors, []);
});
