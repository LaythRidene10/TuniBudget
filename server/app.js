// The Express application: security layers first, then the API routes, then the built front-end.
// existsSync checks if a folder exists
import { existsSync } from "node:fs";
// fileURLToPath turns a file URL into a normal path
import { fileURLToPath } from "node:url";
// Express: the web framework
import express from "express";
// helmet adds security headers to every answer
import helmet from "helmet";
// errorHandler turns errors into JSON; sendError sends one error
import { errorHandler, sendError } from "./errors.js";
// The security middlewares (run before the routes)
import { csrfGuard, injectionGuard, noStore, requestId, requireAdmin, requireAuth, requireHttps, requirePremium } from "./security/middleware.js";
// Global rate limit for the whole API
import { apiLimiter } from "./security/rateLimits.js";
// Routes for login, register, logout, password reset
import { authRoutes } from "./routes/auth.js";
// Routes for bank accounts
import { accountRoutes } from "./routes/accounts.js";
// Routes for categories and the transaction history
import { categoryRoutes, transactionRoutes } from "./routes/transactions.js";
// Route for transfers
import { transferRoutes } from "./routes/transfers.js";
// Routes for budgets
import { budgetRoutes } from "./routes/budgets.js";
// Routes for dashboard statistics
import { analyticsRoutes } from "./routes/analytics.js";
// Routes for the admin panel
import { adminRoutes } from "./routes/admin.js";
// Routes for Premium plans and payment
import { publicSubscriptionRoutes, subscriptionRoutes } from "./routes/subscriptions.js";
// Routes for Premium tools
import { premiumRoutes } from "./routes/premium.js";

// When the server started (shown by /api/health)
const STARTED_AT = new Date().toISOString();
// Path of the built front-end folder (dist)
const DIST = fileURLToPath(new URL("../dist", import.meta.url));

// Builds and returns the Express app
export function createApp(config) {
  // Create the app
  const app = express();
  // Hide the "X-Powered-By: Express" header
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy); // needed to read the real visitor IP and protocol behind a proxy
  app.set("query parser", "simple"); // ?a[b]=c stays a plain string: no nested objects from the URL

  // Give every request a unique id
  app.use(requestId);
  // Force HTTPS in production
  app.use(requireHttps(config));

  // Security headers. The Content-Security-Policy only allows scripts, styles and data from this
  // server, which blocks injected scripts (XSS) even if one ever slipped into a page.
  // Add security headers with helmet
  app.use(
    // helmet settings
    helmet({
      // Content-Security-Policy: where the page may load things from
      contentSecurityPolicy: {
        // Do not use helmet's default rules, only ours
        useDefaults: false,
        // The rules
        directives: {
          // By default, only from this server
          defaultSrc: ["'self'"],
          // Scripts only from this server
          scriptSrc: ["'self'"],
          // Styles only from this server
          styleSrc: ["'self'"],
          // Images from this server or inline data
          imgSrc: ["'self'", "data:"],
          // Fonts only from this server
          fontSrc: ["'self'"],
          // fetch calls only to this server
          connectSrc: ["'self'"],
          // No plugins like Flash
          objectSrc: ["'none'"],
          // The <base> tag can only point to this server
          baseUri: ["'self'"],
          // Forms can only be sent to this server
          formAction: ["'self'"],
          // No other site may show this app in a frame (clickjacking)
          frameAncestors: ["'none'"],
          // In production, turn http links into https
          ...(config.isProduction ? { upgradeInsecureRequests: [] } : {}),
        },
      },
      // In production, tell browsers to always use HTTPS for 1 year
      strictTransportSecurity: config.isProduction ? { maxAge: 365 * 24 * 3600, includeSubDomains: true } : false,
      referrerPolicy: { policy: "no-referrer" }, // reset links never leak through the Referer header
      // Other sites may not load our files
      crossOriginResourcePolicy: { policy: "same-origin" },
    })
  );

  // --- API ---
  // For every /api call: no cache, rate limit, read JSON (max 10 kB), block injection, block CSRF
  app.use("/api", noStore, apiLimiter, express.json({ limit: "10kb", strict: true }), injectionGuard, csrfGuard(config));
  // `version` changes when the API gains features: an old server still running shows an old number.
  // GET /api/health: check that the API is running
  app.get("/api/health", (req, res) => res.json({ ok: true, version: "premium-offers-1", startedAt: STARTED_AT }));
  // Auth routes (public, no login needed)
  app.use("/api/auth", authRoutes(config));
  // Account routes (login needed)
  app.use("/api/accounts", requireAuth, accountRoutes());
  // Category routes (login needed)
  app.use("/api/categories", requireAuth, categoryRoutes());
  // Transaction routes (login needed)
  app.use("/api/transactions", requireAuth, transactionRoutes());
  // Transfer routes (login needed)
  app.use("/api/transfers", requireAuth, transferRoutes());
  // Budget routes (login needed)
  app.use("/api/budgets", requireAuth, budgetRoutes());
  // Statistics routes (login needed)
  app.use("/api/analytics", requireAuth, analyticsRoutes());
  // Plan prices before sign-up (public)
  app.use("/api/subscriptions/public", publicSubscriptionRoutes(config));
  // Subscription routes (login needed)
  app.use("/api/subscriptions", requireAuth, subscriptionRoutes(config));
  // Premium routes (login + active Premium needed)
  app.use("/api/premium", requireAuth, requirePremium, premiumRoutes());
  // Admin routes (login + admin role needed)
  app.use("/api/admin", requireAuth, requireAdmin(config), adminRoutes());
  // Any other /api route: 404 error
  app.use("/api", (req, res) => sendError(res, "NOT_FOUND", "This API route does not exist."));

  // --- Front-end (after `npm run build`). In development Vite serves it instead. ---
  // If the front-end was built (npm run build)
  if (existsSync(DIST)) {
    // Serve its files (JS, CSS, images), cached 1 hour
    app.use(express.static(DIST, { index: false, maxAge: "1h" }));
    // For any other page address
    app.use((req, res, next) => {
      // Only for GET and HEAD requests
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      // Send index.html so React can show the right page
      res.sendFile("index.html", { root: DIST });
    });
  }

  // Last: turn any error into a JSON answer
  app.use(errorHandler);
  // Return the ready app
  return app;
}
