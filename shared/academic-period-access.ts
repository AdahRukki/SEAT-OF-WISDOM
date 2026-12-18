import { validAttendancePeriod } from "./attendance-total";

export type SchoolPeriod = {
  currentTerm?: string | null;
  currentSession?: string | null;
  periodClosed?: boolean;
};

export const periodReadOnlyMessage =
  "Read only. Teachers and sub-admins can edit only the school's current term and session. Contact the main admin for corrections.";

export function mayEditAcademicPeriod(
  role: string | undefined, current: SchoolPeriod | undefined,
  term: unknown, session: unknown,
): boolean {
  if (role === "admin") return true;
  return (role === "teacher" || role === "sub-admin") &&
    !!current && !current.periodClosed && validAttendancePeriod(term, session) &&
    current.currentTerm === term && current.currentSession === session;
}
