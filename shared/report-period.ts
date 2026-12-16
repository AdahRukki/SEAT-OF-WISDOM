export interface ReportPeriod { term: string; session: string }
export function matchesReportPeriod(current: ReportPeriod, expected: ReportPeriod): boolean {
  return current.term === expected.term && current.session === expected.session;
}
