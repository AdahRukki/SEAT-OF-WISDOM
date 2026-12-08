export type TeacherClassAssignment = { assignedClassIds?: string[] | null; assignedClassId?: string | null };

export function teacherClassIds(account: TeacherClassAssignment): string[] {
  return account.assignedClassIds ?? (account.assignedClassId ? [account.assignedClassId] : []);
}

export function selectTeacherClassId(account: TeacherClassAssignment, requested: unknown): string | undefined {
  const ids = teacherClassIds(account);
  return typeof requested === 'string' && ids.includes(requested) ? requested : undefined;
}

export async function validateTeacherClassAssignment(
  schoolId: unknown,
  input: { assignedClassIds?: unknown; assignedClassId?: unknown },
  findClass: (id: string) => Promise<{ schoolId: string | null } | undefined>,
  existing?: TeacherClassAssignment,
) {
  if (typeof schoolId !== 'string' || !schoolId) throw new Error('Teacher requires a school');
  let ids: unknown;
  if (input.assignedClassIds !== undefined) ids = input.assignedClassIds;
  else if (input.assignedClassId !== undefined) {
    const previous = existing ? teacherClassIds(existing) : [];
    // Legacy single-class editors must not silently remove additional classes.
    if (previous.length > 1 && input.assignedClassId !== previous[0]) throw new Error('Use the multiple-class editor to change this assignment');
    ids = previous.length > 1 ? previous : [input.assignedClassId];
  } else ids = existing ? teacherClassIds(existing) : [];
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 || ids.some(id => typeof id !== 'string' || !id.trim() || id.length > 50)) {
    throw new Error('Select at least one valid class (maximum 100)');
  }
  const uniqueIds = [...new Set(ids as string[])];
  const assignedClasses = await Promise.all(uniqueIds.map(id => findClass(id)));
  if (assignedClasses.some(cls => !cls || cls.schoolId !== schoolId)) throw new Error('Every assigned class must belong to the selected school');
  return { assignedClassId: uniqueIds[0], assignedClassIds: uniqueIds };
}
