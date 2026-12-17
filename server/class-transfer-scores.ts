import { sql } from "drizzle-orm";
import { calculateGrade } from "../shared/schema";
import { isRecordedScore, mergeConfirmedZeroMask, SCORE_FIELDS, type ScoreValues } from "../shared/score-completion";
import type { HistoryConnection } from "./student-history";

export type CarriedScoreSummary = { copiedSubjects: number; copiedMarks: number; skippedUnmatched: number; skippedUnregistered: number; preservedDestinationMarks: number };
export function emptyCarriedScoreSummary(): CarriedScoreSummary {
  return { copiedSubjects:0, copiedMarks:0, skippedUnmatched:0, skippedUnregistered:0, preservedDestinationMarks:0 };
}

type ScoreRow = { id:string; first_ca:number|null; second_ca:number|null; exam:number|null; confirmed_zero_mask:number|null };
const values = (row?:ScoreRow):ScoreValues => row ? {firstCA:row.first_ca,secondCA:row.second_ca,exam:row.exam,confirmedZeroMask:row.confirmed_zero_mask} : {};

/** Copy only recorded marks for the exact shared subject ID. Both the student
 * move and these copies run in the same transaction. Original marks remain
 * untouched, and already-recorded destination marks always take precedence. */
export async function carryClassScores(tx: HistoryConnection, input: {studentId:string;fromClassId:string;toClassId:string;term:string;session:string}):Promise<CarriedScoreSummary> {
  const {studentId,fromClassId,toClassId,term,session}=input;
  const summary=emptyCarriedScoreSummary();
  const sourceSubjects=await tx.execute(sql`
    SELECT DISTINCT subject_id FROM assessments WHERE student_id=${studentId} AND class_id=${fromClassId}
      AND term=${term} AND session=${session} ORDER BY subject_id
  `);
  for(const item of sourceSubjects.rows as {subject_id:string}[]) {
    const subjectId=item.subject_id;
    // Same advisory key as createOrUpdateAssessment: offline replays and
    // ordinary score entry cannot overwrite the transfer's destination copy.
    const key=JSON.stringify([studentId,subjectId,term,session]);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))`);
    const source=(await tx.execute(sql`
      SELECT id,first_ca,second_ca,exam,confirmed_zero_mask FROM assessments
      WHERE student_id=${studentId} AND class_id=${fromClassId} AND subject_id=${subjectId} AND term=${term} AND session=${session}
      ORDER BY updated_at DESC NULLS LAST,id DESC LIMIT 1 FOR UPDATE
    `)).rows[0] as ScoreRow|undefined;
    const sourceMarks=values(source);
    if(!SCORE_FIELDS.some(field=>isRecordedScore(sourceMarks,field)))continue;
    const assigned=await tx.execute(sql`SELECT 1 FROM class_subjects WHERE class_id=${toClassId} AND subject_id=${subjectId} LIMIT 1`);
    if(!assigned.rows.length){summary.skippedUnmatched++;continue;}
    const optional=await tx.execute(sql`
      SELECT 1 FROM class_subject_session_settings
      WHERE class_id=${toClassId} AND subject_id=${subjectId} AND session=${session} AND is_optional=true LIMIT 1
    `);
    if(optional.rows.length){
      const registered=await tx.execute(sql`SELECT 1 FROM student_subject_registrations
        WHERE class_id=${toClassId} AND student_id=${studentId} AND session=${session}
        AND subject_ids ? ${subjectId} LIMIT 1`);
      if(!registered.rows.length){summary.skippedUnregistered++;continue;}
    }
    const destination=(await tx.execute(sql`
      SELECT id,first_ca,second_ca,exam,confirmed_zero_mask FROM assessments
      WHERE student_id=${studentId} AND class_id=${toClassId} AND subject_id=${subjectId} AND term=${term} AND session=${session}
      ORDER BY updated_at DESC NULLS LAST,id DESC LIMIT 1 FOR UPDATE
    `)).rows[0] as ScoreRow|undefined;
    const existing=values(destination);
    const incoming:ScoreValues={};
    let copied=0;
    for(const field of SCORE_FIELDS){
      if(!isRecordedScore(sourceMarks,field))continue;
      if(isRecordedScore(existing,field)){summary.preservedDestinationMarks++;continue;}
      incoming[field]=sourceMarks[field];copied++;
    }
    if(!copied)continue;
    const firstCA=incoming.firstCA??existing.firstCA??null;
    const secondCA=incoming.secondCA??existing.secondCA??null;
    const exam=incoming.exam??existing.exam??null;
    const mask=mergeConfirmedZeroMask(existing,incoming,true);
    const total=(firstCA??0)+(secondCA??0)+(exam??0);
    const grade=calculateGrade(total).grade;
    if(destination){
      await tx.execute(sql`UPDATE assessments SET first_ca=${firstCA},second_ca=${secondCA},exam=${exam},confirmed_zero_mask=${mask},
        total=${total},grade=${grade},updated_at=now() WHERE id=${destination.id}`);
    }else{
      await tx.execute(sql`INSERT INTO assessments(student_id,class_id,subject_id,term,session,first_ca,second_ca,exam,confirmed_zero_mask,total,grade)
        VALUES (${studentId},${toClassId},${subjectId},${term},${session},${firstCA},${secondCA},${exam},${mask},${total},${grade})`);
    }
    summary.copiedSubjects++;summary.copiedMarks+=copied;
  }
  return summary;
}
