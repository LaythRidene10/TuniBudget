// `npm run project`: starts the API server and the Vite dev server together, and stops both on Ctrl+C.
// Vite forwards every /api call to the API (see vite.config.js), so the browser only ever talks to
// one address and the session cookie stays SameSite=Strict.
// spawn starts another program
import { spawn } from "node:child_process";
// fileURLToPath turns a file URL into a path
import { fileURLToPath } from "node:url";

// Project folder
const root = fileURLToPath(new URL("..", import.meta.url));
// Path of the Vite program
const vite = fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url));

// The two programs we start
const children = [
  // --watch: the API restarts by itself when a file in server/ changes (no stale code after an edit).
  // The API, restarted automatically when a file in server/ changes
  spawn(process.execPath, ["--watch-path=server", "--watch-preserve-output", "server/index.js"], { cwd: root, stdio: "inherit" }),
  // Vite (the front-end), which opens the browser
  spawn(process.execPath, [vite, "--open"], { cwd: root, stdio: "inherit" }),
];

// Stops both programs and exits
function stopAll(code) {
  // Kill each one still running
  for (const child of children) if (child.exitCode === null) child.kill();
  // Exit with this code
  process.exit(code);
}

// When the API stops
children[0].on("exit", (code) => {
  // The API stops by itself only on a fatal error (bad .env, no database): stop Vite too.
  // With an error: stop Vite too
  if (code) stopAll(code);
});
// When Vite stops: stop everything
children[1].on("exit", (code) => stopAll(code || 0));
// Ctrl+C: stop everything
process.on("SIGINT", () => stopAll(0));
// System stop signal: stop everything
process.on("SIGTERM", () => stopAll(0));
