import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

test("draft and official batch reports can print selected students directly",()=>{
  for (const [path,handler,testId] of [
    ["client/src/components/draft-report-preview.tsx","downloadSelectedDrafts(true)","draft-print-selected"],
    ["client/src/components/report-card-management.tsx","handleDownloadAllA4Reports(selectedPrintReports, true)","generated-print-selected"],
  ]) {
    const source=readFileSync(path,"utf8");
    assert.ok(source.includes(handler));
    assert.ok(source.includes('data-testid="'+testId+'"'));
    assert.ok(source.includes("if (print) printWindow = openBatchReportPrintWindow()"));
    assert.ok(source.includes("Download selected A4 PDF"));
  }
});
test("batch printing waits for all A4 pages and retains the PDF download path",()=>{
  const source=readFileSync("client/src/lib/bulk-report-pdf.ts","utf8");
  assert.ok(source.includes("@page{size:A4 portrait;margin:0}"));
  assert.ok(source.includes(".report-sheet:not(:last-child){break-after:page;page-break-after:always}"));
  assert.ok(source.includes("await image.decode()"));
  assert.ok(source.indexOf('doc.body.classList.add("ready")') > source.indexOf("await image.decode()"));
  assert.ok(source.includes("printWindow.print()"));
  assert.ok(source.includes('pdf!.save(safeFilename(filename) + ".pdf")'));
});
