import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { teacherClassIds } from "../../shared/teacher-class-assignment";

test("teacher multi-class migration is additive, repeatable and preserves existing assignments", async () => {
  const source = readFileSync(new URL("../../server/index.ts", import.meta.url), "utf8");
  const migration = source.match(/ALTER TABLE users ADD COLUMN IF NOT EXISTS assigned_class_ids TEXT\[\];/);
  assert.ok(migration, "Startup migration must add the nullable class array");
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE classes (id VARCHAR(50) PRIMARY KEY);
      CREATE TABLE users (id TEXT PRIMARY KEY, assigned_class_id VARCHAR(50) REFERENCES classes(id));
      INSERT INTO classes VALUES ('jss1'), ('jss2'), ('jss3');
      INSERT INTO users VALUES ('teacher-1', 'jss1'), ('admin-1', NULL);
    `);
    await db.exec(migration[0]);
    await db.exec(migration[0]);
    const read = async (id: string) => {
      const result = await db.query<{ assignedClassId: string | null; assignedClassIds: string[] | null }>(
        'SELECT assigned_class_id AS "assignedClassId", assigned_class_ids AS "assignedClassIds" FROM users WHERE id = $1', [id]);
      return result.rows[0];
    };
    assert.deepEqual(await read("teacher-1"), { assignedClassId: "jss1", assignedClassIds: null });
    assert.deepEqual(teacherClassIds(await read("teacher-1")), ["jss1"]);
    assert.deepEqual(teacherClassIds(await read("admin-1")), []);
    await db.query("UPDATE users SET assigned_class_id = $1::TEXT, assigned_class_ids = ARRAY[$1::TEXT, $2::TEXT]::TEXT[] WHERE id = $3", ["jss2", "jss3", "teacher-1"]);
    await db.exec(migration[0]);
    assert.deepEqual(teacherClassIds(await read("teacher-1")), ["jss2", "jss3"]);
    assert.equal((await read("teacher-1")).assignedClassId, "jss2");
    assert.deepEqual(await read("admin-1"), { assignedClassId: null, assignedClassIds: null });
  } finally {
    await db.close();
  }
});
