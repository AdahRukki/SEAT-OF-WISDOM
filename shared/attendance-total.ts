export const ATTENDANCE_TERMS = ["First Term", "Second Term", "Third Term"] as const;
export function validAttendancePeriod(term: unknown, session: unknown): boolean {
  return typeof term === "string" && ATTENDANCE_TERMS.some(value => value === term) &&
    typeof session === "string" && /^\d{4}\/\d{4}$/.test(session) &&
    Number(session.slice(5)) === Number(session.slice(0, 4)) + 1;
}
export function validTotalSchoolDays(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 200;
}
export function attendanceTotalKey(term: string, session: string): string {
  return `attendance_total:${session}:${term}`;
}
export function readAttendanceTotal(value: string | null | undefined): number | null {
  if (value == null) return null;
  const total = Number(value);
  if (!validTotalSchoolDays(total)) throw new Error("Invalid saved attendance total");
  return total;
}
