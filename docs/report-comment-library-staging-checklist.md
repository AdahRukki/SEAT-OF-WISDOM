# Report-card comment library — staging acceptance checklist

The approved source is `Seat_of_Wisdom_Report_Card_Comment_Library_Playgroup_to_SS3.docx` (2026/2027 working edition). All **570 distinct comments** were imported into `shared/report-comment-library.ts` with stable IDs, divided into 20 teacher and 10 principal options for each of 19 classes.

## Library and class relevance
- [ ] Verify option counts and exact text against the original Word document for Playgroup, Nursery 1–3, KG 1–3, Basic 1–6, JSS 1–3, SS 1–3.
- [ ] Check examples PG-T01, N2-T07, KG3-P05, B4-T08, J2-P03 and S3-P10 for exact wording.
- [ ] A Nursery 1 student must not see SS or Basic teacher comments. A wrong-class comment ID is rejected server-side.
- [ ] Two school branches with the same class level share the approved library but have entirely separate selections and students.
- [ ] Test display name variants and code mappings (e.g. SCH1-KG1, Kindergarten One, Basic 4, Primary Four, JS3, SS3). Unrecognized class levels show an error, not invented comments.

## Selecting and saving
- [ ] In Scores tab, choose term/session/class; open **Manage comments**. Confirm only that class's 20 teacher options are offered.
- [ ] Choose a teacher comment for a student, save, refresh, and verify the same ID/text persists for that student/class/term/session.
- [ ] In Report Card Management, review teacher comments and choose among that class's 10 principal remarks.
- [ ] Principal changes are main-admin only, including a direct API test. A teacher/sub-admin cannot bypass by sending `role:principal`.
- [ ] Teacher selection is not duplicated by subject; switching English to Mathematics preserves the same class-teacher comment.
- [ ] Clearing a selection sets it to null (does not delete other comments or affect another term).
- [ ] Audit log records actor, student, period, comment ID and action, without copying unrelated private student data.
- [ ] Repeat the previous steps for a historical class/session and a promoted student with recorded results.

## Suggested principal remarks
- [ ] For Basic/JSS/SS, verify the displayed grade-based recommendation is **not** automatically saved as an administrator's manual choice.
- [ ] Main admin can override the suggestion with any appropriate class-specific principal remark.
- [ ] For Playgroup/Nursery/KG, no mark-driven recommendation is made; the administrator deliberately chooses a developmental remark.
- [ ] Selecting comments changes report readiness; Validate Class again afterwards.

## Issuance and revisions
- [ ] With missing teacher comment, a not-yet-issued report is marked incomplete; the missing remark is shown in validation.
- [ ] Early-years report also needs a manually selected principal developmental remark before issuance.
- [ ] With both scores and required comments, Generate creates an official version with **the full text** of both teacher and principal remarks.
- [ ] Student view, PDF and admin View show exactly the saved text from the issued version.
- [ ] Change the comment choice **after** version 1 is issued; the original archived version must remain unchanged.
- [ ] Main admin supplies a reason and approves revision v2; v2 shows the newly chosen text, v1 remains readable through History.
- [ ] Existing historical/legacy report records remain available. No migration auto-backfills newly authored comments into past issued reports.

## Security, performance and deployment
- [ ] Sub-admin with Scores permission can select teacher comments for their own school only.
- [ ] A sub-admin without Scores/Reports permission is denied. A sub-admin from school 1 cannot fetch school 2's student selections.
- [ ] Check a 50-student class for usable dropdowns and adequate display on Android/mobile.
- [ ] Run `npm ci`, `npm run check`, `npm run build`; test schema migration, report generation, and rollback on staging.
- [ ] Do **not** merge or deploy this draft branch until full test coverage is completed.
