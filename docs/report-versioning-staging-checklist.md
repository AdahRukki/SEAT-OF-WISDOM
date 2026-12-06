# Report-card versions: staging acceptance tests

**Run on a backed-up staging database, never directly on live school data.** No TypeScript build, deployment, database migration or browser tests have been executed by this code change.

## Initial issue and publication
- [ ] Publish a class with fully validated results and a next-term resumption date.
- [ ] Generate the first report for a student. Confirm exactly one `generated_report_cards` current record and exactly one `report_card_versions` row (version 1).
- [ ] Confirm `report_card_versions.snapshot` contains student name and ID, class, session, term, CA1, CA2, exam, subject totals/grades, class averages/positions, attendance, behavior, principal comment, resumption date and school logo/signature URLs.
- [ ] Generate the same report again. Confirm **no changes** to its official version, report timestamp, contents or notification count.
- [ ] Force a snapshot insertion failure inside a transaction. Confirm the generated marker does not persist without version 1.

## Score correction and revision
- [ ] After issuing version 1, change a mark from 55 to 85. Student's score list, View and PDF should still show 55 from version 1.
- [ ] Main admin chooses **Revise**, enters a substantive correction reason and approves. Student sees 85 and version 2 after refetch. Version 1 remains queryable by admin history.
- [ ] Re-Generate after revision. Confirm version 2 is unchanged and version 3 is **not** accidentally created.
- [ ] Ensure sub-admin cannot issue an official revision or archive a legacy report.
- [ ] Test concurrent revisions to verify the transaction lock serializes version numbers without creating two current versions.
- [ ] Attempt to modify the JSON contents, timestamp and reason of a saved version directly in staging SQL; trigger must reject. Updating current from true to false is allowed only during a revision.

## Legacy and historical records
- [ ] A report generated before snapshot support must be labeled **Legacy**, never auto-represented as the original result.
- [ ] Main admin can explicitly archive a legacy report after reviewing scores and supplying a 15+ character reason. This creates a clearly labeled **baseline from current data**, not a reconstruction of the originally printed report.
- [ ] A legacy report with missing scores cannot be archived without correcting or reconciling results.
- [ ] Verify earlier terms, promoted students, SS2 and SS3 elective combinations, and zero/F9 marks.
- [ ] Confirm versioned reports cannot be deleted individually or by bulk clear. Legacy records retain their existing delete behavior.

## Rendering and controls
- [ ] Student score list, percentage/grade summary, View report, and downloaded PDF all read the same versioned snapshot.
- [ ] Admin report View and History use the same shared report template as students for versioned reports.
- [ ] Test A4 output, principal signature, attendance ignored by class, behavioral marks, printed comment, date and school branding.
- [ ] Verify school A sub-admin cannot fetch version history or reports from school B.
- [ ] Test revoked publication: student can no longer access the issued report until republished.
- [ ] Test stale clients refreshing after a revision.

## Release gate
- [ ] Run `npm ci`, `npm run check`, `npm run build`, and browser checks with staging database.
- [ ] Verify the new migration table, unique indexes, immutable-content trigger, and production-compatible transaction driver.
- [ ] Review existing report duplicates, take a verified backup, and plan rollback before merge.
- [ ] Only after tests pass, merge PR #5 and deploy the Seat of Wisdom service alone. Do not use `pm2 restart all`.

## Limitation
The archived version freezes structured report data and image **URLs**, not a PDF file nor the image bytes. A school logo or signature file replaced at the same URL could still change appearance. If pixel-exact archival is required, store a generated PDF or content-addressed images at issue time.
