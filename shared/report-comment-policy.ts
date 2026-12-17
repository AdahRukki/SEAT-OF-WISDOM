import { REPORT_COMMENT_LIBRARY, commentById, type CommentLibraryEntry } from "./report-comment-library";
import { earlyYearsPrincipalBand, principalBand, principalVariation } from "./report-principal-comment";

const words: Record<string, string> = { ONE:"1", TWO:"2", THREE:"3", FOUR:"4", FIVE:"5", SIX:"6" };

// Use the class's stable code as well as the display name; never select
// arbitrary "secondary school" comments for an early-years learner.
export function resolveReportCommentClassCode(classId: string, className: string): string | null {
  const source = [classId, className].map(value =>
    (value || "").toUpperCase().replace(/\b(ONE|TWO|THREE|FOUR|FIVE|SIX)\b/g, key => words[key])
      .replace(/[._-]/g, " ").replace(/\s+/g, " ").trim());
  for (const raw of source) {
    const v = raw.replace(/\s+/g, " ");
    if (/\b(PRE\s*NURSERY|PLAY\s*GROUP|PLAYGROUP|PLAY|PG)\b/.test(v)) return "PG";
    let m = v.match(/\b(?:NURSERY|N)\s*([123])\b/);
    if (m) return "N" + m[1];
    m = v.match(/\b(?:KINDERGARTEN|KG)\s*([123])\b/);
    if (m) return "KG" + m[1];
    m = v.match(/\b(?:BASIC|PRIMARY|PRI|B)\s*([1-6])\b/);
    if (m) return "B" + m[1];
    m = v.match(/\b(?:JUNIOR SECONDARY|JSS|JS|J)\s*([123])\b/);
    if (m) return "J" + m[1];
    m = v.match(/\b(?:SENIOR SECONDARY|SSS|SS|S)\s*([123])\b/);
    if (m) return "S" + m[1];
  }
  return null;
}

export function getReportCommentOptions(classCode: string | null, role?: "teacher" | "principal"): CommentLibraryEntry[] {
  return classCode ? REPORT_COMMENT_LIBRARY.filter(entry =>
    entry.classCode === classCode && (!role || entry.role === role)
  ) : [];
}

export function validateReportCommentId(
  id: string, classCode: string | null, role: "teacher" | "principal",
): CommentLibraryEntry | null {
  const entry = commentById.get(id);
  return entry?.classCode === classCode && entry.role === role ? entry : null;
}

// Every supported class has automatic remarks. Manual selections still override them.
export function getSuggestedPrincipalOption(classCode: string | null, average: number, variationKey = ""): CommentLibraryEntry | null {
  if (!classCode) return null;
  const earlyYears = /^(PG|N[123]|KG[123])$/.test(classCode);
  const band = earlyYears ? earlyYearsPrincipalBand(average) : principalBand(average, classCode.startsWith("B") ? "primary" : "secondary");
  if (!band) return null;
  const options = getReportCommentOptions(classCode, "principal").filter(entry => entry.band === band.band);
  return options[principalVariation(variationKey, options.length)] || null;
}
