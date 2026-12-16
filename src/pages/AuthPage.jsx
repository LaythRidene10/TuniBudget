// The two allowed hooks
import { useEffect, useState } from "react";
// API: checkout, login, register, reset
import { checkout, login, register, requestPasswordReset, resetPassword } from "../services/index.js";
// Card checkout form and helpers
import { Checkout, EMPTY_CHECKOUT, cardFilled, cardPayload, priceFor } from "../components/CardForm.jsx";
// Money formatting
import { formatTnd } from "../utils/money.js";
// Star logo and background
import { StarMark, StarPattern } from "../components/StarMark.jsx";
// SVG icons
import Icon from "../components/Icon.jsx";
// Light/dark button
import ThemeToggle from "../components/ThemeToggle.jsx";

// Title for each mode
const TITLES = {
  // Login
  login: "Welcome back",
  // Sign-up
  register: "Open your first account",
  // Forgot password
  forgot: "Forgot your password?",
  // New password
  reset: "Choose a new password",
};

// Submit button text for each mode
const SUBMIT_LABELS = { login: "Log in", register: "Create my account", forgot: "Send the reset link", reset: "Save my new password" };

// Development only: the seeder creates these accounts with a known password.
// Demo accounts (buttons shown only in development)
const DEMO_ACCOUNTS = [
  // Admin
  { label: "Admin demo", email: "admin@demo.com", password: "AdminDemo123!" },
  // Premium
  { label: "Premium demo", email: "premium@demo.com", password: "PremiumDemo123!" },
  // Free
  { label: "Free user demo", email: "user@demo.com", password: "UserDemo123!" },
];

// The reset link looks like https://app/?reset=<token>. Read once when the page opens.
// Reads the reset token from the URL (?reset=...)
function tokenFromUrl() {
  // Get it, or empty
  return new URLSearchParams(window.location.search).get("reset") || "";
}

// Login / sign-up / password reset page
export default function AuthPage({ theme, onThemeToggle, onAuthenticated }) {
  // Reset token from the link (read once)
  const [resetToken] = useState(tokenFromUrl);
  // Start in reset mode if there is a token
  const [mode, setMode] = useState(resetToken ? "reset" : "login");
  // Form values
  const [form, setForm] = useState({ fullName: "", email: "", password: "", confirm: "" });
  // Error message
  const [error, setError] = useState("");
  // Success message
  const [notice, setNotice] = useState("");
  // True while waiting for the server
  const [busy, setBusy] = useState(false);
  // Sign-up only: the plan the new user wants. Premium opens the checkout right after the account
  // is created (the account always starts free; only a payment makes it Premium).
  // Plan chosen at sign-up
  const [plan, setPlan] = useState("free");
  const [pay, setPay] = useState(EMPTY_CHECKOUT); // { interval, card, promo }
  // Plans loaded by the checkout
  const [plans, setPlans] = useState(null);
  // Signing up for Premium?
  const wantsPremium = mode === "register" && plan === "premium";

  // Remove the token from the address bar, so it is not kept in the history or shared by mistake.
  // Remove the token from the address bar
  useEffect(() => {
    // Replace the URL without ?reset=
    if (resetToken) window.history.replaceState(null, "", window.location.pathname);
  // Run once
  }, [resetToken]);

  // Login mode?
  const isLogin = mode === "login";
  // Show the Login / Sign-up tabs?
  const showTabs = mode === "login" || mode === "register";
  // Demo buttons only in development and on login
  const showDemoLogin = import.meta.env.DEV && isLogin;

  // Changes one form field
  function update(field, value) {
    // Save it
    setForm({ ...form, [field]: value });
    // Clear the error
    setError("");
  }

  // Changes the mode
  function switchMode(next) {
    // New mode
    setMode(next);
    // Clear the error
    setError("");
    // Clear the notice
    setNotice("");
  }

  // Sends the form
  async function submit(event) {
    // Do not reload the page
    event.preventDefault();
    // Clear the error
    setError("");
    // Clear the notice
    setNotice("");
    // Reset: the two passwords must match
    if (mode === "reset" && form.password !== form.confirm) {
      // Error
      setError("The two passwords are not the same.");
      return;
    }
    // Premium sign-up without full card details?
    if (wantsPremium && !cardFilled(pay.card)) {
      // Error
      setError("Fill in your card details to pay for Premium, or choose the Free plan.");
      return;
    }
    // Show "Please wait…"
    setBusy(true);
    // Try
    try {
      // Login or sign-up
      if (mode === "login" || mode === "register") {
        // Call login or register
        const result = isLogin ? await login(form.email, form.password) : await register(form);
        // No payment needed
        if (!wantsPremium) {
          // Open the app
          onAuthenticated(result.user);
          return;
        }
        // The account exists now; pay for Premium with the card typed in the same form.
        // Paid or not, the next screen is the payment result (a failed payment leaves a Free account).
        // Then try to pay
        try {
          // Pay with the card
          const paid = await checkout({ planId: pay.planId, card: cardPayload(pay.card), promoCode: pay.promo ? pay.promo.code : "" });
          // Paid: open the plan page with the receipt
          onAuthenticated(paid.user, { goPremium: true, paymentResult: { ok: true, payment: paid.payment } });
        // Payment failed
        } catch (payErr) {
          // Still logged in: open the plan page with the error
          onAuthenticated(result.user, { goPremium: true, paymentResult: { ok: false, message: payErr.message, card: payErr.card || null } });
        }
        // Done
        return;
      }
      // Forgot password
      if (mode === "forgot") {
        // Ask for a reset link
        const result = await requestPasswordReset(form.email);
        // Show the message
        setNotice(result.message);
      // Reset password
      } else {
        // Send the new password
        const result = await resetPassword(resetToken, form.password);
        // Empty the password fields
        setForm({ ...form, password: "", confirm: "" });
        // Back to login
        setMode("login");
        // Show the message
        setNotice(result.message);
      }
    // Failed
    } catch (err) {
      // Show the error
      setError(err.message);
    }
    // Enable the button again
    setBusy(false);
  }

  // Logs in with a demo account
  async function tryDemo(email, password) {
    // Clear the error
    setError("");
    // Clear the notice
    setNotice("");
    // Show "Please wait…"
    setBusy(true);
    // Try
    try {
      // Log in
      const result = await login(email, password);
      // Open the app
      onAuthenticated(result.user);
    // Failed
    } catch (err) {
      // Show the error
      setError(err.message);
      // Enable the buttons again
      setBusy(false);
    }
  }

  // What is shown
  return (
    // Page
    <div className="auth">
      {/* Left green part */}
      <section className="auth__hero">
        {/* Star background */}
        <StarPattern id="auth-pattern" opacity={0.09} />
        {/* Logo */}
        <div className="auth__brand">
          {/* Star */}
          <StarMark size={34} color="#fbf38c" dot="#0b0d0c" />
          {/* App name */}
          <span className="brand__name">TuniBudget</span>
        </div>
        {/* Slogan */}
        <div className="auth__pitch">
          {/* Headline */}
          <h1 className="auth__headline">Every millime in its place.</h1>
          {/* Text */}
          <p>Accounts, transfers and budgets in dinar.</p>
        </div>
      </section>

      {/* Right part */}
      <section className="auth__panel">
        {/* Theme button */}
        <ThemeToggle theme={theme} onToggle={onThemeToggle} />
        {/* The form */}
        <form className="auth__form" onSubmit={submit} noValidate>
          {/* Show tabs? */}
          {showTabs && (
            // Tabs
            <div className="auth__tabs" role="group" aria-label="Choose an action">
              {/* Login tab */}
              <button type="button" aria-pressed={isLogin} onClick={() => switchMode("login")}>
                Log in
              </button>
              {/* Sign-up tab */}
              <button type="button" aria-pressed={mode === "register"} onClick={() => switchMode("register")}>
                Create an account
              </button>
            </div>
          )}

          {/* Title block */}
          <div>
            {/* Title of the mode */}
            <h2 className="auth__title">{TITLES[mode]}</h2>
          </div>

          {/* Success message? */}
          {notice && (
            // Notice
            <p className="notice notice--ok" role="status">
              {/* Check icon */}
              <Icon name="check" />
              {notice}
            </p>
          )}

          {/* Sign-up: full name */}
          {mode === "register" && (
            // Label
            <label className="field">
              Full name
              {/* Name input */}
              <input className="input" autoComplete="name" maxLength={80} value={form.fullName} onChange={(e) => update("fullName", e.target.value)} placeholder="First and last name" />
            </label>
          )}
          {/* Not reset: email */}
          {mode !== "reset" && (
            // Label
            <label className="field">
              Email address
              {/* Email input */}
              <input className="input" type="email" autoComplete="email" maxLength={254} value={form.email} onChange={(e) => update("email", e.target.value)} placeholder="you@example.tn" />
            </label>
          )}
          {/* Not forgot: password */}
          {mode !== "forgot" && (
            // Label
            <label className="field">
              {/* Label text */}
              {mode === "reset" ? "New password" : "Password"}
              {/* Password input */}
              <input
                // CSS class
                className="input"
                // Hidden characters
                type="password"
                // Browser autofill hint
                autoComplete={isLogin ? "current-password" : "new-password"}
                // Max 128 characters
                maxLength={128}
                // Value
                value={form.password}
                // Save when typing
                onChange={(e) => update("password", e.target.value)}
                // Hint
                placeholder="At least 8 characters"
              />
            </label>
          )}
          {/* Reset: repeat the password */}
          {mode === "reset" && (
            // Label
            <label className="field">
              Repeat the new password
              {/* Second password input */}
              <input className="input" type="password" autoComplete="new-password" maxLength={128} value={form.confirm} onChange={(e) => update("confirm", e.target.value)} />
            </label>
          )}

          {/* Sign-up: choose a plan */}
          {mode === "register" && (
            // Plan choice
            <fieldset className="plan-pick">
              {/* Label */}
              <legend>Choose your plan</legend>
              {/* Free plan button */}
              <button type="button" className="plan-pick__option" aria-pressed={plan === "free"} onClick={() => setPlan("free")}>
                {/* Name */}
                <span className="plan-pick__name">Free</span>
                {/* Price */}
                <span className="plan-pick__price">0 TND</span>
                {/* Limits */}
                <span className="plan-pick__perk">3 accounts · 3 months of history</span>
              </button>
              {/* Premium plan button */}
              <button type="button" className="plan-pick__option plan-pick__option--premium" aria-pressed={plan === "premium"} onClick={() => setPlan("premium")}>
                {/* Name */}
                <span className="plan-pick__name">
                  Premium <span className="premium-badge">Best value</span>
                </span>
                {/* Price */}
                <span className="plan-pick__price">Monthly or yearly</span>
                {/* Benefits */}
                <span className="plan-pick__perk">Unlimited accounts · analytics · goals · reports</span>
              </button>
            </fieldset>
          )}

          {/* Premium sign-up: card form */}
          {wantsPremium && (
            // Payment block
            <fieldset className="auth__payment">
              {/* Hidden label for screen readers */}
              <legend className="sr-only">Payment method</legend>
              {/* Checkout form */}
              <Checkout
                // Current values
                value={pay}
                // When it changes:
                onChange={(next) => {
                  // Save
                  setPay(next);
                  // Clear the error
                  setError("");
                }}
                // Get the plans
                onPlans={setPlans}
                // Use the public routes
                loggedIn={false}
                // Prefix for input ids
                idPrefix="signup-card"
              />
            </fieldset>
          )}

          {/* Error? */}
          {error && (
            // Error text
            <p className="form-error" role="alert">
              {/* Warning icon */}
              <Icon name="warning" />
              {error}
            </p>
          )}

          {/* Submit button */}
          <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
            {/* Text depends on the mode and plan */}
            {busy ? "Please wait…" : wantsPremium ? "Start Premium" + (plans && priceFor(plans, pay) ? " · " + formatTnd(priceFor(plans, pay).amount) : "") : SUBMIT_LABELS[mode]}
          </button>

          {/* Demo buttons */}
          {showDemoLogin && (
            <>
              {/* Grid */}
              <div className="auth__demo-grid">
                {/* One button per demo account */}
                {DEMO_ACCOUNTS.map((account) => (
                  // Demo button
                  <button key={account.email} type="button" className="btn btn--small" onClick={() => tryDemo(account.email, account.password)} disabled={busy}>
                    {/* Its label */}
                    {account.label}
                  </button>
                ))}
              </div>
              {/* Note */}
              <p className="auth__demo-note">Explore TuniBudget with a ready-made account full of sample data.</p>
            </>
          )}
          {/* Login: forgot password link */}
          {isLogin && (
            <>
              {/* Link button */}
              <button type="button" className="link-button auth__switch" onClick={() => switchMode("forgot")}>
                Forgot your password?
              </button>
            </>
          )}
          {/* Forgot or reset: back link */}
          {(mode === "forgot" || mode === "reset") && (
            // Link button
            <button type="button" className="link-button auth__switch" onClick={() => switchMode("login")}>
              Back to log in
            </button>
          )}

        </form>
      </section>
    </div>
  );
}
