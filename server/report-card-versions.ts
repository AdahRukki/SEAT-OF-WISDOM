import { assertAcademicWrite, type AcademicActor } from "./academic-period-access";
import { nextTermDateKey, readNextTermDate } from "@shared/next-term-date";
import { SECTION_REPORT_TEMPLATE_KEY, readSectionReportTemplates, templateForReportClass, type ReportTemplateId } from "@shared/report-templates";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "./db";
import { storage } from "./storage";
import { loadPreservedSubjectReport } from "./report-subject-history";
import {
  assessments, attendance, classes, generatedReportCards, nonAcademicRatings, reportCardVersions,
  schools, studentReportComments, studentSubjectRegistrations, classSubjectSessionSettings, students, users, calculateGrade,
} from "@shared/schema";
import { resolveReportCommentClassCode, validateReportCommentId, getSuggestedPrincipalOption } from "@shared/report-comment-policy";
import { getPrincipalComment } from "@shared/report-principal-comment";
import { getBehavioralInterpretationText, normalizeReportRating } from "@shared/report-behavior";
import type { ReportCardParams, ReportSubjectRow } from "../client/src/lib/report-card-template";

export type IssuedReportPayload = {
  params: ReportCardParams;
  totalScore: number;
  averageScore: number;
  assessmentIds: string[];
};

export class ReportIssueError extends Error {
  constructor(message: string, public readonly status = 400) { super(message); }
}

// Request-local shared data for draft batches. Never cache marks across requests
// or use this shortcut for issuing/revising an official report.
export async function loadDraftReportClassData(classId: string, term: string, session: string) {
  const [publication, calendarSetting, templateSetting, liveSubjects, liveClassScores, registrationRows, preserved, sessionRules] = await Promise.all([
    storage.getPublishedScoreInfo(classId, term, session),
    storage.getSetting(nextTermDateKey(term, session)),
    storage.getSetting(SECTION_REPORT_TEMPLATE_KEY),
    storage.getClassSubjects(classId, session),
    db.select().from(assessments).where(and(eq(assessments.classId, classId), eq(assessments.term, term), eq(assessments.session, session))),
    db.select().from(studentSubjectRegistrations).where(and(eq(studentSubjectRegistrations.classId, classId), eq(studentSubjectRegistrations.session, session))),
    loadPreservedSubjectReport(classId, session, term),
    db.select().from(classSubjectSessionSettings).where(and(eq(classSubjectSessionSettings.classId, classId), eq(classSubjectSessionSettings.session, session))),
  ]);
  return { classId, term, session, publication, calendarSetting, templateSetting, liveSubjects, liveClassScores, registrationRows, preserved, sessionRules };
}
type DraftReportClassData = Awaited<ReturnType<typeof loadDraftReportClassData>>;

export async function buildIssuedReport(params: {
  studentId: string; classId: string; term: string; session: string;
}, options: { studentAccess?: boolean; preview?: boolean; legacy?: boolean; templateId?: ReportTemplateId; previewClassData?: DraftReportClassData } = {}): Promise<IssuedReportPayload> {
  const { studentId, classId, term, session } = params;
  const shared = options.preview && !options.legacy ? options.previewClassData : undefined;
  if (shared && (shared.classId !== classId || shared.term !== term || shared.session !== session)) throw new ReportIssueError("Report batch period mismatch");
  const publication = shared ? shared.publication : await storage.getPublishedScoreInfo(classId, term, session);
  // Old unarchived reports retain their published date; new drafts and issues use the shared calendar.
  const calendarDate = options.legacy ? null : readNextTermDate((shared ? shared.calendarSetting : await storage.getSetting(nextTermDateKey(term, session)))?.value);
  // Only the authenticated student route can supply this after a scoped grant check.
  // Unlike admin preview, online access still requires complete marks and comments.
  if (!publication && !options.preview && !options.studentAccess) throw new ReportIssueError("Publish the class scores before issuing a report");
  if (!shared) {
    const validation = await storage.validateReportCardData(studentId, classId, term, session);
    if (!options.preview && !validation.hasAllScores) throw new ReportIssueError(
      "Cannot issue an incomplete report: " + validation.missingSubjects.join(", ")
    );
  }

  const [identity] = await db.select({
    student: students, user: users, cls: classes, school: schools,
  }).from(students)
    .innerJoin(users, eq(students.userId, users.id))
    .innerJoin(classes, eq(classes.id, classId))
    .leftJoin(schools, eq(classes.schoolId, schools.id))
    .where(eq(students.id, studentId)).limit(1);
  if (!identity) throw new ReportIssueError("Student or report class not found", 404);
  // New issues and draft previews always use the saved universal section pair.
  // Explicit template IDs are reserved for restoring an existing archived design.
  let templateId = options.templateId;
  if (!templateId && !options.legacy) {
    const setting = shared ? shared.templateSetting : await storage.getSetting(SECTION_REPORT_TEMPLATE_KEY);
    const selected = templateForReportClass(readSectionReportTemplates(setting?.value), classId, identity.cls.name);
    if (!selected) throw new ReportIssueError("Cannot determine Primary or Secondary section for " + identity.cls.name + ". Review its class name/code.", 409);
    templateId = selected;
  }

  const [liveSubjects, liveStudentScores, liveClassScores, attendanceRows, behaviorRows, registrationRows, commentRows, preserved, sessionRules] = await Promise.all([
    shared ? shared.liveSubjects : storage.getClassSubjects(classId, session),
    shared ? shared.liveClassScores.filter(score => score.studentId === studentId) : db.select().from(assessments).where(and(
      eq(assessments.studentId, studentId), eq(assessments.classId, classId),
      eq(assessments.term, term), eq(assessments.session, session),
    )),
    shared ? shared.liveClassScores : db.select().from(assessments).where(and(
      eq(assessments.classId, classId), eq(assessments.term, term),
      eq(assessments.session, session),
    )),
    db.select().from(attendance).where(and(
      eq(attendance.studentId, studentId), eq(attendance.classId, classId),
      eq(attendance.term, term), eq(attendance.session, session),
    )).limit(1),
    db.select().from(nonAcademicRatings).where(and(
      eq(nonAcademicRatings.studentId, studentId), eq(nonAcademicRatings.classId, classId),
      eq(nonAcademicRatings.term, term), eq(nonAcademicRatings.session, session),
    )).limit(1),
    shared ? shared.registrationRows : db.select().from(studentSubjectRegistrations).where(and(
      eq(studentSubjectRegistrations.classId, classId),
      eq(studentSubjectRegistrations.session, session),
    )),
    db.select().from(studentReportComments).where(and(
      eq(studentReportComments.studentId, studentId),
      eq(studentReportComments.classId, classId),
      eq(studentReportComments.term, term),
      eq(studentReportComments.session, session),
    )).limit(1),
    shared ? shared.preserved : loadPreservedSubjectReport(classId, session, term),
    shared ? shared.sessionRules : db.select().from(classSubjectSessionSettings).where(and(
      eq(classSubjectSessionSettings.classId, classId),
      eq(classSubjectSessionSettings.session, session),
    )),
  ]);
  const optionalIds = new Set(sessionRules.filter(rule => rule.isOptional).map(rule => rule.subjectId));
  const classSubjects = preserved ? preserved.subjects.map(subject => ({
    ...subject, name: subject.customName ?? subject.name, isOptional: optionalIds.has(subject.id),
  })) : liveSubjects;
  const classScores = preserved?.scores ?? liveClassScores;
  const scoreRows = preserved ? preserved.scores.filter(score => score.studentId === studentId) : liveStudentScores;
  const isSeniorElective = /-SS[23]$/i.test(classId) || /S\.?S\.?S?\.?\s*[23]\b/i.test(identity.cls.name);
  const registration = registrationRows.find(row => row.studentId === studentId);
  const selectedOptionals = new Set(registration?.subjectIds || []);
  const required = classSubjects.filter(subject => {
    const recorded = scoreRows.some(row => row.subjectId === subject.id && row.firstCA != null && row.secondCA != null && row.exam != null);
    const applicable = !isSeniorElective || !subject.isOptional || selectedOptionals.has(subject.id) ||
      (options.legacy && recorded);
    return applicable && (!options.legacy || recorded);
  });
  if (required.length === 0) throw new ReportIssueError("No registered subjects for report");
  const assessmentIds: string[] = [];
  const subjects: ReportSubjectRow[] = required.map(subject => {
    const row = scoreRows.find(score => score.subjectId === subject.id);
    if (!row || row.firstCA == null || row.secondCA == null || row.exam == null) {
      throw new ReportIssueError("Missing results for " + subject.name);
    }
    assessmentIds.push(row.id);
    const firstCA = Number(row.firstCA), secondCA = Number(row.secondCA), exam = Number(row.exam);
    if (firstCA < 0 || firstCA > 20 || secondCA < 0 || secondCA > 20 || exam < 0 || exam > 60) {
      throw new ReportIssueError("Invalid marks for " + subject.name);
    }
    const total = firstCA + secondCA + exam;
    const graded = calculateGrade(total);
    const eligibleForSubject = new Set(
      registrationRows.filter(r => r.subjectIds.includes(subject.id)).map(r => r.studentId)
    );
    const peers = classScores.filter(score =>
      score.subjectId === subject.id && score.firstCA != null && score.secondCA != null && score.exam != null &&
      (!isSeniorElective || !subject.isOptional || options.legacy || eligibleForSubject.has(score.studentId))
    );
    const peerTotals = peers.map(score =>
      Number(score.firstCA ?? 0) + Number(score.secondCA ?? 0) + Number(score.exam ?? 0)
    );
    return {
      name: subject.name,
      firstCA, secondCA, exam, total,
      grade: graded.grade, remark: graded.remark,
      classAverage: peerTotals.length ? Math.round(peerTotals.reduce((a, b) => a + b, 0) / peerTotals.length * 10) / 10 : null,
      position: peers.length ? 1 + peerTotals.filter(value => value > total).length : null,
    };
  });
  const totalScore = subjects.reduce((sum, sub) => sum + sub.total, 0);
  const averageScore = Math.round((totalScore / subjects.length) * 100) / 100;
  const comparableAverages: number[] = [];
  const peerIds = new Set(classScores.map(score => score.studentId));
  for (const peerId of peerIds) {
    const peerRegistration = registrationRows.find(row => row.studentId === peerId);
    const peerSubjects = classSubjects.filter(subject => !isSeniorElective || !subject.isOptional || peerRegistration?.subjectIds.includes(subject.id));
    if (!peerSubjects.length) continue;
    const marks = peerSubjects.map(subject => classScores.find(score => score.studentId === peerId && score.subjectId === subject.id));
    if (marks.some(mark => !mark || mark.firstCA == null || mark.secondCA == null || mark.exam == null)) continue;
    comparableAverages.push(Math.round((marks.reduce((sum, mark) => sum + Number(mark!.firstCA) + Number(mark!.secondCA) + Number(mark!.exam), 0) / peerSubjects.length) * 100) / 100);
  }
  const classPosition = !options.legacy && comparableAverages.includes(averageScore)
    ? 1 + comparableAverages.filter(value => value > averageScore).length : null;
  const classCode = resolveReportCommentClassCode(classId, identity.cls.name);
  const chosenComments = commentRows[0];
  const teacherComment = chosenComments?.teacherCommentId
    ? validateReportCommentId(chosenComments.teacherCommentId, classCode, "teacher")?.text || null
    : null;
  const chosenPrincipal = chosenComments?.principalCommentId
    ? validateReportCommentId(chosenComments.principalCommentId, classCode, "principal")
    : null;
  const suggestedPrincipal = getSuggestedPrincipalOption(classCode, averageScore, studentId);
  // Principal remarks default to the approved score-based library for all levels.
  // Teacher observations still require a saved selection.
  if (!options.preview && classCode && !teacherComment) {
    throw new ReportIssueError("Select the class teacher's comment before issuing this student's report", 409);
  }

  const rating = behaviorRows[0];
  const behavior = {
    attendancePunctuality: normalizeReportRating(rating?.attendancePunctuality),
    neatnessOrganization: normalizeReportRating(rating?.neatnessOrganization),
    respectPoliteness: normalizeReportRating(rating?.respectPoliteness),
    participationTeamwork: normalizeReportRating(rating?.participationTeamwork),
    responsibility: normalizeReportRating(rating?.responsibility),
  };
  const attendanceRecord = attendanceRows[0];
  const attendanceDays = !identity.cls.ignoreAttendance && attendanceRecord?.totalDays
    ? { total: attendanceRecord.totalDays, present: attendanceRecord.presentDays } : null;
  const age = identity.student.dateOfBirth
    ? Math.max(0, Math.floor((Date.now() - new Date(identity.student.dateOfBirth).getTime()) / (365.2425 * 86400000)))
    : identity.student.age;
  const nextClass = (() => {
    const match = classId.match(/^(SCH\d+)-(JSS|SS|PRI)(\d+)$/i);
    if (!match) return "Continue to next session";
    const num = Number(match[3]), prefix = match[1], type = match[2].toUpperCase();
    if (type === "SS" && num === 3) return "Congratulations! You have successfully graduated.";
    if (type === "JSS" && num === 3) return "Promoted to S.S.S 1";
    if (type === "PRI" && num === 6) return "Promoted to J.S.S 1";
    if (num < (type === "PRI" ? 6 : 3)) {
      return type === "JSS" ? `Promoted to J.S.S ${num + 1}` :
        type === "SS" ? `Promoted to S.S.S ${num + 1}` : `Promoted to Primary ${num + 1}`;
    }
    return "Continue to next session";
  })();

  return {
    totalScore, averageScore, assessmentIds,
    params: {
      ...(templateId ? { templateId } : {}),
      studentName: [identity.user.firstName, identity.user.middleName, identity.user.lastName].filter(Boolean).join(" "),
      studentId: identity.student.studentId,
      className: identity.cls.name,
      gender: identity.student.gender || "N/A",
      ageDisplay: age == null ? "N/A" : age + " yrs",
      term, session,
      nextTermDate: calendarDate ? calendarDate + "T00:00:00.000Z" : publication?.nextTermResumes ? new Date(publication.nextTermResumes).toISOString() : null,
      logoUrl: identity.school?.logoUrl || null,
      schoolAddress: identity.school?.address || null,
      studentPhotoUrl: identity.student.profileImage || null,
      principalSignatureUrl: identity.school?.principalSignature || null,
      subjects, attendanceDays, behavioralRating: behavior,
      classPosition, classSize: classPosition ? comparableAverages.length : null,
      teacherComment,
      principalComment: chosenPrincipal?.text || suggestedPrincipal?.text || getPrincipalComment(averageScore),
      behavioralInterpretation: getBehavioralInterpretationText(behavior) || null,
      promotionText: term === "Third Term" ? nextClass : null,
    },
  };
}

// Atomically insert the official report and its first archived version.
// A failed transaction leaves neither an orphan marker nor a partial snapshot.
export async function createInitialIssuedReport(args: {
  studentId: string; classId: string; term: string; session: string;
  actorId: string; actor: AcademicActor; payload: IssuedReportPayload;
}) {
  const { studentId, classId, term, session, actorId, payload } = args;
  return db.transaction(async tx => {
    await assertAcademicWrite(tx, args.actor, args);
    const attendanceDays = payload.params.attendanceDays;
    const [report] = await tx.insert(generatedReportCards).values({
      studentId, classId, term, session,
      studentName: payload.params.studentName,
      className: payload.params.className,
      totalScore: String(payload.totalScore),
      averageScore: String(payload.averageScore),
      attendancePercentage: attendanceDays && attendanceDays.total > 0
        ? String(Math.round(attendanceDays.present / attendanceDays.total * 100)) : undefined,
      generatedBy: actorId, isCurrent: true,
    }).returning();
    await tx.insert(reportCardVersions).values({
      reportCardId: report.id,
      version: 1,
      reason: "Initial approved report issue",
      snapshot: payload as unknown as Record<string, unknown>,
      issuedBy: actorId,
      isCurrent: true,
    });
    return report;
  });
}

export async function findCurrentIssuedVersion(reportCardId: string) {
  const [version] = await db.select().from(reportCardVersions).where(and(
    eq(reportCardVersions.reportCardId, reportCardId),
    eq(reportCardVersions.isCurrent, true),
  )).limit(1);
  return version || null;
}

export async function getIssuedVersionHistory(reportCardId: string) {
  return db.select({
    id: reportCardVersions.id, version: reportCardVersions.version,
    isCurrent: reportCardVersions.isCurrent, reason: reportCardVersions.reason,
    issuedBy: reportCardVersions.issuedBy, issuedAt: reportCardVersions.issuedAt,
  }).from(reportCardVersions).where(eq(reportCardVersions.reportCardId, reportCardId))
    .orderBy(desc(reportCardVersions.version));
}

// The only operation allowed to replace a current official report version.
// An advisory lock serializes concurrent revisions; old payloads never change.
export async function issueReportVersion(args: {
  reportCardId: string;
  payload: IssuedReportPayload;
  actorId: string;
  reason: string;
  revision: boolean;
}) {
  return db.transaction(async tx => {
    await tx.execute(
      // Lock the report row so concurrent issue/revision requests serialize.
      // node-postgres and neon-serverless both support this form.
      sql`SELECT id FROM generated_report_cards WHERE id = ${args.reportCardId} FOR UPDATE`
    );
    const previous = await tx.select().from(reportCardVersions).where(and(
      eq(reportCardVersions.reportCardId, args.reportCardId),
      eq(reportCardVersions.isCurrent, true),
    )).limit(1);
    if (previous.length && !args.revision) return previous[0];
    if (!previous.length && args.revision) throw new ReportIssueError("No issued report exists to revise", 409);
    if (previous.length) {
      await tx.update(reportCardVersions).set({ isCurrent: false })
        .where(eq(reportCardVersions.id, previous[0].id));
    }
    const versions = await tx.select({ version: reportCardVersions.version })
      .from(reportCardVersions).where(eq(reportCardVersions.reportCardId, args.reportCardId));
    const versionNumber = versions.reduce((max, v) => Math.max(max, v.version), 0) + 1;
    const [issued] = await tx.insert(reportCardVersions).values({
      reportCardId: args.reportCardId,
      version: versionNumber,
      isCurrent: true,
      reason: args.reason,
      snapshot: args.payload as unknown as Record<string, unknown>,
      issuedBy: args.actorId,
    }).returning();
    return issued;
  });
}
