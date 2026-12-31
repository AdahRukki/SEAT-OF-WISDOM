# Website form email notifications

Careers, Contact and Admissions submissions are saved to the existing database and admin inbox before an email notification is attempted. The message contains the form type, reference ID and portal link, not applicant personal details or CV attachments.

## VPS configuration

Set these variables in the server's private environment (do not commit secrets):

```dotenv
RESEND_API_KEY=<your Resend API key>
RESEND_FROM_EMAIL=noreply@seatofwisdomacademy.com
FORM_NOTIFICATION_EMAIL=adahrukevwe@gmail.com
```

The sending domain/address must be verified in the Resend account and the key must have permission to send email. If no direct key is configured, the existing Replit Resend connector is supported when available. The default recipient is the confirmed email above. The variables can override it without a code edit.

Restart the running server using the normal deployment workflow with the updated environment. Do not replace a different production branch without verifying its deployed commit.

## Staging verification

1. Configure a private staging recipient and verified sender.
2. Submit one valid test entry through each public form (Careers, Contact, Admissions).
3. Confirm every entry is visible in the authenticated admin inbox and its alert arrives at the configured address.
4. Test missing/invalid email credentials on staging: the form must still report successful submission and the entry must be saved. Server logs report email failures.
5. Confirm invalid or bot submissions do not generate alerts.

Email delivery is best-effort. A provider failure or process restart can prevent an alert, and there is no persistent retry queue. The database remains the authoritative record. Provider acceptance does not guarantee arrival in the recipient's inbox.
