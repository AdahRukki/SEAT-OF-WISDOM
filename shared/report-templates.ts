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

// One academy-wide pair; no school or class-specific overrides.
export type ReportSection = "primary" | "secondary";
export type SectionReportTemplates = Record<ReportSection, ReportTemplateId>;
export const DEFAULT_SECTION_REPORT_TEMPLATES: SectionReportTemplates = { primary: "bloom", secondary: "crest" };
export const SECTION_REPORT_TEMPLATE_KEY = "report_template_sections";

export function isSectionReportTemplates(value: unknown): value is SectionReportTemplates {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Partial<SectionReportTemplates>;
  return isReportTemplateId(candidate.primary) && isReportTemplateId(candidate.secondary);
}

export function readSectionReportTemplates(value?: string | null): SectionReportTemplates {
  if (value == null) return { ...DEFAULT_SECTION_REPORT_TEMPLATES };
  const parsed: unknown = JSON.parse(value);
  if (!isSectionReportTemplates(parsed)) throw new Error("Invalid saved report template settings");
  return { primary: parsed.primary, secondary: parsed.secondary };
}

// Use actual class IDs and display names. Stable class codes take priority.
// Unknown classes must be reviewed, not silently assigned the wrong design.
export function resolveReportSection(classId: string, className: string): ReportSection | null {
  const normalize = (s: string) => s.toUpperCase().replace(/\b(ONE|TWO|THREE|FOUR|FIVE|SIX)\b/g, word => String(["ONE","TWO","THREE","FOUR","FIVE","SIX"].indexOf(word) + 1)).replace(/[._-]+/g, " ").replace(/\s+/g, " ").trim();
  for (const source of [classId, className]) {
    const v = normalize(source || "");
    if (/\b(?:JUNIOR SECONDARY|SENIOR SECONDARY|JUNIOR HIGH|SENIOR HIGH|SECONDARY|J\s*S\s*S|S\s*S\s*S?|JS|J|S)\s*(?:[123][A-Z]?\b|$)/.test(v)) return "secondary";
    if (/\b(?:PLAY\s*GROUP|PLAY|PG|PRE\s*NURSERY|NURSERY|N|KINDERGARTEN|KG|K\s*G|BASIC|PRIMARY|PRI|GRADE|B)\s*(?:[1-6][A-Z]?\b|$)/.test(v)) return "primary";
  }
  return null;
}

export function templateForReportClass(templates: SectionReportTemplates, classId: string, className: string): ReportTemplateId | null {
  const section = resolveReportSection(classId, className);
  return section ? templates[section] : null;
}
