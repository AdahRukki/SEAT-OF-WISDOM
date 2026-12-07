# Student balance Word download

Finance → Payment Ledger → Download student balances (Word).
Select a school, term and session and clear any confirmation-date range.
The report respects class, name, student-type and payment-status filters.
Payment-status filters use the same total-confirmed-payment basis as the report.

The A4 report groups students by class and uses full names. Its balance equals
verified assigned tuition after applicable discounts minus ALL confirmed
payments allocated to that student in the selected school, term and session,
rounded in kobo and floored at zero. It includes active students with at least
one confirmed payment and a positive verified balance. Zero-payment, fully
covered, overpaid and unverified-charge rows are excluded. Pending payments do
not count. The regular tuition ledger, finance cards and stored payment purposes
are unchanged. No database or financial records are modified.

Tests cover generated DOCX amounts, total-paid filters, exclusion rules, full
names, class/name ordering and report grand totals.
