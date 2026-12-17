/** Canonical student display name. Student IDs remain the identity key. */
export function formatStudentName(person?: {
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
} | null): string {
  return [person?.lastName, person?.firstName, person?.middleName]
    .map(part => part?.trim()).filter(Boolean).join(" ");
}

/** Accept any name order, partial name tokens, and the student's public ID. */
export function matchesStudentNameOrId(person: Parameters<typeof formatStudentName>[0], studentId: string | null | undefined, query: string): boolean {
  const normalize = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const name = normalize(formatStudentName(person));
  const id = normalize(studentId || "");
  return words.every(word => name.includes(word) || id.includes(word));
}

/** Search an already-formatted student name or public student ID, in any token order. */
export function matchesStudentDisplayNameOrId(name: string, displayId: string | null | undefined, query: string): boolean {
  const normalize = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const searchable = normalize(name + " " + (displayId || ""));
  return normalize(query).split(/\s+/).filter(Boolean).every(word => searchable.includes(word));
}
