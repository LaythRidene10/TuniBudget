// Star logo
import { StarMark } from "./StarMark.jsx";
// Light/dark button
import ThemeToggle from "./ThemeToggle.jsx";
// Gold Premium badge
import { PremiumBadge } from "./PremiumHint.jsx";

// Tabs everyone sees
const TABS = [
  // Dashboard tab
  { id: "dashboard", label: "Dashboard" },
  // Accounts tab
  { id: "accounts", label: "Accounts" },
  // Transfer tab
  { id: "transfer", label: "Transfer" },
  // History tab
  { id: "history", label: "History" },
  // Budgets tab
  { id: "budgets", label: "Budgets" },
];
const PREMIUM_TAB = { id: "premium", label: "Premium", premium: true }; // Premium tools (analytics, goals, reports)
const UPGRADE_TAB = { id: "plan", label: "Go Premium", upgrade: true }; // plans and checkout

// "Jad Kmayel" becomes "JK"
function initials(fullName) {
  // From the full name
  return fullName
    // Split into words
    .split(" ")
    // Remove empty parts
    .filter(Boolean)
    // Keep the first two
    .slice(0, 2)
    // Take their first letter in capitals
    .map((part) => part[0].toUpperCase())
    // Join them
    .join("");
}

// Top bar: logo, tabs, user name, theme and logout
export default function NavBar({ user, page, theme, onThemeToggle, onNavigate, onLogout }) {
  // The Admin tab is only a shortcut: the server refuses admin calls from anyone else.
  // Free users get a "Go Premium" tab to upgrade; Premium users and admins get the Premium tools,
  // and reach their plan from the badge next to their name.
  // Choose the tabs:
  const tabs =
    // Admin?
    user.role === "admin"
      // Normal tabs + Premium + Admin
      ? [...TABS, PREMIUM_TAB, { id: "admin", label: "Admin" }]
      // Premium user?
      : user.plan === "premium"
        // Normal tabs + Premium
        ? [...TABS, PREMIUM_TAB]
        // Free user: normal tabs + Go Premium
        : [...TABS, UPGRADE_TAB];
  // What is shown
  return (
    // Header bar
    <header className="navbar">
      {/* Inner container */}
      <div className="navbar__inner">
        {/* Logo button: goes to the dashboard */}
        <button type="button" className="brand" onClick={() => onNavigate("dashboard")} aria-label="TuniBudget, go to the dashboard">
          {/* Star logo */}
          <StarMark />
          {/* App name */}
          <span className="brand__name">TuniBudget</span>
        </button>
        {/* Tab list */}
        <nav className="tabs" aria-label="Main navigation">
          {/* One button per tab */}
          {tabs.map((tab) => (
            // Tab button
            <button
              // Key for React
              key={tab.id}
              // Not a submit button
              type="button"
              // Extra style for Premium and Go Premium tabs
              className={"tab" + (tab.premium ? " tab--premium" : "") + (tab.upgrade ? " tab--upgrade" : "")}
              // Mark the current page for screen readers
              aria-current={page === tab.id ? "page" : undefined}
              // Click: change page
              onClick={() => onNavigate(tab.id)}
            >
              {/* Tab text */}
              {tab.label}
              {/* Small star on the Premium tab */}
              {tab.premium && <span className="tab__spark" aria-hidden="true">✦</span>}
            </button>
          ))}
        </nav>
        {/* User area */}
        <div className="who">
          {/* Round avatar */}
          <span className="avatar" aria-hidden="true">
            {/* Initials */}
            {initials(user.fullName)}
          </span>
          {/* Full name */}
          <span className="who__name">{user.fullName}</span>
          {/* Premium users and admins see a badge */}
          {user.plan === "premium" && (
            // Admin badge: opens the Admin page (users, payments, offers). Premium badge: opens My plan.
            // Badge button
            <button
              // Not a submit button
              type="button"
              // CSS class
              className="premium-badge-button"
              // Click: admin page or my plan
              onClick={() => onNavigate(user.role === "admin" ? "admin" : "plan")}
              // Text for screen readers
              aria-label={user.role === "admin" ? "Admin page" : "My plan"}
              // Tooltip
              title={user.role === "admin" ? "Admin page" : "My plan"}
            >
              {/* Admin or Premium badge */}
              <PremiumBadge label={user.role === "admin" ? "Admin" : "Premium"} />
            </button>
          )}
          {/* Theme button */}
          <ThemeToggle theme={theme} onToggle={onThemeToggle} />
          {/* Logout button */}
          <button type="button" className="link-button muted" onClick={onLogout} style={{ fontWeight: 500 }}>
            Log out
          </button>
        </div>
      </div>
    </header>
  );
}
