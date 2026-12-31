// Email notifications for saved public website form submissions.
import { Resend } from "resend";

type PublicForm = "Careers" | "Contact" | "Admissions";

const DEFAULT_RECIPIENT = "adahrukevwe@gmail.com";
const DEFAULT_FROM = "noreply@seatofwisdomacademy.com";
const PORTAL_URL = "https://seatofwisdomacademy.com/portal";

async function getCredentials(): Promise<{ apiKey: string; fromEmail: string }> {
  // Prefer server environment variables on the VPS; keep the old Replit connector as a fallback.
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (apiKey) {
    return { apiKey, fromEmail: process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM };
  }

  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const xReplitToken = process.env.REPL_IDENTITY
    ? "repl " + process.env.REPL_IDENTITY
    : process.env.WEB_REPL_RENEWAL
      ? "depl " + process.env.WEB_REPL_RENEWAL
      : null;
  if (!hostname || !xReplitToken) throw new Error("Resend credentials are not configured");

  const response = await fetch(
    "https://" + hostname + "/api/v2/connection?include_secrets=true&connector_names=resend",
    {
      headers: { Accept: "application/json", X_REPLIT_TOKEN: xReplitToken },
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!response.ok) throw new Error("Unable to load Resend connector credentials");
  const data = await response.json();
  const settings = data.items?.[0]?.settings;
  if (!settings?.api_key) throw new Error("Resend connector is not configured");

  return {
    apiKey: settings.api_key,
    fromEmail: process.env.RESEND_FROM_EMAIL?.trim() || settings.from_email || DEFAULT_FROM,
  };
}

export async function getResendClient() {
  const { apiKey, fromEmail } = await getCredentials();
  return { client: new Resend(apiKey), fromEmail };
}

// Call only after the database insert succeeds. Keep applicant details in the authenticated
// admin inbox rather than placing personal information or uploaded documents in email.
export async function notifyFormSubmission(form: PublicForm, submissionId: string): Promise<void> {
  try {
    const { client, fromEmail } = await getResendClient();
    const to = process.env.FORM_NOTIFICATION_EMAIL?.trim() || DEFAULT_RECIPIENT;
    const { data, error } = await client.emails.send({
      from: fromEmail,
      to,
      subject: `Seat of Wisdom Academy — New ${form} Submission`,
      text: [
        `A new ${form.toLowerCase()} form submission has been saved.`,
        `Reference: ${submissionId}`,
        "Sign in to the school portal and open the Inquiries section to review the submission:",
        PORTAL_URL,
      ].join("\n\n"),
    });

    // Resend returns provider errors as values, not always thrown exceptions.
    if (error || !data?.id) {
      console.error(`[${form}] submission ${submissionId}: email notification was not accepted by Resend`, error?.name || "missing message ID");
      return;
    }

    console.log(`[${form}] submission ${submissionId}: email notification accepted by Resend`);
  } catch {
    // Never turn a successful database save into a failed application because email is unavailable.
    console.error(`[${form}] submission ${submissionId}: email notification failed; submission remains in the admin inbox`);
  }
}
