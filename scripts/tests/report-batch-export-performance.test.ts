import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { orderReportBatch, streamReportBatches, mapReportGroups, REPORT_EXPORT_BATCH_SIZE } from "../../shared/report-export-batches";

test("large exports load small batches lazily in original student order", async () => {
  const ids = Array.from({ length: 53 }, (_, i) => String(i));
  const calls: string[][] = [];
  const stream = streamReportBatches(ids, async batch => {
    calls.push(batch);
    return orderReportBatch(batch, [...batch].reverse().map(id => ({ id })), row => row.id);
  });
  assert.equal(calls.length, 0);
  const first = await stream.next();
  assert.equal(calls.length, 1);
  assert.equal(first.value?.length, REPORT_EXPORT_BATCH_SIZE);
  const result: string[] = first.done ? [] : first.value.map(row => row.id);
  for await (const rows of stream) result.push(...rows.map(row => row.id));
  assert.deepEqual(result, ids);
  assert.deepEqual(calls.map(batch => batch.length), [12,12,12,12,5]);
});

test("missing, duplicate or unexpected report IDs cannot produce a partial download", async () => {
  assert.throws(() => orderReportBatch(["a","b"], ["a"], id => id));
  assert.throws(() => orderReportBatch(["a","b"], ["a","a"], id => id));
  assert.throws(() => orderReportBatch(["a","b"], ["a","c"], id => id));
  const stream = streamReportBatches(["a","b","c"], async batch => batch[0] === "c" ? [] : batch, 2);
  assert.deepEqual((await stream.next()).value, ["a","b"]);
  await assert.rejects(stream.next(), /No incomplete PDF/);
});

test("class requests are limited to two and results remain in queue order", async () => {
  let active = 0, peak = 0;
  const result = await mapReportGroups([5,1,3,2,4], async delay => {
    active++;
    peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, delay));
    active--;
    return delay;
  });
  assert.equal(peak, 2);
  assert.deepEqual(result, [5,1,3,2,4]);
  await assert.rejects(mapReportGroups([1,2,3], async n => {
    active++;
    try { await new Promise(resolve => setTimeout(resolve, n)); if (n === 1) throw new Error("failed"); return n; }
    finally { active--; }
  }), /failed/);
  assert.equal(active, 0);
});

test("draft batches retain authorization, roster checks and preview-only class data reuse", () => {
  const routes = readFileSync("server/routes.ts", "utf8");
  const start = routes.indexOf('app.get("/api/admin/report-card-preview-batch"');
  assert.ok(start > 0);
  const route = routes.slice(start, routes.indexOf("// Bulk PDF exports", start));
  assert.match(route, /authenticate, requirePermission\("tab_reports"\)/);
  assert.match(route, /actor.schoolId !== cls.schoolId/);
  assert.ok(route.indexOf("ids.some(id => !rosterIds.has(id))") < route.indexOf("loadDraftReportClassData("));
  assert.match(route, /preview: true, previewClassData/);
  assert.doesNotMatch(route, /\.insert\(|\.update\(|issueReportVersion\(/);
  const builder = readFileSync("server/report-card-versions.ts", "utf8");
  assert.match(builder, /options.preview && !options.legacy \? options.previewClassData/);
  assert.match(builder, /if \(!shared\) \{\s*const validation = await storage.validateReportCardData/);
  assert.match(builder, /if \(!options.preview && !validation.hasAllScores\)/);
  assert.match(builder, /shared \? shared.liveClassScores/);
});

test("PDF export processes binary images and saves only after verifying the final page count", () => {
  const renderer = readFileSync("client/src/lib/report-page-renderer.ts", "utf8");
  const exporter = readFileSync("client/src/lib/bulk-report-pdf.ts", "utf8");
  assert.match(renderer, /page.toBlob\(/);
  assert.match(renderer, /options\?\.batch && !belowTargetFontSize \? BATCH_RASTER_SCALE : RASTER_SCALE/);
  assert.match(renderer, /context.filter = "grayscale\(1\)"/);
  assert.match(exporter, /new Uint8Array\(await page.blob.arrayBuffer\(\)\)/);
  assert.match(exporter, /for await \(const reports of batches\)/);
  assert.ok(exporter.indexOf("if (completed !== total)") < exporter.indexOf("pdf!.save("));
  const client = readFileSync("client/src/lib/queryClient.ts", "utf8");
  assert.match(client, /!options\?\.readOnly && isTransportError/);
  assert.match(client, /!options\?\.readOnly && isWriteMethod/);
});
