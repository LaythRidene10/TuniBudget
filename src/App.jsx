// The two React hooks we are allowed to use
import { useEffect, useState } from "react";
// Service functions: current user, logout, session-ended handler
import { getCurrentUser, logout, setUnauthenticatedHandler } from "./services/index.js";
// Top navigation bar
import NavBar from "./components/NavBar.jsx";
// Small popup message
import Toast from "./components/Toast.jsx";
// Loading message
import { Loading } from "./components/StateMessage.jsx";
// Login / sign-up page
import AuthPage from "./pages/AuthPage.jsx";
// Dashboard page
import DashboardPage from "./pages/DashboardPage.jsx";
// Accounts page
import AccountsPage from "./pages/AccountsPage.jsx";
// Transfer page
import TransferPage from "./pages/TransferPage.jsx";
// History page
import HistoryPage from "./pages/HistoryPage.jsx";
// Budgets page
import BudgetsPage from "./pages/BudgetsPage.jsx";
// Admin page
import AdminPage from "./pages/AdminPage.jsx";
// Premium tools page
import PremiumPage from "./pages/PremiumPage.jsx";
// Plan and payment page
import PlanPage from "./pages/PlanPage.jsx";

// Title of each page (shown in the browser tab)
const PAGE_TITLES = {
  // dashboard
  dashboard: "Dashboard",
  // accounts
  accounts: "Accounts",
  // transfer
  transfer: "Transfer",
  // history
  history: "History",
  // budgets
  budgets: "Budgets",
  // premium
  premium: "Premium",
  // plan
  plan: "My plan",
  // admin
  admin: "Admin",
};

// All shared state lives here and goes down through props (no Context, no router):
//   user    the logged-in user (null shows the login page)
//   page    which page is displayed
//   version a counter that pages watch: when it changes they reload their data
//   toast   the short message shown in the corner
//   checking true while the app asks the server whether the session cookie is still valid
// The main component: holds the shared state and picks the page
export default function App() {
  // Logged-in user (null = not logged in)
  const [user, setUser] = useState(null);
  // True while we check the session at start
  const [checking, setChecking] = useState(true);
  // Which page is shown (no router: just a state)
  const [page, setPage] = useState("dashboard");
  // Counter: changing it makes pages reload their data
  const [version, setVersion] = useState(0);
  // Popup message to show
  const [toast, setToast] = useState(null);
  // light or dark theme
  const [theme, setTheme] = useState("light");
  // Result of a payment made during sign-up
  const [paymentResult, setPaymentResult] = useState(null); // payment made while signing up
  // Plan to pre-select on the plan page
  const [preferredPlanId, setPreferredPlanId] = useState("");
  // Id of a section to scroll to
  const [scrollTarget, setScrollTarget] = useState("");

  // Update the browser tab title
  useEffect(() => {
    // Title of the current page
    const title = page === "plan" && user && user.plan !== "premium" ? "Go Premium" : PAGE_TITLES[page];
    // "Page - TuniBudget" when logged in
    document.title = user ? title + " - TuniBudget" : "TuniBudget";
  // Run again when the user or the page changes
  }, [user, page]);

  // Apply the theme
  useEffect(() => {
    // Set data-theme on <html> (CSS uses it)
    document.documentElement.dataset.theme = theme;
  // Run again when the theme changes
  }, [theme]);

  // On load: restore the session (the cookie is HttpOnly, so only the server can read it).
  // Later, when any call answers "session ended", go back to the login page.
  // At start: restore the session
  useEffect(() => {
    // If an API call says the session ended, log out in the page
    setUnauthenticatedHandler(() => setUser(null));
    // Ask the server who is logged in (cookie)
    getCurrentUser()
      // Save the user
      .then((current) => setUser(current))
      // Error: not logged in
      .catch(() => setUser(null))
      // Stop the loading screen
      .finally(() => setChecking(false));
  // Only once, at start
  }, []);

  // Waits (up to 4 s) for the target section to appear, then scrolls to it.
  // Scroll to a section after a page change
  useEffect(() => {
    // Nothing to scroll to
    if (!scrollTarget) return undefined;
    // Number of tries
    let tries = 0;
    // Try every 100 ms
    const timer = setInterval(() => {
      // Look for the element
      const el = document.getElementById(scrollTarget);
      // One more try
      tries += 1;
      // Found, or gave up after 4 seconds
      if (el || tries > 40) {
        // Stop trying
        clearInterval(timer);
        // Scroll smoothly to it
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        // Clear the target
        setScrollTarget("");
      }
    }, 100);
    // Stop the timer if the component changes
    return () => clearInterval(timer);
  // Run again when the target or the page changes
  }, [scrollTarget, page]);

  // Asks all pages to reload their data
  function refresh() {
    // Increase the version counter
    setVersion((v) => v + 1);
  }

  // Shows a popup message
  function notify(type, message) {
    // Save it with a unique id
    setToast({ id: Date.now(), type, message });
  }

  // goPremium: the user picked Premium when signing up, so open the checkout straight away.
  // Called after login or sign-up
  function handleAuthenticated(authenticatedUser, { goPremium = false, paymentResult: result = null } = {}) {
    // Save the user
    setUser(authenticatedUser);
    // Save the sign-up payment result
    setPaymentResult(result);
    // Go to the plan page or the dashboard
    setPage(goPremium ? "plan" : "dashboard");
    // Reload data
    refresh();
  }

  // A subscription change alters the role shown in the navigation; reload the user from the API.
  // Called when the user's plan or data changes
  function handleUserChange(nextUser) {
    // Save the new user if given
    if (nextUser) setUser(nextUser);
    // Reload data
    refresh();
  }

  // Logs out
  async function handleLogout() {
    // Ask the server to end the session (ignore errors)
    await logout().catch(() => {});
    // Hide any popup
    setToast(null);
    // Back to the login page
    setUser(null);
  }

  // Still checking the session: show loading
  if (checking) return <Loading label="Opening TuniBudget" />;
  // Not logged in: show the login page
  if (!user) return <AuthPage theme={theme} onThemeToggle={() => setTheme(theme === "light" ? "dark" : "light")} onAuthenticated={handleAuthenticated} />;

  // Every navigation clears the result of a payment made during sign-up.
  // options.planId: the plan to preselect in the checkout (from a plan card on the Premium page).
  // options.scrollTo: the id of a section to bring on screen once the page has loaded.
  // Changes page
  function goTo(next, options = {}) {
    // Clear the payment result
    setPaymentResult(null);
    // Plan to pre-select
    setPreferredPlanId(options.planId || "");
    // Section to scroll to
    setScrollTarget(options.scrollTo || "");
    // Show the new page
    setPage(next);
  }


  // Props given to every page
  const shared = { user, version, onChange: refresh, notify, goTo, onUserChange: handleUserChange };

  // What is shown
  return (
    <>
      {/* Link for keyboard users to skip the menu */}
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      {/* The navigation bar */}
      <NavBar user={user} page={page} theme={theme} onThemeToggle={() => setTheme(theme === "light" ? "dark" : "light")} onNavigate={goTo} onLogout={handleLogout} />
      {/* Main area */}
      <main className="main" id="content">
        {/* Show the dashboard if chosen */}
        {page === "dashboard" && <DashboardPage {...shared} />}
        {/* Show accounts if chosen */}
        {page === "accounts" && <AccountsPage {...shared} />}
        {/* Show transfer if chosen */}
        {page === "transfer" && <TransferPage {...shared} />}
        {/* Show history if chosen */}
        {page === "history" && <HistoryPage {...shared} />}
        {/* Show budgets if chosen */}
        {page === "budgets" && <BudgetsPage {...shared} />}
        {/* Show Premium tools if chosen */}
        {page === "premium" && <PremiumPage {...shared} />}
        {/* Show the plan page if chosen */}
        {page === "plan" && <PlanPage key={preferredPlanId} {...shared} initialResult={paymentResult} preferredPlanId={preferredPlanId} />}
        {/* Show admin only for admins */}
        {page === "admin" && user.role === "admin" && <AdminPage {...shared} />}
      </main>
      {/* Popup message */}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
