export const REPORT_TEMPLATES = [
  { id: "bloom", name: "Bloom", description: "Clean monochrome, low toner" },
  { id: "crest", name: "Crest", description: "Decorative monochrome, formal academy style" },
  { id: "blaq", name: "Blaq", description: "Original navy and gold" },
  { id: "classic", name: "Classic", description: "Original classic report" },
] as const;
export type ReportTemplateId = typeof REPORT_TEMPLATES[number]["id"];
export function isReportTemplateId(value: unknown): value is ReportTemplateId {
  return REPORT_TEMPLATES.some(template => template.id === value);
}
export function reportTemplateId(value: unknown, fallback: ReportTemplateId = "blaq"): ReportTemplateId {
  return isReportTemplateId(value) ? value : fallback;
}
