# Blaq report cards

The academy-wide template selection uses the existing settings table. Only the main administrator can save Blaq or Classic; all viewers refresh the selection on focus and every 15 seconds. No marks are changed when the appearance changes. Legacy unarchived results use the same historical payload builder and are marked as legacy.

First and Second Term whole-school generation automatically advances the originating academic period. Third Term retains explicit confirmation of bulk promotion before calendar advancement. The school transaction lock and expected source term/session prevent duplicate or historical advancements. Promotion retries check the session ledger first. Student and teacher report downloads use the same A4 export as the admin.

Before production, run:
```
node --import tsx --test scripts/tests/blaq-report-card.test.ts
npm run build
```
Verify both templates on admin, teacher and student dashboards; check a 16-subject A4 report, missing ratings, historical results, concurrent repeated generation, promotion retry after a failed advance and no cross-school teacher access. The branch must be integrated with the actual production head (including the more recent teacher access and student editor changes); do not switch a live server blindly to this branch. No live database changes have been performed.
