// React function that starts the app in the page
import { createRoot } from "react-dom/client";
// The main component
import App from "./App.jsx";
// Global styles and colors
import "./styles/global.css";
// Layout styles
import "./styles/layout.css";
// Component styles
import "./styles/components.css";
// Page styles
import "./styles/pages.css";

// Show <App /> inside the <div id="root"> of index.html
createRoot(document.getElementById("root")).render(<App />);
