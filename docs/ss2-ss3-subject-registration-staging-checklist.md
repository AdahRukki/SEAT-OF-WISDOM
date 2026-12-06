# SS2/SS3 subject registration — staging acceptance checklist

Do not run these checks on the live database. Back up and restore a staging copy first.

## Migration and subject classification
- [ ] Starting the app creates `class_subject_session_settings` and `student_subject_registrations` without deleting scores or generated reports.
- [ ] Existing classes and academic sessions open normally; SS1 and every non-SS2/SS3 class behave as before.
- [ ] SS2/SS3 subjects default to mandatory; optional/mandatory classification affects the selected academic session **only**.
- [ ] Mark Physics optional in 2026/2027, leaving it mandatory in 2025/2026. Confirm 2025/2026 report validation and results are unaffected.
- [ ] Reassign optional categories in school 1; verify the same subject in schools 2, 3, 4 is unaffected.

## Student roster and score entry
- [ ] Mandatory subject: all eligible class students appear on the Score Entry page.
- [ ] Optional subject: only registered students appear in Score Entry. A previously scored unregistered student appears in the warning and register review, not in the editable roster.
- [ ] The student selector is **per optional subject**. Save Physics choices, then Chemistry, and confirm Physics choices remain unchanged.
- [ ] Save 0, 20, 0 for CA1, CA2, Exam; verify total 20 and correct grade. Save legitimate total 0; verify it remains visible with F9.
- [ ] Attempt an unauthorized score save through single-score POST, bulk POST, and Excel upload for an unregistered optional subject; all must reject that row without altering other marks.
- [ ] Excel single-subject and multi-subject templates contain only registered students for optional subjects, every student for mandatory subjects, and the selected academic session.
- [ ] Empty optional selection generates a valid header-only Excel sheet.
- [ ] Offline queued scores are not silently accepted when registration changed before synchronization; failures appear in the offline sync UI.

## Existing data and historical reports
- [ ] Previously recorded positive optional scores appear as suggestions in the register and are not auto-selected.
- [ ] Previously recorded zero-only rows are explicitly flagged for human review, never automatically assigned or deleted.
- [ ] Deselecting a student with positive existing marks is rejected pending review.
- [ ] A student promoted to another class still appears in the correct past class/session historical scores view when eligible.
- [ ] Report validation requires mandatory subjects plus selected optionals; blank unselected optionals are not treated as missing scores.
- [ ] Attempting to remove a subject with historical assessment rows is rejected; those assessment rows remain intact.
- [ ] Confirm no existing published PDF, score record, or activity-log record is erased during migrations.

## Security and rollout
- [ ] A sub-admin from school 1 cannot view/edit scores, register optionals, or download score sheets for another school.
- [ ] Admins can switch schools and academic sessions without accidentally carrying over unsaved selections or stale rosters.
- [ ] Run `npm ci`, `npm run check`, and `npm run build` on staging, then verify the score-entry and report screens in a browser.
- [ ] Confirm the **immutable published report snapshot** feature is implemented and validated before treating historical report stability as complete.
- [ ] Only after all checks pass, merge the pull request; deploy just the Seat of Wisdom service, not `pm2 restart all`.

## Known limitation
Existing published report cards are still assembled dynamically from current records. Session-specific subject policies protect classifications between academic years, but they are not a replacement for signed/snapshotted issued reports and a controlled correction process.
