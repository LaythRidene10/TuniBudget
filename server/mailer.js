// Sends the password reset email.
//
// In development the link is printed in the server console, so the flow can be tested without an
// email account. In production you must connect a real email provider here (for example with the
// provider's HTTPS API through fetch). Until then, reset links cannot reach users and an error is logged.

// Mailer settings
let settings = { isProduction: false };
// Called by index.js with the config
export function configureMailer(config) {
  // Remember if we are in production
  settings = { isProduction: config.isProduction };
}

// Sends the password reset email
export async function sendPasswordResetEmail({ to, fullName, link, minutes }) {
  // Email subject
  const subject = "Reset your TuniBudget password";
  // Email text:
  const body =
    // Greeting
    `Hello ${fullName},\n\n` +
    // Explanation and the link
    `Someone asked to reset the password of your TuniBudget account. Open this link to choose a new one:\n${link}\n\n` +
    // Expiry and safety note
    `The link works once and expires in ${minutes} minutes. If you did not ask for this, ignore this email: your password stays the same.`;

  // In development...
  if (!settings.isProduction) {
    // ...print the email in the console instead of sending it
    console.log(`\n[mailer] (development) Email to ${to}\nSubject: ${subject}\n\n${body}\n`);
    // Done
    return;
  }

  // TODO(production): send `subject` and `body` to `to` with your email provider.
  // Production: no email provider yet, log an error
  console.error(JSON.stringify({ level: "error", message: "No email provider configured: password reset email not sent." }));
}
