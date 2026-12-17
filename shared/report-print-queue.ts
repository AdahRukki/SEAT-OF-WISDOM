import { compareStudentIdNumbers } from "./student-id-order";

export type DraftPrintEntry = { studentId:string; displayId:string; name:string; classId:string; className:string };

export function draftPrintKey(entry: Pick<DraftPrintEntry,"classId"|"studentId">): string {
  return JSON.stringify([entry.classId,entry.studentId]);
}
export function updateDraftPrintQueue(previous: DraftPrintEntry[], entries: DraftPrintEntry[], checked: boolean): DraftPrintEntry[] {
  const next = new Map(previous.map(entry=>[draftPrintKey(entry),entry]));
  for (const entry of entries) {
    const key=draftPrintKey(entry);
    if(checked) next.set(key,entry); else next.delete(key);
  }
  return [...next.values()].sort((a,b)=>compareStudentIdNumbers(a.displayId,b.displayId) || a.name.localeCompare(b.name) || a.classId.localeCompare(b.classId) || a.studentId.localeCompare(b.studentId));
}
