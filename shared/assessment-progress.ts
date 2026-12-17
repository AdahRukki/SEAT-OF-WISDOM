import { completionPercent } from "./score-completion";
export type ProgressCount = { saved: number; expected: number; percent: number };
export type ClassAssessmentProgress = {
  classId: string; className: string; studentCount: number; historical: boolean;
  scores: ProgressCount; attendance: ProgressCount | null; comments: ProgressCount; ratings: ProgressCount;
  commentLibraryAvailable: boolean;
};
export type AssessmentProgressReport = {
  term: string; session: string; generatedAt: string; totalSchoolDays: number | null;
  schools: { schoolId: string; schoolName: string; classes: ClassAssessmentProgress[] }[];
};
export function progressCount(saved: number, expected: number): ProgressCount {
  return { saved, expected, percent: completionPercent(saved, expected) };
}
export function countRecordedStudents<T extends { studentId: string }>(roster: ReadonlySet<string>, records: readonly T[], valid: (record: T) => boolean): ProgressCount {
  const saved = new Set(records.filter(record => roster.has(record.studentId) && valid(record)).map(record => record.studentId));
  return progressCount(saved.size, roster.size);
}
export function validRecordedAttendance(record: {totalDays: number; presentDays: number; absentDays: number}, academyTotal: number | null): boolean {
  return [record.totalDays, record.presentDays, record.absentDays].every(Number.isInteger) &&
    record.totalDays > 0 && record.totalDays <= 200 && record.presentDays >= 0 && record.absentDays >= 0 &&
    record.presentDays + record.absentDays === record.totalDays &&
    (academyTotal === null || record.totalDays === academyTotal);
}
export function aggregateProgress(counts: readonly (ProgressCount | null)[]): ProgressCount {
  return progressCount(counts.reduce((sum, count) => sum + (count?.saved ?? 0), 0),
    counts.reduce((sum, count) => sum + (count?.expected ?? 0), 0));
}

// A saved rating is complete only when all five behavioural traits have valid scores.
export function validRecordedRating(record: {attendancePunctuality: number | null; neatnessOrganization: number | null; respectPoliteness: number | null; participationTeamwork: number | null; responsibility: number | null}): boolean {
  return [record.attendancePunctuality, record.neatnessOrganization, record.respectPoliteness, record.participationTeamwork, record.responsibility]
    .every(value => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5);
}
