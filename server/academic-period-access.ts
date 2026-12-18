import { sql, type SQL } from "drizzle-orm";
import { mayEditAcademicPeriod, periodReadOnlyMessage, type SchoolPeriod } from "@shared/academic-period-access";

export type AcademicActor = { role: string; schoolId?: string | null };
type Connection = { execute(statement: SQL): PromiseLike<{ rows: Record<string, unknown>[] }> };
type Period = { term?: unknown; session?: unknown };

export class AcademicPeriodLocked extends Error {
  constructor(message = periodReadOnlyMessage) {
    super(message);
  }
}

// The school is taken from the authenticated account after the class scope check.
// A shared row lock lasts until the write commits. Term changes and bulk promotion
// take FOR UPDATE on this same row, so a queued write cannot cross a rollover.
export async function schoolPeriod(connection: Connection, schoolId: string, lock = false): Promise<SchoolPeriod> {
  const share = lock ? sql`FOR SHARE` : sql``;
  const { rows: [school] } = await connection.execute(sql`
    SELECT current_term AS term, current_session AS session
    FROM schools WHERE id = ${schoolId} ${share}
  `);
  const unavailable = { currentTerm: null, currentSession: null, periodClosed: true };
  if (!school) return unavailable;
  let { term, session } = school;
  if (!term && !session) {
    // A school without its own calendar follows one complete, active global pair.
    const { rows } = await connection.execute(sql`
      SELECT t.term_name AS term, s.session_year AS session
      FROM academic_sessions s JOIN academic_terms t ON t.session_id = s.id
      WHERE s.is_active AND t.is_active LIMIT 2 ${share}
    `);
    if (rows.length !== 1) return unavailable;
    ({ term, session } = rows[0]);
  }
  if (typeof term !== "string" || typeof session !== "string") return unavailable;
  const promoted = await connection.execute(sql`
    SELECT 1 FROM promotion_records WHERE school_id = ${schoolId} AND session = ${session} AND is_bulk LIMIT 1
  `);
  return { currentTerm: term, currentSession: session, periodClosed: promoted.rows.length > 0 };
}

export async function assertAcademicWrite(
  connection: Connection, actor: AcademicActor, target: Period | Period[],
) {
  if (actor?.role === "admin") return;
  if (!actor?.schoolId || !["teacher", "sub-admin"].includes(actor.role)) throw new AcademicPeriodLocked();
  const active = await schoolPeriod(connection, actor.schoolId, true);
  for (const period of Array.isArray(target) ? target : [target]) {
    if (!mayEditAcademicPeriod(actor.role, active, period?.term, period?.session)) {
      throw new AcademicPeriodLocked();
    }
  }
}

// Elective registrations apply to a whole session. Once an earlier term has data,
// changing that list could change the subjects on a released online report.
export async function assertRegistrationWrite(
  connection: Connection, actor: AcademicActor, classId: string, session: string,
) {
  if (actor?.role === "admin") return;
  if (actor?.role !== "sub-admin" || !actor.schoolId) throw new AcademicPeriodLocked();
  const active = await schoolPeriod(connection, actor.schoolId, true);
  if (!mayEditAcademicPeriod(actor.role, active, active.currentTerm, session)) throw new AcademicPeriodLocked();
  const records = await connection.execute(sql`
    SELECT 1 FROM (
      SELECT term FROM assessments WHERE class_id = ${classId} AND session = ${session}
      UNION ALL SELECT term FROM generated_report_cards WHERE class_id = ${classId} AND session = ${session}
      UNION ALL SELECT term FROM student_report_access WHERE class_id = ${classId} AND session = ${session}
    ) AS periods WHERE term <> ${active.currentTerm} LIMIT 1
  `);
  if (records.rows.length) throw new AcademicPeriodLocked(
    "These subject registrations also affect another term. Contact the main admin for corrections."
  );
}
