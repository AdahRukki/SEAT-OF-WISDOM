# Inquiry share links

The main admin can open a Contact, Admissions or Teaching application in Inquiries, then create a share link and copy it. The link opens a mobile-friendly read-only preview without portal login. It expires in seven days. Replacing or revoking the link invalidates the old token immediately on subsequent requests.

- The link is a bearer credential: forward it only to trusted recipients. The token is in the URL fragment, sent as a POST body and stored only as its SHA-256 hash on the server.
- Only main admins may create, check or revoke links. The raw token is shown once; if the dialog is closed, use Replace link to generate a new one.
- Admissions previews omit children's names, DOB, gender, previous school, home address and medical details. Contact previews show contact information and message. Careers previews show name, phone, work preferences and qualification; a CV is included only if the admin explicitly selects it. Internal notes are never shared.
- The share API is not cached or offline-queued; a revoked link cannot retrieve data again. Already downloaded files cannot be recalled.
- No external API keys or services. The only database change is a new inquiry_share_links table, created during startup. Back up the database before deploying; do not run a broad schema push.
- Verify on staging: create links for each inquiry type; open in a signed-out browser; check redaction; verify CV opt-in; revoke/replace and test the previous link; test expired, random and malformed tokens; verify non-admins cannot create/revoke; verify unrelated inquiries are never returned; inspect server logs for absence of tokens and shared content.
