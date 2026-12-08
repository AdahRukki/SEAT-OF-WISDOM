import assert from "node:assert/strict";
import test from "node:test";
import { teacherClassIds, selectTeacherClassId, validateTeacherClassAssignment } from "../../shared/teacher-class-assignment";

const classes = new Map([["a", { schoolId: "one" }], ["b", { schoolId: "one" }], ["c", { schoolId: "two" }]]);
const findClass = async (id: string) => classes.get(id);

test("existing single-class assignment still works", () => {
  assert.deepEqual(teacherClassIds({ assignedClassId: "a", assignedClassIds: null }), ["a"]);
  assert.equal(selectTeacherClassId({ assignedClassId: "a" }, "a"), "a");
});

test("multiple classes are authoritative, including revocation", () => {
  const account = { assignedClassId: "a", assignedClassIds: ["b", "c"] };
  assert.equal(selectTeacherClassId(account, "b"), "b");
  assert.equal(selectTeacherClassId(account, "c"), "c");
  assert.equal(selectTeacherClassId(account, "a"), undefined);
  assert.equal(selectTeacherClassId(account, ["b"]), undefined);
  assert.deepEqual(teacherClassIds({ assignedClassId: "a", assignedClassIds: [] }), []);
});

test("same-school classes are accepted and duplicates removed", async () => {
  assert.deepEqual(await validateTeacherClassAssignment("one", { assignedClassIds: ["a", "b", "a"] }, findClass), {
    assignedClassId: "a", assignedClassIds: ["a", "b"]
  });
});

test("unknown, cross-school, missing and malformed assignments are rejected", async () => {
  for (const input of [["a", "c"], ["missing"], [], [null], "a", null]) {
    await assert.rejects(validateTeacherClassAssignment("one", { assignedClassIds: input }, findClass));
  }
  await assert.rejects(validateTeacherClassAssignment(null, { assignedClassIds: ["a"] }, findClass));
});

test("legacy single-class writes preserve multi-class assignments or reject replacement", async () => {
  const existing = { assignedClassId: "a", assignedClassIds: ["a", "b"] };
  assert.deepEqual(await validateTeacherClassAssignment("one", { assignedClassId: "a" }, findClass, existing), existing);
  await assert.rejects(validateTeacherClassAssignment("one", { assignedClassId: "b" }, findClass, existing));
  assert.deepEqual(await validateTeacherClassAssignment("one", { assignedClassIds: ["b"] }, findClass, existing), {
    assignedClassId: "b", assignedClassIds: ["b"]
  });
});

test("moving school requires assignments valid in the new school", async () => {
  const existing = { assignedClassId: "a", assignedClassIds: ["a", "b"] };
  await assert.rejects(validateTeacherClassAssignment("two", {}, findClass, existing));
  assert.deepEqual(await validateTeacherClassAssignment("two", { assignedClassIds: ["c"] }, findClass, existing), {
    assignedClassId: "c", assignedClassIds: ["c"]
  });
});
