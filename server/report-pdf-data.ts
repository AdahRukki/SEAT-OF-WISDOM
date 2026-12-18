import { and, eq, inArray } from "drizzle-orm";
import { db } from "./db";
import { storage } from "./storage";
import { classes, generatedReportCards, reportCardVersions } from "@shared/schema";
import { formatStudentName } from "@shared/student-name";
import { buildIssuedReport, loadDraftReportClassData, ReportIssueError } from "./report-card-versions";
import type { ReportCardParams } from "../client/src/lib/report-card-template";
import { ServerPdfUnavailable } from "./report-pdf-chromium";

type Actor = { id: string; role: string; schoolId?: string | null };
export type ReportPdfSnapshot = { reportId: string; studentName: string; className: string; term: string; session: string; version: number; params: ReportCardParams };

// Bounds the amount of archived JSON held by the VPS job, even when an old
// snapshot contains an inline photograph or stamp instead of an asset URL.
const MAX_SNAPSHOT_BYTES = 64 * 1024 * 1024;
function snapshotBudget() {
  let bytes = 0;
  return (params:ReportCardParams) => {
    bytes += Buffer.byteLength(JSON.stringify(params));
    if (bytes > MAX_SNAPSHOT_BYTES) throw new ServerPdfUnavailable("Selected snapshots exceed the server memory limit");
  };
}
function checkSignal(signal?:AbortSignal) {
  if (signal?.aborted) throw new ServerPdfUnavailable("Server PDF batch cancelled");
}

/** Read precisely the selected current archived versions; never regenerate. */
export async function loadOfficialPdfSnapshots(actor: Actor, reportIds: string[], signal?:AbortSignal): Promise<ReportPdfSnapshot[]> {
  const uniqueIds = Array.from(new Set(reportIds));
  const result: ReportPdfSnapshot[] = [];
  const charge = snapshotBudget();
  for (let offset=0; offset<uniqueIds.length; offset+=25) {
    checkSignal(signal);
    const ids=uniqueIds.slice(offset,offset+25);
    const rows = await db.select({
      report: generatedReportCards, version: reportCardVersions, schoolId: classes.schoolId,
    }).from(generatedReportCards)
      .innerJoin(classes, eq(generatedReportCards.classId, classes.id))
      .leftJoin(reportCardVersions, and(eq(reportCardVersions.reportCardId, generatedReportCards.id), eq(reportCardVersions.isCurrent, true)))
      .where(inArray(generatedReportCards.id, ids));
    if (rows.length !== ids.length) throw new ReportIssueError("One or more selected reports no longer exist. Refresh the list.", 404);
    if (rows.some(row => !row.report.isCurrent)) throw new ReportIssueError("One or more selected reports are no longer current. Refresh the list.", 409);
    if (actor.role !== "admin" && rows.some(row => !actor.schoolId || row.schoolId !== actor.schoolId)) {
      throw new ReportIssueError("One or more selected reports belong to another school.", 403);
    }
    const missing = rows.filter(row => !row.version || !row.version.snapshot || typeof row.version.snapshot !== "object" || !("params" in row.version.snapshot));
    if (missing.length) throw new ReportIssueError(missing.length + " selected report(s) have no official snapshot. Review and archive these legacy reports first.", 409);
    const byId = new Map(rows.map(row => [row.report.id, row]));
    for(const id of ids) {
      const row = byId.get(id)!;
      const params = (row.version!.snapshot as { params: ReportCardParams }).params;
      if (!params || !Array.isArray(params.subjects)) throw new ReportIssueError("Invalid archived report contents for " + row.report.studentName, 409);
      charge(params);
      result.push({ reportId:id, studentName:row.report.studentName, className:row.report.className, term:row.report.term, session:row.report.session, version:row.version!.version, params });
    }
  }
  return result;
}

/** Authorize every class and roster before reading individual draft marks.
 * Group by class so historical/active roster, peer statistics and settings are
 * loaded once per class for the entire selected batch, not once per student.
 */
export async function loadDraftPdfSnapshots(actor: Actor, term: string, session: string, entries: {classId:string; studentId:string}[], signal?:AbortSignal): Promise<ReportPdfSnapshot[]> {
  const groups = new Map<string, string[]>();
  for (const { classId, studentId } of entries) {
    const ids = groups.get(classId) ?? [];
    if (ids.includes(studentId)) throw new ReportIssueError("The same report was selected twice.");
    ids.push(studentId);
    groups.set(classId, ids);
  }
  const validated: {classId:string; ids:string[]; rosterById:Map<string,{user:Parameters<typeof formatStudentName>[0]}>}[] = [];
  for (const [classId, ids] of groups) {
    checkSignal(signal);
    const cls = await storage.getClassById(classId);
    if (!cls || (actor.role !== "admin" && (!actor.schoolId || actor.schoolId !== cls.schoolId))) throw new ReportIssueError("Class is outside your school", 403);
    const academic = await storage.getCurrentAcademicInfo(cls.schoolId || undefined);
    const promoted = cls.schoolId ? await storage.hasBulkPromotionForSession(cls.schoolId, session) : { promoted: false };
    const historical = promoted.promoted || academic.currentSession !== session || academic.currentTerm !== term;
    const roster = historical ? await storage.getStudentsByClassTermSession(classId, term, session) : await storage.getStudentsByClass(classId);
    const rosterById = new Map(roster.map(student => [student.id, student]));
    if (ids.some(id => !rosterById.has(id))) throw new ReportIssueError("A selected student is not in this class and period. Refresh the roster.", 404);
    validated.push({ classId, ids, rosterById });
  }
  const reports = new Map<string, ReportPdfSnapshot>();
  const charge = snapshotBudget();
  for (const { classId, ids, rosterById } of validated) {
    checkSignal(signal);
    const previewClassData = await loadDraftReportClassData(classId, term, session);
    // Only two reports are built at a time; protect the PostgreSQL connection pool.
    for (let offset = 0; offset < ids.length; offset += 2) {
      checkSignal(signal);
      const pair = await Promise.allSettled(ids.slice(offset, offset+2).map(async studentId => {
        try {
          const payload = await buildIssuedReport({ classId, term, session, studentId }, { preview: true, previewClassData });
          const params = payload.params;
          const reportId = JSON.stringify([classId, studentId]);
          return { reportId, studentName: params.studentName, className: params.className, term, session, version: 0, params };
        } catch (error) {
          if (error instanceof ReportIssueError) throw new ReportIssueError(formatStudentName(rosterById.get(studentId)!.user) + ": " + error.message, error.status);
          throw error;
        }
      }));
      for (const item of pair) {
        if (item.status === "rejected") throw item.reason;
        charge(item.value.params);
        reports.set(item.value.reportId, item.value);
      }
    }
  }
  return entries.map(entry => reports.get(JSON.stringify([entry.classId, entry.studentId]))!);
}
