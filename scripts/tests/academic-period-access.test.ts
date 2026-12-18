import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { AcademicPeriodLocked, assertAcademicWrite, assertRegistrationWrite } from "../../server/academic-period-access";

test("school term and session govern staff edits, including mixed batches and stale submissions", async () => {
  const pg = new PGlite();
  const db = drizzle(pg);
  try {
    await pg.exec(`
      CREATE TABLE schools(id text PRIMARY KEY, current_term text, current_session text);
      INSERT INTO schools VALUES ('4','Second Term','2026/2027'),('3','First Term','2026/2027'),('2',NULL,NULL);
      CREATE TABLE academic_sessions(id text, session_year text, is_active boolean);
      CREATE TABLE academic_terms(session_id text, term_name text, is_active boolean);
      CREATE TABLE promotion_records(school_id text, session text, is_bulk boolean);
      CREATE TABLE assessments(class_id text, term text, session text);
      CREATE TABLE generated_report_cards(class_id text, term text, session text);
      CREATE TABLE student_report_access(class_id text, term text, session text);
    `);
    const current = { term: "Second Term", session: "2026/2027" };
    const previous = { ...current, term: "First Term" };
    for (const role of ["teacher", "sub-admin"]) {
      const actor = { role, schoolId: "4" };
      await db.transaction(tx => assertAcademicWrite(tx, actor, current));
      await assertAcademicWrite(db, { ...actor, schoolId: "3" }, previous);
      for (const target of [
        previous, { ...current, session: "2025/2026" }, { ...current, term: "Third Term" },
        { term: current.term }, { session: current.session }, {}, [current, previous],
      ]) {
        await assert.rejects(assertAcademicWrite(db, actor, target), AcademicPeriodLocked);
      }
      await assert.rejects(assertAcademicWrite(db, { role }, current), AcademicPeriodLocked);
      await assert.rejects(assertAcademicWrite(db, { role, schoolId: "2" }, current), AcademicPeriodLocked);
    }
    await assertAcademicWrite(db, { role: "admin" }, previous);
    await assertAcademicWrite(db, { role: "admin" }, {});
    const staff = { role: "sub-admin", schoolId: "4" };
    await assertRegistrationWrite(db, staff, "SS2", current.session);
    await pg.exec("INSERT INTO assessments VALUES ('SS2','First Term','2026/2027')");
    await assert.rejects(assertRegistrationWrite(db, staff, "SS2", current.session), AcademicPeriodLocked);
    await assert.rejects(assertRegistrationWrite(db, staff, "SS3", "2025/2026"), AcademicPeriodLocked);
    await assertRegistrationWrite(db, { role: "admin" }, "SS2", current.session);
    await pg.exec("UPDATE schools SET current_term='Third Term' WHERE id='4'");
    await assert.rejects(assertAcademicWrite(db, staff, current), AcademicPeriodLocked);
    await pg.exec("INSERT INTO promotion_records VALUES ('4','2026/2027',true)");
    await assert.rejects(assertAcademicWrite(db, staff, { ...current, term: "Third Term" }), AcademicPeriodLocked);
    await pg.exec(`
      INSERT INTO academic_sessions VALUES ('current','2026/2027',true);
      INSERT INTO academic_terms VALUES ('current','Second Term',true);
    `);
    const globalSchool = { role:"teacher", schoolId:"2" };
    await assertAcademicWrite(db, globalSchool, current);
    await pg.exec("INSERT INTO academic_terms VALUES ('current','First Term',true)");
    await assert.rejects(assertAcademicWrite(db, globalSchool, current), AcademicPeriodLocked);
  } finally {
    await pg.close();
  }
});
