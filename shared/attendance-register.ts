import { validTotalSchoolDays } from "./attendance-total";
import { validRecordedAttendance } from "./assessment-progress";

export type AttendanceEntry = { studentId: string; totalDays: number; presentDays: number; absentDays: number };
export type AttendanceDrafts = Record<string, string>;

export function parsePresentDays(value: string, total: number): number | null {
  if (!validTotalSchoolDays(total) || !/^\d+$/.test(value)) return null;
  const days = Number(value);
  return Number.isSafeInteger(days) && days >= 0 && days <= total ? days : null;
}
export function savedAttendance(records: readonly AttendanceEntry[], studentIds: readonly string[], total: number): Map<string, AttendanceEntry> {
  const eligible = new Set(studentIds);
  return new Map(records.filter(r => eligible.has(r.studentId) && validRecordedAttendance(r, total)).map(r => [r.studentId, r]));
}
export function fillEmptyAttendance(drafts: AttendanceDrafts, studentIds: readonly string[], saved: ReadonlyMap<string, AttendanceEntry>, total: number): AttendanceDrafts {
  if (!validTotalSchoolDays(total)) return drafts;
  const next = { ...drafts };
  for (const id of studentIds) if (!saved.has(id) && (next[id] === undefined || next[id] === "")) next[id] = String(total);
  return next;
}
export function attendanceDraftEntries(drafts: AttendanceDrafts, studentIds: readonly string[], total: number) {
  const eligible = new Set(studentIds);
  return Object.entries(drafts).filter(([id]) => eligible.has(id)).map(([studentId, value]) => ({
    studentId, value, presentDays: parsePresentDays(value, total),
  }));
}

// Search within the selected class; name tokens may be entered in any order.
export function matchesAttendanceStudent(name: string, studentId: string, search: string): boolean {
  const normalize = (value: string) => value.toLowerCase().trim().replace(/\s+/g, " ");
  const haystack = normalize(`${name} ${studentId}`);
  return normalize(search).split(" ").every(token => haystack.includes(token));
}
