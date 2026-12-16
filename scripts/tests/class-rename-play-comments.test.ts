import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolveReportCommentClassCode, getReportCommentOptions } from "../../shared/report-comment-policy";

test("Play and Pre-Nursery use the existing PG comment library", () => {
  for (const [id, name] of [["SCH1-PLAY", "Play"], ["custom-id", "Play"], ["SCH2-PG", "Pre-Nursery"], ["custom-id", "Pre Nursery"], ["SCH3-PLAYGROUP", "Playgroup"]]) {
    assert.equal(resolveReportCommentClassCode(id, name), "PG");
  }
  assert.equal(resolveReportCommentClassCode("SCH1-N1", "Nursery 1"), "N1");
  assert.equal(resolveReportCommentClassCode("SCH1-JSS1", "JSS 1"), "J1");
  assert.ok(getReportCommentOptions("PG", "teacher").length > 0);
  assert.ok(getReportCommentOptions("PG", "principal").length > 0);
});

test("class renaming is main-admin only and updates the display name rather than its identity", () => {
  const routes = readFileSync("server/routes.ts", "utf8");
  const route = routes.slice(routes.indexOf("app.patch('/api/admin/classes/:classId/name'"), routes.indexOf("app.delete('/api/admin/classes/:classId'"));
  assert.match(route, /authenticate, requireMainAdmin/);
  assert.match(route, /db\.update\(classes\)\.set\(\{ name, updatedAt: new Date\(\) \}\)\.where\(eq\(classes\.id, classId\)\)/);
  assert.match(route, /existingLevel/);
  assert.match(route, /res\.status\(409\)/);
  const page = readFileSync("client/src/pages/admin-dashboard.tsx", "utf8");
  assert.match(page, /data-testid="rename-class-name"/);
  assert.match(page, /data-testid="save-class-name"/);
});
