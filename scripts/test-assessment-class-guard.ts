/** Regression test: independent class-scoped assessment rows, with historical
 * cross-class writes rejected. Development DB only; creates temporary fixtures.
 * Run: npx tsx scripts/test-assessment-class-guard.ts
 */
import { db } from "../server/db";
import { storage } from "../server/storage";
import {
  schools,
  users,
  students,
  classes,
  classSubjects,
  subjects,
  assessments,
  promotionRecords,
  paymentAuditLogs,
  calendarEvents,
  studentNameChangeRequests,
  bankStatements,
  bankTransactions,
  feePaymentRecords,
} from "@shared/schema";
import { eq, inArray, like } from "drizzle-orm";

const TAG = `assess-guard-test-${Date.now()}`;
const ORPHAN_PREFIX = "assess-guard-test-%";
const CURRENT_SESSION = "2025/2026";
const PAST_SESSION = "2024/2025";
const TERM = "First Term";

let failures = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) {
    console.log(`  PASS  ${name}`);
  } else {
    failures++;
    console.error(`  FAIL  ${name}`, detail ?? "");
  }
}

/**
 * Delete every row that blocks a school delete, working from deepest dependents
 * up to the school row itself.  Each step is individually try/caught so one
 * failure never silently skips the rest.
 */
async function cleanupSchoolById(schoolId: string) {
  const steps: Array<{ name: string; fn: () => Promise<unknown> }> = [
    {
      name: "paymentAuditLogs",
      fn: () => db.delete(paymentAuditLogs).where(eq(paymentAuditLogs.schoolId, schoolId)),
    },
    {
      name: "calendarEvents",
      fn: () => db.delete(calendarEvents).where(eq(calendarEvents.schoolId, schoolId)),
    },
    {
      name: "studentNameChangeRequests",
      fn: () =>
        db
          .delete(studentNameChangeRequests)
          .where(eq(studentNameChangeRequests.schoolId, schoolId)),
    },
    {
      name: "feePaymentRecords",
      fn: () => db.delete(feePaymentRecords).where(eq(feePaymentRecords.schoolId, schoolId)),
    },
    {
      name: "bankTransactions",
      fn: () => db.delete(bankTransactions).where(eq(bankTransactions.schoolId, schoolId)),
    },
    {
      name: "bankStatements",
      fn: () => db.delete(bankStatements).where(eq(bankStatements.schoolId, schoolId)),
    },
    {
      name: "users",
      fn: () => db.delete(users).where(eq(users.schoolId, schoolId)),
    },
    {
      name: "school",
      fn: () => db.delete(schools).where(eq(schools.id, schoolId)),
    },
  ];

  for (const step of steps) {
    try {
      await step.fn();
    } catch (err) {
      console.error(`  Cleanup error (${step.name} for school ${schoolId}):`, err);
    }
  }
}

/**
 * Find and fully remove any leftover test schools from previous broken runs.
 * Called once at startup so stale rows never accumulate.
 */
async function sweepOrphansByPrefix(prefix: string) {
  const orphans = await db
    .select({ id: schools.id, name: schools.name })
    .from(schools)
    .where(like(schools.name, prefix));

  if (orphans.length === 0) return;

  console.log(`\nSweeping ${orphans.length} orphaned test school(s) from previous runs…`);
  for (const orphan of orphans) {
    console.log(`  Removing: ${orphan.name} (${orphan.id})`);
    await cleanupSchoolById(orphan.id);
  }
  console.log("  Sweep complete.\n");
}

async function main() {
  // Purge any schools left behind by previous failed/interrupted runs before
  // creating new test data.
  await sweepOrphansByPrefix(ORPHAN_PREFIX);

  // Declare all setup variables before the try so finally can guard each delete.
  let school: { id: string } | undefined;
  let user: { id: string } | undefined;
  let student: { id: string } | undefined;
  let subjA: { id: string } | undefined;
  let subjB: { id: string } | undefined;
  let subjC: { id: string } | undefined;
  let oldClassId: string | undefined;
  let newClassId: string | undefined;

  try {
    // ---------- setup ----------
    [school] = await db
      .insert(schools)
      .values({
        name: TAG,
        currentTerm: TERM,
        currentSession: CURRENT_SESSION,
      })
      .returning();

    oldClassId = `${TAG}-OLD`;
    newClassId = `${TAG}-NEW`;
    await db.insert(classes).values([
      { id: oldClassId, name: "Old Class", schoolId: school.id },
      { id: newClassId, name: "New Class", schoolId: school.id },
    ]);

    [user] = await db
      .insert(users)
      .values({
        email: `${TAG}@example.test`,
        password: "x",
        firstName: "Guard",
        lastName: "Test",
        role: "student",
        schoolId: school.id,
      })
      .returning();

    [student] = await db
      .insert(students)
      .values({
        userId: user.id,
        classId: newClassId, // already promoted to the new class
        studentId: TAG,
        parentWhatsapp: "0000000000",
      })
      .returning();

    [subjA] = await db
      .insert(subjects)
      .values({ name: `${TAG} Subject A`, code: `G${Date.now() % 100000000}` })
      .returning();
    [subjB] = await db
      .insert(subjects)
      .values({ name: `${TAG} Subject B`, code: `H${Date.now() % 100000000}` })
      .returning();
    [subjC] = await db
      .insert(subjects)
      .values({ name: `${TAG} Subject C`, code: `I${Date.now() % 100000000}` })
      .returning();

    await db.insert(classSubjects).values([oldClassId,newClassId].flatMap(classId =>
      [subjA!,subjB!,subjC!].map(subject => ({classId,subjectId:subject.id}))));
    const baseScore={studentId:student.id,subjectId:subjA.id,term:TERM,session:CURRENT_SESSION,firstCA:12,secondCA:15,exam:40};
    const old=await storage.createOrUpdateAssessment({...baseScore,classId:oldClassId},{role:"admin"},true);
    await db.insert(promotionRecords).values({schoolId:school.id,session:CURRENT_SESSION,studentId:student.id,fromClassId:oldClassId,toClassId:newClassId,isBulk:false});
    const moved=await storage.createOrUpdateAssessment({...baseScore,classId:newClassId,firstCA:18,secondCA:undefined,exam:undefined},{role:"admin"},true);
    check("different class has its own score row",moved.id!==old.id && moved.classId===newClassId);
    check("no carry-over marks",moved.secondCA===null && moved.exam===null);
    const oldRows=await db.select().from(assessments).where(eq(assessments.id,old.id));
    check("old scores unchanged",oldRows[0].firstCA===12 && oldRows[0].secondCA===15 && oldRows[0].exam===40);
    await storage.createOrUpdateAssessment({...baseScore,classId:oldClassId,subjectId:subjB.id,session:PAST_SESSION},{role:"admin"},true);
    let rejected=false;
    try{await storage.createOrUpdateAssessment({...baseScore,classId:newClassId,subjectId:subjB.id,session:PAST_SESSION},{role:"admin"},true);}catch{rejected=true;}
    check("historical cross-class save refused",rejected);

  } finally {
    // ---------- cleanup ----------
    // Per-object deletes first (fastest path when everything went smoothly).
    // Each step is individually try/caught so a failure is logged rather than
    // silently aborting the remaining deletes.
    console.log("\n── cleanup");

    if (student) {
      try { await db.delete(assessments).where(eq(assessments.studentId, student.id)); }
      catch (e) { console.error("  Cleanup error (assessments):", e); }

      try { await db.delete(promotionRecords).where(eq(promotionRecords.studentId, student.id)); }
      catch (e) { console.error("  Cleanup error (promotionRecords):", e); }

      try { await db.delete(students).where(eq(students.id, student.id)); }
      catch (e) { console.error("  Cleanup error (students):", e); }
    }

    for (const [label, subj] of [["subjA", subjA], ["subjB", subjB], ["subjC", subjC]] as const) {
      if (subj) {
        try { await db.delete(subjects).where(eq(subjects.id, subj.id)); }
        catch (e) { console.error(`  Cleanup error (${label}):`, e); }
      }
    }

    for (const [label, cid] of [["oldClass", oldClassId], ["newClass", newClassId]] as const) {
      if (cid) {
        try { await db.delete(classes).where(eq(classes.id, cid)); }
        catch (e) { console.error(`  Cleanup error (${label}):`, e); }
      }
    }

    // Safety net: delete everything tied to the school by schoolId so no
    // non-cascading FK row can block the final school delete.
    if (school) {
      await cleanupSchoolById(school.id);
    }

    console.log("  cleanup done");
  }

  if (failures > 0) {
    console.error(`\n${failures} check(s) FAILED`);
    process.exit(1);
  }
  console.log("\nAll assessment class-guard checks passed.");
  process.exit(0);
}

main().catch((err) => {
  console.error("Test run crashed:", err);
  process.exit(1);
});
