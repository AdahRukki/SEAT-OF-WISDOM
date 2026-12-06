# Class-wide Score Entry progress bar — staging checks

The green percentage at the top of **Score Entry** reports the percentage of **student–subject assessment records saved on the server** for the selected class, term and academic session. It is NOT a completion percentage for each CA1/CA2/Exam component or an indication of admin approval.

## Basic progress
- [ ] Select a class with 30 eligible students and 10 mandatory subjects. The overall denominator is 300 records.
- [ ] With no saved assessments the bar shows 0%. After saving 90 unique student-subject records, it shows 30%.
- [ ] Changing the selected subject does not reset the class-wide percentage.
- [ ] Re-saving an already-recorded student-subject assessment does not add a new unit to the percentage.
- [ ] A deliberately recorded all-zero assessment counts as **one saved record** (not automatically "unrecorded").
- [ ] An unsaved score typed in the browser does not move the bar. Confirmed Save All/Excel upload increases it.
- [ ] Offline-queued records do not count until the backend has saved them, and the next refresh reports the new value.
- [ ] Failed or partially failed saves count **only successful** persisted rows. Deleting a record reduces progress.
- [ ] Open the same class on a second user's device. The first device receives the latest saved progress within approximately 15 seconds.
- [ ] Switching term, session or class loads an independent progress value.

## Senior optional subjects
- [ ] In SS2 and SS3, mandatory subjects contribute one expected record per eligible class student.
- [ ] Optional subjects contribute one expected record per registered student only. Unregistered optional scores never inflate saved progress.
- [ ] Adding/removing optional student registration changes the denominator and recalculates the bar without deleting marks.
- [ ] An optional subject with no registered students contributes 0 expected records, not phantom incomplete scores.
- [ ] SS1, JSS and primary subject rosters remain unaffected.

## Security and history
- [ ] A sub-admin cannot query progress for another school; school/class/term/session required.
- [ ] Historical class progress uses available historic roster; warning displayed because some unscored historical students may be impossible to recover without a preserved enrolment history.
- [ ] The green bar appears at the top of Score Entry before the filters, with a number above it, a smooth animated transition, and screen-reader progressbar attributes.
- [ ] Run `npm run check` and `npm run build` and test the page on staging before merging the draft PR.

## Historical-data caveat
Legacy assessments default CA1/CA2/Exam to zero. Existing assessment rows, including all-zero rows, count as saved records. That accurately measures whether a row was saved, **not** whether every CA/Exam field was deliberately filled. A separate field-level completion tracker would require explicit field entry markers and an appropriate migration/reconciliation plan.

## Scores tab class dropdown percentages
- [ ] Each class in the selected school's **Class** dropdown shows its green completion percentage alongside its name, without large record totals.
- [ ] The percentage for the currently selected class matches the overall green progress bar for the same term/session.
- [ ] Changing term/session changes percentages for all classes, not just the current class.
- [ ] Save All, Excel upload and delete refresh dropdown percentages after confirmed server changes; offline queued scores remain excluded.
- [ ] Another administrator's scores appear when the class progress list automatically refetches (at least once per minute).
- [ ] SS2/SS3 optional-subject registration affects the expected records for each class independently.
- [ ] A sub-admin cannot fetch percentages for a school they do not manage.
- [ ] Dropdown remains usable while percentages are loading or fail to load; the UI shows an ellipsis or dash, never an invented percentage.
- [ ] Verify dropdown text alignment, selected option display, and usability on a narrow mobile screen.
- [ ] Verify acceptable query performance when the school has many classes; compare against the single-class percentage for accuracy.
