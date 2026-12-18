# Server batch report PDF

Draft and official batch downloads/printing first request a single native, text-based A4 PDF from the VPS. The server reloads the selected authorized records, uses each existing report template, and verifies the final page count before returning a file. No grades or report versions are changed.

- Up to 200 pages per server job; one job at a time, 50-second deadline.
- A private in-memory PDF cache (32 MiB, up to six entries, five-minute TTL) is keyed by authorized actor, exact report content, order, versions and artwork. Every request rechecks access and current content.
- Browser export remains available when Chromium is unavailable, a required image cannot be embedded, the server times out, or the selection exceeds the server limit. A busy server asks the user to retry.
- PDF viewer printing may require clicking the viewer's Print button; the entire selection is one PDF. Existing per-page browser PDF export remains the fallback.

## VPS prerequisites

Install a sandbox-capable Chromium or Google Chrome binary and Times-compatible fonts (e.g. Liberation Serif). On Debian, `sudo apt-get install chromium fonts-liberation` is an example. Other distributions may require a different installation. Set `REPORT_PDF_CHROMIUM_PATH` to its absolute executable path if it is not found in the standard system locations.

The renderer keeps the Chromium sandbox enabled and uses a fresh private temporary profile and DevTools pipes, not a public debugging port. Never run Chromium with `--no-sandbox`. If the PM2 application runs as root, create a dedicated non-root system account and set its numeric UID/GID:

```bash
id sowa-pdf >/dev/null 2>&1 || sudo useradd --system --no-create-home --shell /usr/sbin/nologin sowa-pdf
export REPORT_PDF_UID="$(id -u sowa-pdf)"
export REPORT_PDF_GID="$(id -g sowa-pdf)"
export REPORT_PDF_CHROMIUM_PATH="$(command -v chromium || command -v chromium-browser || command -v google-chrome)"
```

Verify the browser supports sandboxed headless mode on the VPS (the benchmark does so). If the app runs as an ordinary non-root user, the UID/GID options are unnecessary. Use `REPORT_PDF_ENABLED=0` to turn off server rendering and retain browser export. No database migration is needed.

After a successful production build, restart PM2 with the environment: `pm2 restart seatofwisdom --update-env`, then persist the process configuration using `pm2 save`.

## Benchmark without accessing student records

Run from the repository as the same user/environment that launches PM2, before deploying:

```bash
node --import tsx scripts/benchmark-server-report-pdf.ts 50 /tmp/sowa-test-50-reports.pdf
```

The script uses fabricated students, all four templates, the bundled logo/stamp and 12- or 20-subject tables. It reports elapsed seconds, file size, and number of pages with scaled small text, checks every PDF page for the student ID, behavioural and grading keys, footer label, comments, resumption date label and promotion decision (when applicable), and optionally writes the synthetic PDF for visual review. This measures renderer speed, not live database or network time. Test an actual authorized 50-report selection after deployment; repeat the same selection to check cache benefit.

Visually inspect the whole page, especially the bottom grading key and principal stamp, on each template. A correct page count by itself does not prove that the report is complete. If Chromium cannot start with its sandbox or the page content check fails, the existing browser export remains available. Resolve the browser installation/configuration rather than weakening the sandbox. 
