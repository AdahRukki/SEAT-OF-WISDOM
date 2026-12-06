# Bulk A4 report-card PDF — staging checklist

**Status:** Code added to Draft PR #5; no local/browser build, PDF render or staging database test has been completed.

## How to use
1. In Reports, **Validate & Generate** a class or school as usual.
2. Use **Go to A4 Download** from the generation summary or open **Generated Reports**.
3. Optionally filter to one class and term/session (recommended for easy printing).
4. Click **Download All A4 PDF**. It downloads **one combined PDF**, sorted by class/student, using current official issued snapshots only.

## Page format and print quality
- [ ] On staging, generate 3, 15 and 45 A4 report pages and open PDF in Chrome, Edge, Android PDF viewer and a physical printer.
- [ ] Confirm exact **A4 portrait (210 × 297 mm)**; one report per page, no blank first page and no splitting across pages.
- [ ] Verify 10–15 subjects and 20+ subjects; text remains readable even when a long report is scaled to fit.
- [ ] Check school logos, signature images, grading, full 570-comment-library selections, subject rows, resumption date, behavioral ratings and attendance; nothing is clipped or hidden.
- [ ] Verify print margins and print colors after physically printing at 100% scale.
- [ ] Confirm PDF filename uses school/class and selected term/session meaningfully; no invalid characters.
- [ ] Ensure the print button itself is not embedded in any downloaded report image.

## Filter/scope behavior
- [ ] No school selected vs one school; sub-admin must never export another branch's reports.
- [ ] Download all generated reports under the selected school, or only class/term/session currently filtered.
- [ ] Student-name search restricts the exported set as displayed.
- [ ] Sort order is stable by class and student; PDF page order matches exported rows.
- [ ] Empty filter shows a disabled download button.
- [ ] More than 80 reports are fetched securely in multiple **50-ID** requests, while PDF is created as a single document.
- [ ] Large exports (>100) remain usable in school computers; on older Android phones recommend class-by-class exports if memory is constrained.
- [ ] While generating, button indicates percentage and cannot be double-clicked into simultaneous jobs.

## Snapshot/data integrity
- [ ] After issuing an official report, edit a CA score without revising the report. Bulk PDF still contains the older **issued** marks.
- [ ] Main admin revises report with reason. New bulk PDF contains the newly approved version, while old versions are still in History.
- [ ] A legacy generated report without an issued snapshot blocks bulk download with a clear instruction to review/archive; never silently regenerate using live assessments.
- [ ] If an export request contains a non-existent or unauthorized report ID, the API fails with 404/403 rather than returning an incomplete/foreign PDF.
- [ ] If an official report is marked no longer current, reject it with 409; prevent stale-browser downloads of deleted/replaced reports.
- [ ] Revoke sub-admin Report permission, retry export API directly, and confirm 403.
- [ ] API payload is `Cache-Control: private, no-store`.

## Final release gate
- [ ] `npm ci`, `npm run check`, `npm run build`, migration checks on backup staging database.
- [ ] Test html2pdf/jsPDF worker initialization and sequential canvas conversion in real Chromium.
- [ ] Inspect actual PDF page size/page count with a PDF inspector (not visual inspection alone).
- [ ] Deploy only after QA and backup; do not use `pm2 restart all`.
