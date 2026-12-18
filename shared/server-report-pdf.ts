// Server PDF jobs are capped to protect the VPS. Larger selections keep the
// existing browser exporter rather than silently dropping any selected pages.
export const MAX_SERVER_REPORT_PDF_PAGES = 200;
export type ServerReportPdfRequest =
  | { kind: "official"; reportIds: string[] }
  | { kind: "draft"; term: string; session: string; students: { classId: string; studentId: string }[] };
