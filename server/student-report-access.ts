import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { generatedReportCards as reports, studentReportAccess as access } from "@shared/schema";
import { validAttendancePeriod } from "@shared/attendance-total";
import { formatStudentName } from "@shared/student-name";
import type { db } from "./db";
import type { storage } from "./storage";

const common = {
  schoolId: z.string().uuid(), term: z.string(), session: z.string(), enabled: z.boolean(),
};
const classId = z.string().trim().min(1).max(50);
export const reportAccessRequest = z.discriminatedUnion("scope", [
  z.object({ ...common, scope: z.literal("school") }).strict(),
  z.object({ ...common, scope: z.literal("class"), classId }).strict(),
  z.object({ ...common, scope: z.literal("student"), classId, studentId: z.string().uuid() }).strict(),
]).refine(p => validAttendancePeriod(p.term, p.session));

type Change = z.infer<typeof reportAccessRequest>;
type AccessDB = Pick<typeof db, "select" | "insert" | "execute">;
type AccessStorage = Pick<typeof storage, "getStudentsByClass" | "getStudentsByClassTermSession" |
  "getCurrentAcademicInfo" | "hasBulkPromotionForSession" | "validateReportCardDataBulk" | "validateReportCardData">;

export type AvailableReport = {
  classId: string; className: string; term: string; session: string; reportId: string | null;
};

// Older clients may still request the components separately after a report is hidden.
export async function isReportHidden(database: AccessDB, studentId: string, classId: string,
  term: unknown, session: unknown): Promise<boolean> {
  if (typeof term !== "string" || typeof session !== "string" || typeof classId !== "string") return true;
  const [hidden] = await database.select({ id: access.id }).from(access).where(and(
    eq(access.studentId, studentId), eq(access.classId, classId),
    eq(access.term, term), eq(access.session, session), eq(access.mode, "hidden"),
  )).limit(1);
  return !!hidden;
}

// The student ID is always resolved from the authenticated account. Both discovery
// and opening a report use the same rule. Never infer a grant from publication alone.
export async function availableReports(database: AccessDB, studentId: string): Promise<AvailableReport[]> {
  const result = await database.execute(sql`
    WITH issued AS (
      SELECT id, class_id, term, session FROM generated_report_cards
      WHERE student_id = ${studentId} AND is_current = true
    ), decisions AS (
      SELECT class_id, term, session, mode FROM student_report_access WHERE student_id = ${studentId}
    ), periods AS (
      SELECT class_id, term, session FROM issued
      UNION SELECT class_id, term, session FROM decisions WHERE mode = 'online'
    )
    SELECT p.class_id AS "classId", c.name AS "className", p.term, p.session, i.id AS "reportId"
    FROM periods p JOIN classes c ON c.id = p.class_id
    LEFT JOIN issued i ON (i.class_id,i.term,i.session) = (p.class_id,p.term,p.session)
    LEFT JOIN decisions d ON (d.class_id,d.term,d.session) = (p.class_id,p.term,p.session)
    WHERE d.mode = 'online' OR (i.id IS NOT NULL AND (
      d.mode = 'issued' OR (d.mode IS NULL AND EXISTS (
        SELECT 1 FROM published_scores s
        WHERE (s.class_id,s.term,s.session) = (p.class_id,p.term,p.session)
      ))
    ))
    ORDER BY p.session DESC, CASE p.term WHEN 'Third Term' THEN 3 WHEN 'Second Term' THEN 2 ELSE 1 END DESC, c.name
  `);
  return result.rows as AvailableReport[];
}

export async function changeReportAccess(
  database: AccessDB, store: AccessStorage, actorId: string, input: Change,
  schoolClasses: { id: string; name: string; schoolId: string | null }[],
) {
  const { schoolId, term, session, enabled } = input;
  const targets = schoolClasses.filter(c => c.schoolId === schoolId && (input.scope === "school" || c.id === input.classId));
  if (!targets.length) return null;
  const [academic, promotion] = await Promise.all([
    store.getCurrentAcademicInfo(schoolId), store.hasBulkPromotionForSession(schoolId, session),
  ]);
  const historical = promotion.promoted || academic.currentTerm !== term || academic.currentSession !== session;
  const outcomes: { className: string; count: number; skipped: string[]; error?: string }[] = [];
  for (const cls of targets) {
    const classId = cls.id;
    const skipped: string[] = [];
    try {
      const roster = historical ? await store.getStudentsByClassTermSession(classId, term, session)
        : await store.getStudentsByClass(classId);
      const candidates = roster.filter(s => input.scope !== "student" || s.id === input.studentId);
      if (input.scope === "student" && candidates.length !== 1) return null;
      const issued = await database.select({ studentId: reports.studentId }).from(reports).where(and(
        eq(reports.classId, classId), eq(reports.term, term), eq(reports.session, session), eq(reports.isCurrent, true),
      ));
      const issuedIds = new Set(issued.map(r => r.studentId));
      const modes = new Map<string, "issued" | "online" | "hidden">();
      if (!enabled) {
        // Also close previous releases for students who have since moved.
        const previous = await database.select({ studentId: access.studentId }).from(access).where(and(
          eq(access.classId, classId), eq(access.term, term), eq(access.session, session),
        ));
        for (const row of [...previous, ...issued]) {
          if (input.scope !== "student" || row.studentId === input.studentId) modes.set(row.studentId, "hidden");
        }
      } else {
        const needsCheck = candidates.some(s => !issuedIds.has(s.id));
        const ready = needsCheck && input.scope !== "student"
          ? (await store.validateReportCardDataBulk(classId, term, session)).results : {};
        for (const student of candidates) {
          const name = formatStudentName(student.user);
          if (student.user?.isActive !== true || student.user.role !== "student") {
            skipped.push(name + " — inactive student account");
            continue;
          }
          if (issuedIds.has(student.id)) {
            modes.set(student.id, "issued");
            continue;
          }
          const check = ready[student.id] ?? await store.validateReportCardData(student.id, classId, term, session);
          if (!check.hasAllScores) {
            skipped.push(name + " — " + (check.missingSubjects.join(", ") || "no registered subjects"));
            continue;
          }
          modes.set(student.id, "online");
        }
      }
      // One atomic permission write per class. No report files, score publication,
      // promotion or changes to the school's calendar.
      if (modes.size) {
        await database.insert(access).values(Array.from(modes, ([studentId, mode]) => ({
          studentId, classId, term, session, mode, changedBy: actorId,
        }))).onConflictDoUpdate({
          target: [access.studentId, access.classId, access.term, access.session],
          set: { mode: sql`excluded.mode`, changedBy: actorId, changedAt: sql`now()` },
        });
      }
      outcomes.push({ className: cls.name, count: modes.size, skipped });
    } catch (error) {
      console.error("Could not update student report access", classId, error);
      outcomes.push({ className: cls.name, count: 0, skipped: [], error: "Access update failed. Retry this class." });
    }
  }
  return { enabled, outcomes };
}
