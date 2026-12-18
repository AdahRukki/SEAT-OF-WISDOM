import { AcademicPeriodLocked, assertAcademicWrite, type AcademicActor } from "./academic-period-access";
import { matchesReportPeriod } from "../shared/report-period";
import { connectSubjectDb, preserveSubjectReports } from "./subject-db-client";
import { loadReportPeriodSubjects, loadPreservedSubjectReport } from "./report-subject-history";
import { formatStudentName } from "../shared/student-name";
import { mergeConfirmedZeroMask } from "../shared/score-completion";
import { planStatementImport, creditDateKey, type StatementCredit, type SkippedStatementCredit } from "./statement-import-dedupe";
import { setHistoryContext, authorizeStudentMutation, lockHistorySchools, claimHistoryCommand, type HistoryContext, StudentHistoryError } from './student-history';
import { summarizeTuition } from "../shared/tuition-summary";
import { resolveHistoricalTuition } from "../shared/historical-tuition";
import { loadFinanceHistory } from "./finance-history";
import {
  schools,
  users,
  students,
  classes,
  subjects,
  classSubjects,
  classSubjectSessionSettings,
  studentSubjectRegistrations,
  studentReportComments,
  assessments,
  attendance,
  reportCardTemplates,
  generatedReportCards,
  reportCardVersions,
  promotionRecords,
  feeTypes,
  tuitionClassAmounts,
  studentFees,
  payments,
  settings,
  academicSessions,
  academicTerms,
  nonAcademicRatings,
  calendarEvents,
  passwordResetTokens,
  news,
  notifications,
  publishedScores,
  studentReportAccess,
  feePaymentRecords,
  feePaymentStudentSplits,
  paymentAuditLogs,
  paymentAllocations,
  bankStatements,
  bankTransactions,
  schoolBankAccounts,
  emailIngestState,
  emailReviewQueue,
  clearedDuplicatePairs,
  type School,
  type User,
  type Student,
  type Class,
  type Subject,
  type Assessment,
  type Attendance,
  type ReportCardTemplate,
  type GeneratedReportCard,
  type FeeType,
  type TuitionClassAmount,
  type StudentFee,
  type Payment,
  type Setting,
  type AcademicSession,
  type AcademicTerm,
  type NonAcademicRating,
  type CalendarEvent,
  type PasswordResetToken,
  type InsertPasswordResetToken,
  type InsertUser,
  type InsertStudent,
  type InsertClass,
  type InsertSubject,
  type InsertAssessment,
  type InsertAttendance,
  type InsertReportCardTemplate,
  type InsertGeneratedReportCard,
  type InsertFeeType,
  type InsertStudentFee,
  type InsertPayment,
  type InsertSetting,
  type InsertAcademicSession,
  type InsertAcademicTerm,
  type InsertNonAcademicRating,
  type InsertCalendarEvent,
  type News,
  type InsertNews,
  type Notification,
  type InsertNotification,
  type PublishedScore,
  type InsertPublishedScore,
  type StudentWithDetails,
  type StudentFeeWithDetails,
  type PaymentWithDetails,
  type FeePaymentRecord,
  type InsertFeePaymentRecord,
  type FeePaymentRecordWithDetails,
  type FeePaymentStudentSplit,
  type PaymentAuditLog,
  type InsertPaymentAuditLog,
  type BankStatement,
  type InsertBankStatement,
  type BankTransaction,
  type BankTransactionWithDetails,
  type BankTransactionAllocationSummary,
  type BankTransactionWithAllocationSummaries,
  type InsertBankTransaction,
  type SchoolBankAccount,
  type UpsertSchoolBankAccount,
  type EmailIngestState,
  type EmailReviewItem,
  type InsertEmailReviewItem,
  calculateGrade
} from "@shared/schema";
import { db } from "./db";
import { attendanceTotalKey, readAttendanceTotal, validAttendancePeriod, validTotalSchoolDays } from "../shared/attendance-total";
import { resolveReportCommentClassCode, validateReportCommentId } from "@shared/report-comment-policy";
import { eq, and, or, asc, desc, sql, inArray, ne, isNotNull, isNull, gte, lte } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import bcrypt from "bcrypt";
import crypto from "crypto";

export type TuitionRateAudit = { userId: string; schoolId: string; reason: string; actorRole?: string; actorName?: string };

export class AttendanceTotalConflict extends Error {}

export interface IStorage {
  buildTuitionResolver(allRows: any[], term?: string | null, session?: string | null): (classId: string, studentType: string | null) => number;
  // Authentication
  authenticateUser(email: string, password: string): Promise<User | null>;
  authenticateUserByStudentId(studentId: string, password: string): Promise<User | null>;
  getUserById(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  verifyPassword(email: string, password: string): Promise<boolean>;
  updateUserPassword(userId: string, newPassword: string): Promise<void>;
  
  // Password reset operations
  createPasswordResetToken(userId: string): Promise<string>;
  verifyAndUsePasswordResetToken(token: string): Promise<string | null>;
  
  // School operations
  getAllSchools(): Promise<School[]>;
  getSchoolById(id: string): Promise<School | undefined>;
  
  // Admin operations
  getAllUsers(adminOnly?: boolean): Promise<(User & { school?: School })[]>;
  createUser(userData: InsertUser): Promise<User>;
  deleteUser(userId: string): Promise<void>;
  updateUserPermissions(userId: string, permissions: string[]): Promise<User>;
  updateSchoolLogo(schoolId: string, logoUrl: string): Promise<School>;
  updateSchoolPrincipalSignature(schoolId: string, signatureUrl: string): Promise<School>;
  createStudent(studentData: InsertStudent, history?: HistoryContext): Promise<Student>;
  updateStudent(studentId: string, updateData: Partial<InsertStudent>, history?: HistoryContext, accountActive?: boolean): Promise<Student>;
  updateStudentProfileImage(studentId: string, profileImagePath: string): Promise<Student>;
  getStudent(studentId: string): Promise<Student | undefined>;
  createClass(classData: InsertClass): Promise<Class>;
  deleteClass(classId: string): Promise<void>;
  createSubject(subjectData: InsertSubject): Promise<Subject>;
  assignSubjectToClass(classId: string, subjectId: string): Promise<void>;
  removeSubjectFromClass(classId: string, subjectId: string): Promise<void>;
  
  // Data retrieval (school-aware)
  getAllClasses(schoolId?: string): Promise<(Class & { school: School })[]>;
  getAllSubjects(): Promise<Subject[]>;
  updateSubject(id: string, name: string): Promise<Subject>;
  getInactiveStudentsWithDetails(schoolId?: string): Promise<StudentWithDetails[]>;
  getStudentsByClass(classId: string): Promise<StudentWithDetails[]>;
  getStudentByUserId(userId: string): Promise<StudentWithDetails | undefined>;
  getAllStudentsWithDetails(schoolId?: string): Promise<StudentWithDetails[]>;
  getClassSubjects(classId: string, session?: string): Promise<(Subject & { customName: string | null; isOptional: boolean })[]>;
  updateClassSubjectCustomName(classId: string, subjectId: string, customName: string | null): Promise<void>;
  updateClassIgnoreAttendance(classId: string, ignoreAttendance: boolean): Promise<void>;
  getClassAssessments(classId: string, subjectId: string, term: string, session: string): Promise<(Assessment & { student: StudentWithDetails })[]>;
  
  // Assessment operations
  getScoreSubjectRegistration(classId: string, subjectId: string, session: string): Promise<{ isOptional: boolean; studentIds: string[] }>;
  createOrUpdateAssessment(assessmentData: InsertAssessment, actor: AcademicActor, explicitScores?: boolean): Promise<Assessment>;
  deleteAssessment(assessmentId: string, actor: AcademicActor): Promise<void>;
  getStudentAssessments(studentId: string, term: string, session: string, classId?: string): Promise<(Assessment & { subject: Subject })[]>;
  getAssessmentsByClassTermSession(classId: string, term: string, session: string): Promise<(Assessment & { subject: Subject })[]>;
  getStudentsByClassTermSession(classId: string, term: string, session: string): Promise<StudentWithDetails[]>;
  getStudentsByClassTermSessionForFinance(classId: string, term: string, session: string): Promise<StudentWithDetails[]>;
  getStudentEnrolledClasses(studentId: string): Promise<Class[]>;
  
  // Non-academic rating operations
  createOrUpdateNonAcademicRating(ratingData: InsertNonAcademicRating, actor: AcademicActor): Promise<NonAcademicRating>;
  getNonAcademicRatingsByClass(classId: string, term: string, session: string): Promise<NonAcademicRating[]>;
  getNonAcademicRatingByStudent(studentId: string, classId: string, term: string, session: string): Promise<NonAcademicRating | undefined>;
  
  // Calendar operations
  createCalendarEvent(eventData: InsertCalendarEvent): Promise<CalendarEvent>;
  getCalendarEvents(schoolId?: string): Promise<CalendarEvent[]>;
  
  // News operations
  createNews(newsData: InsertNews): Promise<News>;
  getAllNews(limit?: number): Promise<(News & { author: Omit<User, 'password' | 'passwordUpdatedAt'> })[]>;
  getAllPublishedNews(): Promise<(News & { author: Omit<User, 'password' | 'passwordUpdatedAt'> })[]>;
  deleteNews(newsId: string): Promise<void>;
  
  // Notification operations
  createNotification(userId: string, message: string): Promise<Notification>;
  createNotificationForAllStudents(message: string, schoolId?: string): Promise<Notification[]>;
  getNotificationsByUser(userId: string): Promise<Notification[]>;
  getUnreadNotificationCount(userId: string): Promise<number>;
  markNotificationAsRead(notificationId: string): Promise<Notification>;
  
  // Published Scores operations
  publishScores(classId: string, term: string, session: string, publishedBy: string, nextTermResumes: Date): Promise<void>;
  unpublishScores(classId: string, term: string, session: string): Promise<void>;
  checkIfScoresPublished(classId: string, term: string, session: string): Promise<boolean>;
  getPublishedScoreInfo(classId: string, term: string, session: string): Promise<PublishedScore | undefined>;
  getPublishedScoresByClass(classId: string): Promise<any[]>;
  
  // Report card templates
  createReportCardTemplate(templateData: InsertReportCardTemplate): Promise<ReportCardTemplate>;
  getReportCardTemplates(): Promise<ReportCardTemplate[]>;
  getDefaultReportCardTemplate(): Promise<ReportCardTemplate | undefined>;
  
  // Financial management
  createFeeType(feeTypeData: InsertFeeType): Promise<FeeType>;
  getFeeTypes(schoolId?: string): Promise<FeeType[]>;
  getFeeTypeById(id: string): Promise<FeeType | undefined>;
  updateFeeType(id: string, data: Partial<InsertFeeType>): Promise<FeeType>;
  deleteFeeType(id: string): Promise<void>;
  getTuitionClassAmounts(feeTypeId: string, term?: string, session?: string): Promise<TuitionClassAmount[]>;
  upsertTuitionClassAmounts(feeTypeId: string, amounts: { classId: string; amount: string; studentType?: string | null }[], term?: string, session?: string, audit?: TuitionRateAudit): Promise<TuitionClassAmount[]>;
  
  assignFeesToStudent(studentId: string, feeTypeId: string, term: string, session: string, amount?: number): Promise<StudentFee>;
  assignFeeToClass(classId: string, feeTypeId: string, term: string, session: string, dueDate: string, notes?: string): Promise<StudentFee[]>;
  getStudentFees(studentId: string, term?: string, session?: string, classId?: string): Promise<StudentFeeWithDetails[]>;
  getAllStudentFees(schoolId?: string, term?: string, session?: string): Promise<StudentFeeWithDetails[]>;
  updateStudentFeeStatus(id: string, status: string): Promise<StudentFee>;
  
  recordPayment(paymentData: InsertPayment): Promise<Payment>;
  getPayments(studentId?: string, studentFeeId?: string, schoolId?: string, term?: string, session?: string, classId?: string): Promise<PaymentWithDetails[]>;
  getPaymentById(id: string): Promise<PaymentWithDetails | undefined>;
  createFeePaymentWithSplits(record: Omit<InsertFeePaymentRecord, 'studentId'>, splits: Array<{ studentId: string; amount: number }>): Promise<FeePaymentRecord>;
  getSplitsForPaymentRecord(paymentRecordId: string): Promise<FeePaymentStudentSplit[]>;
  // Task #128 phase 2
  rescanStatementForDuplicates(statementId: string): Promise<{ scanned: number; newlyFlagged: number; unchanged: number; flaggedTransactionIds: string[] }>;
  recordClearedDuplicatePair(kind: 'transaction' | 'payment', idA: string, idB: string, userId: string | null): Promise<void>;
  isClearedDuplicatePair(kind: 'transaction' | 'payment', idA: string, idB: string): Promise<boolean>;
  getStudentPaymentHistory(studentId: string, schoolId: string, status?: string, term?: string, session?: string): Promise<Array<{
    id: string;
    paymentRecordId: string;
    amount: string;
    purpose: string | null;
    paymentMethod: string | null;
    reference: string | null;
    status: string;
    paymentDate: string | null;
    createdAt: string | null;
    confirmedAt: string | null;
    isSplit: boolean;
  }>>;
  
  getStudentPaymentLedger(schoolId: string, classId?: string, term?: string, session?: string, confirmedFrom?: string, confirmedTo?: string): Promise<{
    entries: {
      studentDbId: string;
      studentId: string;
      firstName: string; middleName?: string | null;
      lastName: string;
      className: string;
      classId: string;
      parentWhatsapp: string | null;
      /** 'new' | 'returning' — effective type for the requested term/session */
      studentType: string;
      totalPaid: number;
      tuitionPaid: number;
      nonTuitionPaid: number;
      tuitionKnown: boolean;
      discountKnown: boolean;
      tuitionSource: string;
      tuitionReason?: string | null;
      historicalDiscountNote?: string | null;
      accountActive?: boolean;
      totalAssigned: number;
      tuitionAssigned: number;
      balance: number;
      paymentCount: number;
      lastPaymentDate: string | null;
      lastConfirmedAt: string | null;
    }[];
    meta: {
      hasTuitionFeeType: boolean;
      hasGlobalTuition: boolean;
      hasScopedTuition: boolean;
    };
  }>;
  getPaymentBroadsheet(schoolId: string, term: string, session: string, confirmedFrom?: string, confirmedTo?: string): Promise<{
    classes: Array<{
      classId: string;
      className: string;
      students: Array<{
        studentId: string;
        firstName: string; middleName?: string | null;
        lastName: string;
        sowaId: string;
        totalAssigned: number;
        totalPaid: number;
        balance: number;
        status: 'paid' | 'partial' | 'unpaid' | 'unverified';
        tuitionKnown?: boolean; tuitionSource?: string; tuitionReason?: string | null;
      }>;
      classTotals: { totalAssigned: number; totalPaid: number; balance: number };
    }>;
    grandTotal: { totalAssigned: number; totalPaid: number; balance: number };
  }>;
  getStudentTuitionBalances(schoolId: string, term: string, session: string): Promise<{
    studentDbId: string;
    tuitionAssigned: number;
    tuitionPaid: number;
  }[]>;
  getFinancialSummary(schoolId?: string, term?: string, session?: string): Promise<{
    totalFees: number;
    totalPaid: number;
    totalPending: number;
    totalOverdue: number;
    totalRevenue: number;
    actualTuitionCollected: number;
    totalOutstanding: number;
    collectionRate: number | null;
    studentsOwing: number;
    totalPosFees: number;
    /** Per-type tuition breakdown — new vs returning students */
    typeBreakdown: {
      new:       { totalFees: number; actualCollected: number; studentsOwing: number };
      returning: { totalFees: number; actualCollected: number; studentsOwing: number };
    };
  }>;
  getTuitionCollectionByClass(schoolId: string, term?: string, session?: string): Promise<Array<{
    classId: string;
    className: string;
    activeStudentCount: number;
    expectedTuition: number;
    tuitionCollected: number;
    collectionRate: number | null;
  }>>;

  // Settings operations
  getSetting(key: string): Promise<Setting | undefined>;
  setSetting(key: string, value: string): Promise<Setting>;

  // Current academic info
  getCurrentAcademicInfo(schoolId?: string): Promise<{
    currentSession: string | null;
    currentTerm: string | null;
  }>;
  advanceAcademicTermForSchool(schoolId: string, history?: HistoryContext, expected?: { term: string; session: string }): Promise<{ newTerm: string; newSession: string; unchanged?: boolean }>;

  // Academic sessions and terms management
  createAcademicSession(sessionData: InsertAcademicSession): Promise<AcademicSession>;
  getAcademicSessions(): Promise<AcademicSession[]>;
  getActiveAcademicSession(): Promise<AcademicSession | undefined>;
  setActiveAcademicSession(sessionId: string): Promise<AcademicSession>;
  
  createAcademicTerm(termData: InsertAcademicTerm): Promise<AcademicTerm>;
  getAcademicTerms(sessionId?: string): Promise<AcademicTerm[]>;
  getActiveTerm(): Promise<AcademicTerm | undefined>;
  setActiveTerm(termId: string): Promise<AcademicTerm>;
  
  // Academic calendar management
  initializeAcademicCalendar(): Promise<{ session: string; term: string }>;
  advanceAcademicTerm(): Promise<{ newTerm: string; newSession: string }>;
  
  // Student promotion system
  promoteStudentsToNextClass(currentClassId: string, nextClassId: string, studentIds: string[]): Promise<void>;
  hasBulkPromotionForSession(schoolId: string, session: string): Promise<{ promoted: boolean; promotedAt: Date | null; count: number }>;
  recordPromotions(rows: { schoolId: string; session: string; studentId: string; fromClassId: string; toClassId: string; isBulk: boolean; promotedBy?: string }[]): Promise<void>;
  executeBulkPromotion(args: { schoolId: string; session: string; term?: string; promotedBy?: string; history?: HistoryContext; promotions: { currentClassId: string; nextClassId: string; studentIds: string[] }[] }): Promise<{ totalPromoted: number; totalGraduated: number }>;
  markStudentsAsGraduated(studentIds: string[], session?: string, term?: string): Promise<void>;
  markStudentsAsWithdrawn(studentIds: string[], history?: HistoryContext): Promise<void>;
  getStudentSchoolIds(studentIds: string[]): Promise<{ id: string; schoolId: string | null }[]>;
  getGraduatedStudents(schoolId?: string): Promise<StudentWithDetails[]>;
  getWithdrawnStudents(schoolId?: string): Promise<StudentWithDetails[]>;
  getPromotionMismatches(schoolId: string, term: string, session: string): Promise<{
    mismatched: Array<{ id: string; studentId: string; firstName: string | null; middleName: string | null; lastName: string | null; currentClassId: string; currentClassName: string; resolvedClassId: string; resolvedClassName: string; status: string }>;
    noHistory: Array<{ id: string; studentId: string; firstName: string | null; middleName: string | null; lastName: string | null; currentClassId: string; currentClassName: string; status: string }>;
  }>;
  rollbackStudentClasses(moves: { studentId: string; targetClassId: string }[], history?: HistoryContext): Promise<number>;
  reorderClasses(schoolId: string, orderedClassIds: string[]): Promise<void>;
  
  // Attendance tracking
  getStudentAttendance(studentId: string, term?: string, session?: string): Promise<Attendance[]>;
  getClassAttendance(classId: string, term: string, session: string): Promise<(Attendance & { student: StudentWithDetails })[]>;
  setAcademyAttendanceTotal(term: string, session: string, totalDays: number): Promise<{ totalDays: number; updatedCount: number }>;
  upsertAttendance(attendanceData: InsertAttendance, actor: AcademicActor, requireAcademyTotal?: boolean): Promise<Attendance>;
  getAttendanceByStudent(studentId: string, term: string, session: string, classId?: string): Promise<Attendance | undefined>;

  // Report Card operations
  getAllGeneratedReportCards(schoolId?: string): Promise<GeneratedReportCard[]>;
  getGeneratedReportCardsByStudent(studentId: string): Promise<GeneratedReportCard[]>;
  getGeneratedReportCardsByClass(classId: string): Promise<GeneratedReportCard[]>;
  hasGeneratedReportCard(studentId: string, classId: string, term: string, session: string): Promise<boolean>;
  createGeneratedReportCard(reportCardData: InsertGeneratedReportCard, actor: AcademicActor): Promise<GeneratedReportCard>;
  deleteGeneratedReportCard(reportCardId: string, actor: AcademicActor): Promise<void>;
  clearGeneratedReportCards(opts: { schoolId: string; classId?: string; term?: string; session?: string }, actor: AcademicActor): Promise<number>;
  validateReportCardData(studentId: string, classId: string, term: string, session: string): Promise<{ hasAllScores: boolean; hasAttendance: boolean; missingSubjects: string[] }>;
  validateReportCardDataBulk(classId: string, term: string, session: string): Promise<{
    results: Record<string, { hasAllScores: boolean; hasAttendance: boolean; missingSubjects: string[] }>;
    summary: { total: number; ready: number; partial: number; incomplete: number };
  }>;
  setSchoolAcademicInfo(schoolId: string, term: string, session: string, history?: HistoryContext): Promise<void>;
  validateReportCardDataSchool(term: string, session: string, schoolId?: string): Promise<{
    classes: Record<string, {
      className: string;
      totalStudents: number;
      validatedStudents: number;
      issues: string[];
    }>;
    studentResults: Record<string, { hasAllScores: boolean; hasAttendance: boolean; missingSubjects: string[] }>;
    summary: { totalStudents: number; readyStudents: number };
  }>;
  
  // Enhanced student creation helpers
  getSchoolNumber(schoolId: string): Promise<string>;
  getStudentCountForSchool(schoolId: string): Promise<number>;
  getClassById(classId: string): Promise<Class | undefined>;
  updateSchool(schoolId: string, data: Partial<School>): Promise<School>;
  updateUserProfile(userId: string, data: Partial<User>): Promise<User>;

  // Fee Payment Records (Payment Tracking & Reconciliation)
  recordFeePayment(data: InsertFeePaymentRecord): Promise<FeePaymentRecord>;
  // Task #128: similar-but-not-identical duplicate flagging admin actions
  clearPaymentDuplicateFlag(id: string): Promise<FeePaymentRecord>;
  clearTransactionDuplicateFlag(id: string): Promise<BankTransaction>;
  flagBankTransactionDuplicates(transactionIds: string[]): Promise<number>;
  getFeePaymentByClientRequestId(clientRequestId: string): Promise<FeePaymentRecord | undefined>;
  getStudentByClientRequestId(clientRequestId: string): Promise<Student | undefined>;
  getFeePaymentRecords(filters: { schoolId?: string; studentId?: string; status?: string; startDate?: Date; endDate?: Date; term?: string; session?: string }): Promise<FeePaymentRecordWithDetails[]>;
  getFeePaymentRecordById(id: string): Promise<FeePaymentRecordWithDetails | undefined>;
  confirmFeePayment(paymentId: string, bankTransactionId: string, confirmedBy: string): Promise<FeePaymentRecord>;
  unconfirmFeePayment(paymentId: string): Promise<{ payment: FeePaymentRecord; bankTransactionIds: string[] }>;
  reverseFeePayment(paymentId: string, reversedBy: string, reason: string): Promise<{ payment: FeePaymentRecord; bankTransactionIds: string[] }>;
  createMultiStudentAllocation(bankTransactionId: string, allocations: Array<{ studentId: string; amount: number; term?: string; session?: string; notes?: string; }>, allocatedBy: string): Promise<{ paymentRecords: FeePaymentRecord[]; allocations: any[] }>;
  
  // Audit logging
  createPaymentAuditLog(data: InsertPaymentAuditLog): Promise<PaymentAuditLog>;
  createActivityLog(data: InsertPaymentAuditLog): Promise<PaymentAuditLog>;
  getActivityLogs(filters: {
    schoolId?: string;
    actionType?: string; // scores | students | finance | system
    userId?: string;
    dateFrom?: Date;
    dateTo?: Date;
    studentSearch?: string;
    page: number;
    pageSize: number;
  }): Promise<{ logs: any[]; total: number }>;

  // Bank Statement Upload & Management
  uploadBankStatement(data: { fileName: string; fileType: string; bankFormat?: string; uploadedBy: string; schoolId?: string; dateRangeStart?: Date; dateRangeEnd?: Date; }): Promise<BankStatement>;
  importStatementWithoutDuplicates(data: {
    fileName: string; fileType: string; bankFormat?: string;
    uploadedBy: string; schoolId?: string; transactions: StatementCredit[];
  }): Promise<{
    statement: BankStatement;
    summary: { totalTransactions: number; newTransactions: number; duplicatesSkipped: number; possibleDuplicatesFlagged: number };
    skipped: SkippedStatementCredit[];
  }>;
  getBankStatements(schoolId?: string): Promise<BankStatement[]>;
  updateBankStatementCounts(id: string, totalTransactions: number, newTransactions: number, duplicatesSkipped: number): Promise<BankStatement>;

  // Bank Transactions
  createBankTransaction(data: InsertBankTransaction): Promise<BankTransaction>;
  getBankTransactions(filters: { schoolId?: string; status?: string; startDate?: Date; endDate?: Date }): Promise<BankTransaction[]>;
  getBankTransactionsWithAllocations(filters: { schoolId?: string; status?: string }): Promise<BankTransactionWithAllocationSummaries[]>;
  getUnmatchedBankTransactions(schoolId?: string): Promise<BankTransaction[]>;
  updateBankTransactionStatus(id: string, status: string, matchConfidence?: number): Promise<BankTransaction>;
  checkTransactionFingerprint(fingerprint: string): Promise<boolean>;

  // Email Ingest State (durable IMAP UID cursor — see shared/schema.ts emailIngestState)
  getEmailIngestCursor(mailbox: string): Promise<EmailIngestState | undefined>;
  setEmailIngestCursor(mailbox: string, uidValidity: string, lastProcessedUid: number): Promise<void>;

  // Email Review Queue (see shared/schema.ts emailReviewQueue) — every email the
  // ingest listener has seen, regardless of outcome; admins decide from here.
  upsertEmailReviewItem(data: InsertEmailReviewItem): Promise<EmailReviewItem>;
  getEmailReviewQueue(filters?: { status?: string; schoolId?: string; limit?: number }): Promise<EmailReviewItem[]>;
  getEmailReviewItem(id: string): Promise<EmailReviewItem | undefined>;
  approveEmailReviewItem(id: string, reviewerId: string): Promise<EmailReviewItem>;
  dismissEmailReviewItem(id: string, reviewerId: string): Promise<EmailReviewItem>;

  // School Bank Accounts (masked account number -> school routing for SMS ingestion)
  getSchoolBankAccounts(): Promise<SchoolBankAccount[]>;
  getSchoolBankAccountByMasked(maskedAccountNumber: string): Promise<SchoolBankAccount | undefined>;
  createSchoolBankAccount(data: UpsertSchoolBankAccount): Promise<SchoolBankAccount>;
  updateSchoolBankAccount(id: string, data: Partial<UpsertSchoolBankAccount>): Promise<SchoolBankAccount>;
  deleteSchoolBankAccount(id: string): Promise<void>;
  rerouteUnroutedSmsTransactions(): Promise<number>;

  // Student Name Change Requests (sub-admin → Main Admin approval queue)
  createNameChangeRequest(data: {
    studentId: string;
    schoolId: string | null;
    requestedBy: string;
    oldFirstName: string; oldLastName: string; oldMiddleName: string | null;
    newFirstName: string; newLastName: string; newMiddleName: string | null;
  }): Promise<any>;
  getNameChangeRequests(opts?: { schoolId?: string; status?: string }): Promise<any[]>;
  reviewNameChangeRequest(id: string, data: {
    action: 'approved' | 'rejected';
    reviewedBy: string;
    reviewerNotes?: string;
    // Applied name — only relevant when action = 'approved'
    newFirstName?: string; newLastName?: string; newMiddleName?: string | null;
    studentUserId?: string;
  }): Promise<any>;
}

// Trailing contiguous digit run of a masked account string, e.g.
// "xxxxxx0025" -> "0025", "238****209" -> "209", "**0025" -> "0025".
// Used by getSchoolBankAccountByMasked to match across banks' differing
// masking conventions. Requires at least 3 digits so a near-empty tail
// (or no digits at all) never counts as a match.
function trailingDigits(masked: string): string {
  const m = masked.trim().match(/(\d+)$/);
  const digits = m?.[1] ?? "";
  return digits.length >= 3 ? digits : "";
}

export class DatabaseStorage implements IStorage {
  async authenticateUser(email: string, password: string): Promise<User | null> {
    // Case-insensitive email lookup using SQL lower() function
    const [user] = await db.select().from(users).where(sql`lower(${users.email}) = ${email.toLowerCase()}`);
    if (!user || !user.isActive) return null;
    
    const isValidPassword = await bcrypt.compare(password, user.password);
    return isValidPassword ? user : null;
  }

  async authenticateUserByStudentId(studentId: string, password: string): Promise<User | null> {
    // Find student by student ID
    const [student] = await db.select()
      .from(students)
      .leftJoin(users, eq(students.userId, users.id))
      .where(eq(students.studentId, studentId));
    
    if (!student || !student.users || !student.users.isActive) return null;
    
    const isValidPassword = await bcrypt.compare(password, student.users.password);
    return isValidPassword ? student.users : null;
  }

  async getUserById(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user || undefined;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user || undefined;
  }

  async verifyPassword(email: string, password: string): Promise<boolean> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    if (!user) return false;
    
    return await bcrypt.compare(password, user.password);
  }

  async updateUserPassword(userId: string, newPassword: string): Promise<void> {
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await db
      .update(users)
      .set({ 
        password: hashedPassword,
        passwordUpdatedAt: new Date(),
        updatedAt: new Date()
      })
      .where(eq(users.id, userId));
  }

  async createPasswordResetToken(userId: string): Promise<string> {
    // Generate a secure random token
    const resetToken = crypto.randomBytes(32).toString('hex');
    
    // Hash the token for storage
    const hashedToken = await bcrypt.hash(resetToken, 10);
    
    // Set expiration to 1 hour from now
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    
    // Store the hashed token in database
    await db.insert(passwordResetTokens).values({
      userId,
      tokenHash: hashedToken,
      expiresAt
    });
    
    // Return the plain token (to be sent in email)
    return resetToken;
  }

  async verifyAndUsePasswordResetToken(token: string): Promise<string | null> {
    // Get all non-expired, unused tokens
    const tokens = await db
      .select()
      .from(passwordResetTokens)
      .where(
        and(
          eq(passwordResetTokens.usedAt, null),
          sql`${passwordResetTokens.expiresAt} > NOW()`
        )
      );
    
    // Check each token to find a match
    for (const dbToken of tokens) {
      const isValidToken = await bcrypt.compare(token, dbToken.tokenHash);
      
      if (isValidToken) {
        // Mark token as used
        await db
          .update(passwordResetTokens)
          .set({ usedAt: new Date() })
          .where(eq(passwordResetTokens.id, dbToken.id));
        
        return dbToken.userId;
      }
    }
    
    // No matching token found
    return null;
  }


  async createUser(userData: InsertUser): Promise<User> {
    const hashedPassword = await bcrypt.hash(userData.password, 10);
    const [user] = await db
      .insert(users)
      .values({ ...userData, password: hashedPassword })
      .returning();
    return user;
  }

  async deleteUser(userId: string): Promise<void> {
    await db.delete(users).where(eq(users.id, userId));
  }

  async updateUserPermissions(userId: string, permissions: string[]): Promise<User> {
    const [updated] = await db
      .update(users)
      .set({ permissions })
      .where(eq(users.id, userId))
      .returning();

    if (!updated) {
      throw new Error('User not found');
    }

    return updated;
  }



  async createStudent(studentData: InsertStudent, history: HistoryContext = {}): Promise<Student> {
    return db.transaction(async (tx) => {
      await setHistoryContext(tx, { ...history, action: 'registration' });
      const [registrationClass] = await tx.select().from(classes).where(eq(classes.id, studentData.classId));
      if (!registrationClass?.schoolId) throw new StudentHistoryError('Class must belong to a school');
      if (history.actorRole && history.actorRole !== 'admin' && registrationClass.schoolId !== history.schoolId) throw new StudentHistoryError('Cannot register students outside your school', 403);
      if (history.admissionClassId) {
        const [originalClass] = await tx.select().from(classes).where(eq(classes.id, history.admissionClassId));
        if (originalClass?.schoolId !== registrationClass.schoolId) throw new StudentHistoryError('Original admission class must belong to the registration school');
      }
      await lockHistorySchools(tx, [registrationClass.schoolId]);
      if (studentData.clientRequestId) {
        const [existing] = await tx.select().from(students).where(eq(students.clientRequestId, studentData.clientRequestId));
        if (existing) {
          await authorizeStudentMutation(tx, existing.id, undefined, history);
          return existing;
        }
      }
      // Auto-generate student ID if not provided
      if (!studentData.studentId) {
        // Get the school through the class to determine the school number
        const classData = await tx
          .select({ schoolId: classes.schoolId })
          .from(classes)
          .where(eq(classes.id, studentData.classId!))
          .limit(1);

        if (classData.length === 0) {
          throw new Error('Class not found');
        }

        const schoolId = classData[0].schoolId;

        // Use the authoritative getSchoolNumber function
        const schoolNumber = await this.getSchoolNumber(schoolId, tx);
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`student-number:${schoolNumber}`}, 0))`);

        // A transferred student keeps their number. Reserve that number even
        // after they leave the original school, and serialize shared prefixes.
        const existingStudents = await tx.select({ students }).from(students);

        // Extract existing numbers for this school to find gaps
        const existingNumbers: number[] = [];
        const schoolPrefix = `SOWA/${schoolNumber}`;

        existingStudents.forEach((row) => {
          const studentId = row.students?.studentId;
          if (studentId && studentId.startsWith(schoolPrefix)) {
            // Extract number from format SOWA/1001 (school number + sequence)
            const numberPart = studentId.substring(schoolPrefix.length);
            // Ensure the remaining part is ONLY digits (prevents matching School 41 when checking School 4)
            if (/^\d+$/.test(numberPart)) {
              const num = parseInt(numberPart, 10);
              if (!isNaN(num)) {
                existingNumbers.push(num);
              }
            }
          }
        });

        // Sort numbers to find gaps
        existingNumbers.sort((a, b) => a - b);

        // Find the lowest available number (fill gaps first)
        let nextNumber = 1;
        for (const num of existingNumbers) {
          if (num === nextNumber) {
            nextNumber++;
          } else if (num > nextNumber) {
            // Found a gap, use it
            break;
          }
        }

        // Format as 3-digit number (e.g., 001, 002, 123)
        studentData.studentId = `SOWA/${schoolNumber}${nextNumber.toString().padStart(3, '0')}`;
      }

      const [student] = await tx
        .insert(students)
        .values({ ...studentData, discount: studentData.discount === undefined ? undefined : String(studentData.discount) })
        .returning();
      return student;
    });
  }

  async updateStudent(studentId: string, updateData: Partial<InsertStudent>, history: HistoryContext = {}, accountActive?: boolean): Promise<Student> {
    if (updateData.studentType !== undefined) {
      if (history.actorRole !== 'admin') throw new StudentHistoryError('Only the Main Admin can change student type.', 403);
      if (updateData.studentType !== 'returning') throw new StudentHistoryError('This action only changes a student to Returning (Old Student).');
    }

    return db.transaction(async (tx) => {
      await setHistoryContext(tx, { ...history, action: history.action ?? 'edit' });
      const scope = await authorizeStudentMutation(tx, studentId, updateData.classId, history);
      const execute = await claimHistoryCommand(tx, history, { studentId, updateData, accountActive: accountActive ?? null, reason: history.reason ?? null });
      const [before] = await tx.select().from(students).where(eq(students.id, studentId)).for('update');
      const [lockedClass] = await tx.select().from(classes).where(eq(classes.id, before.classId));
      if (lockedClass.schoolId !== scope.schoolId) throw new StudentHistoryError('Student school changed; refresh before editing', 409);
      if (!execute) return before;
      const patch = { ...updateData };
      // Re-enabling a withdrawn account is an explicit readmission. Ordinary
      // account deactivation is not a withdrawal and never creates one.
      if (accountActive === true && ['withdrawn', 'graduated'].includes(before.status ?? '')) patch.status = 'active';
      const [updated] = Object.values(patch).some(value => value !== undefined)
        ? await tx.update(students).set({ ...patch, discount: patch.discount === undefined ? undefined : String(patch.discount) }).where(eq(students.id, studentId)).returning()
        : [before];
      const active = patch.status === 'withdrawn' || patch.status === 'graduated' ? false : patch.status === 'active' ? true : accountActive;
      if (active !== undefined || scope.schoolId !== scope.destination) {
        await tx.update(users).set({ ...(active !== undefined ? { isActive: active } : {}), schoolId: scope.destination }).where(eq(users.id, before.userId));
      }
      return updated;
    });
  }

  async updateStudentProfileImage(studentId: string, profileImagePath: string): Promise<Student> {
    const [updatedStudent] = await db
      .update(students)
      .set({ profileImage: profileImagePath })
      .where(eq(students.id, studentId))
      .returning();
    
    if (!updatedStudent) {
      throw new Error('Student not found');
    }
    
    return updatedStudent;
  }

  async getStudent(studentId: string): Promise<Student | undefined> {
    const [student] = await db
      .select()
      .from(students)
      .where(eq(students.id, studentId))
      .limit(1);
    
    return student;
  }

  async createClass(classData: InsertClass): Promise<Class> {
    // Auto-generate human-readable class ID if not provided
    if (!classData.id) {
      // Get school info to create readable ID
      const school = await this.getSchoolById(classData.schoolId!);
      const schoolNumber = school?.name.match(/School (\d+)/)?.[1] || '1';
      
      // Extract class type from name (J.S.S -> JSS, Senior -> SS, etc.)
      let classPrefix = 'CLS';
      if (classData.name?.toLowerCase().includes('j.s.s') || classData.name?.toLowerCase().includes('junior')) {
        classPrefix = 'JSS';
      } else if (classData.name?.toLowerCase().includes('senior') || classData.name?.toLowerCase().includes('s.s.s')) {
        classPrefix = 'SS';
      } else if (classData.name?.toLowerCase().includes('primary')) {
        classPrefix = 'PRI';
      }
      
      // Get existing classes for this school and prefix to find next available number
      const existingClasses = await db.select().from(classes).where(eq(classes.schoolId, classData.schoolId!));
      const existingNumbers = existingClasses
        .filter(c => c.id.startsWith(`SCH${schoolNumber}-${classPrefix}`))
        .map(c => {
          const match = c.id.match(/(\d+)$/);
          return match ? parseInt(match[1]) : 0;
        })
        .filter(n => n > 0);
      
      // Find next available number
      let nextNumber = 1;
      while (existingNumbers.includes(nextNumber)) {
        nextNumber++;
      }
      
      // Create readable ID: SCH1-JSS1, SCH2-SS2, etc.
      classData.id = `SCH${schoolNumber}-${classPrefix}${nextNumber}`;
    }

    if (classData.sortOrder === undefined || classData.sortOrder === null) {
      const [maxRow] = await db
        .select({ maxOrder: sql<number>`COALESCE(MAX(${classes.sortOrder}), 0)` })
        .from(classes)
        .where(eq(classes.schoolId, classData.schoolId!));
      classData.sortOrder = (maxRow?.maxOrder || 0) + 1;
    }

    const [classRecord] = await db
      .insert(classes)
      .values(classData)
      .returning();
    return classRecord;
  }

  async deleteClass(classId: string): Promise<void> {
    await db.delete(classes).where(eq(classes.id, classId));
  }

  async reorderClasses(schoolId: string, orderedClassIds: string[]): Promise<void> {
    await Promise.all(
      orderedClassIds.map((classId, index) =>
        db
          .update(classes)
          .set({ sortOrder: index + 1, updatedAt: new Date() })
          .where(and(eq(classes.id, classId), eq(classes.schoolId, schoolId)))
      )
    );
  }

  async createSubject(subjectData: InsertSubject): Promise<Subject> {
    const [subject] = await db
      .insert(subjects)
      .values(subjectData)
      .returning();
    return subject;
  }

  async assignSubjectToClass(classId: string, subjectId: string): Promise<void> {
    // Check if this subject is already assigned to this class
    const existing = await db.select()
      .from(classSubjects)
      .where(and(
        eq(classSubjects.classId, classId),
        eq(classSubjects.subjectId, subjectId)
      ))
      .limit(1);
    
    if (existing.length > 0) {
      throw new Error('This subject is already assigned to this class');
    }
    
    await db.insert(classSubjects).values({ classId, subjectId });
  }

  async removeSubjectFromClass(classId: string, subjectId: string): Promise<void> {
    const client = await connectSubjectDb();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL lock_timeout = '5s'");
      // Match master subject sync's lock order so historical report inputs
      // cannot change between snapshot and removal.
      await client.query("LOCK TABLE subjects, classes, class_subjects, assessments, schools, academic_sessions, academic_terms, published_scores, generated_report_cards IN SHARE ROW EXCLUSIVE MODE");
      const assignment = await client.query(
        "SELECT id FROM class_subjects WHERE class_id=$1 AND subject_id=$2",
        [classId, subjectId],
      );
      if (assignment.rows.length) {
        await preserveSubjectReports(client, [classId]);
        // Only the class assignment is removed. Scores and optional subject
        // registrations remain intact and the subject can be assigned again.
        await client.query(
          "DELETE FROM class_subjects WHERE class_id=$1 AND subject_id=$2",
          [classId, subjectId],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async getAllSchools(): Promise<School[]> {
    return await db.select().from(schools).orderBy(asc(schools.sortOrder), asc(schools.name));
  }


  async getSchoolById(id: string): Promise<School | undefined> {
    const [school] = await db.select().from(schools).where(eq(schools.id, id));
    return school || undefined;
  }

  async getAllUsers(adminOnly: boolean = false): Promise<(User & { school?: School })[]> {
    let query = db
      .select({
        id: users.id,
        email: users.email,
        password: users.password,
        firstName: users.firstName, middleName: users.middleName,
        lastName: users.lastName,
        role: users.role,
        schoolId: users.schoolId,
        assignedClassId: users.assignedClassId,
        assignedClassIds: users.assignedClassIds,
        isActive: users.isActive,
        permissions: users.permissions,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
        school: {
          id: schools.id,
          name: schools.name,
          address: schools.address,
          phone: schools.phone,
          email: schools.email,
          logoUrl: schools.logoUrl,
          createdAt: schools.createdAt,
          updatedAt: schools.updatedAt,
        }
      })
      .from(users)
      .leftJoin(schools, eq(users.schoolId, schools.id));

    if (adminOnly) {
      query = query.where(inArray(users.role, ['admin', 'sub-admin']));
    }

    const result = await query;

    return result.map(row => ({
      ...row,
      school: row.school && row.school.id ? row.school : undefined
    }));
  }

  async updateSchoolLogo(schoolId: string, logoUrl: string): Promise<School> {
    const [school] = await db
      .update(schools)
      .set({ logoUrl, updatedAt: new Date() })
      .where(eq(schools.id, schoolId))
      .returning();
    return school;
  }

  async updateSchoolPrincipalSignature(schoolId: string, signatureUrl: string): Promise<School> {
    const [school] = await db
      .update(schools)
      .set({ principalSignature: signatureUrl, updatedAt: new Date() })
      .where(eq(schools.id, schoolId))
      .returning();
    return school;
  }

  async getAllClasses(schoolId?: string): Promise<(Class & { school: School })[]> {
    const baseQuery = db.select({
      id: classes.id,
      name: classes.name,
      description: classes.description,
      schoolId: classes.schoolId,
      sortOrder: classes.sortOrder,
      ignoreAttendance: classes.ignoreAttendance,
      createdAt: classes.createdAt,
      updatedAt: classes.updatedAt,
      school: {
        id: schools.id,
        name: schools.name,
        address: schools.address,
        phone: schools.phone,
        email: schools.email,
        logoUrl: schools.logoUrl,
        sortOrder: schools.sortOrder,
        createdAt: schools.createdAt,
        updatedAt: schools.updatedAt,
      }
    }).from(classes).innerJoin(schools, eq(classes.schoolId, schools.id));
    
    if (schoolId) {
      return await baseQuery.where(eq(classes.schoolId, schoolId)).orderBy(asc(classes.sortOrder), asc(classes.name));
    }
    return await baseQuery.orderBy(asc(classes.sortOrder), asc(classes.name));
  }

  async getAllSubjects(): Promise<Subject[]> {
    const available = await db.execute(sql`SELECT to_regclass('subject_merge_snapshots') IS NOT NULL AS present`);
    if (!(available.rows[0] as any)?.present) return await db.select().from(subjects);
    return await db.select().from(subjects).where(sql`NOT EXISTS (SELECT 1 FROM subject_merge_snapshots m WHERE m.source_id = ${subjects.id})`);
  }

  async updateSubject(id: string, name: string): Promise<Subject> {
    const [updated] = await db.update(subjects)
      .set({ name, updatedAt: new Date() })
      .where(eq(subjects.id, id))
      .returning();
    if (!updated) throw new Error("Subject not found");
    return updated;
  }






  async getStudentsByClass(classId: string): Promise<StudentWithDetails[]> {
    const studentsData = await db
      .select()
      .from(students)
      .leftJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .where(and(eq(students.classId, classId), eq(users.isActive, true)));

    return studentsData.map(({ students: student, users: user, classes: classData }) => ({
      ...student,
      user: user!,
      class: classData!,
      assessments: []
    }));
  }

  async getStudentByUserId(userId: string): Promise<StudentWithDetails | undefined> {
    const [studentData] = await db
      .select()
      .from(students)
      .leftJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .where(eq(students.userId, userId));

    if (!studentData) return undefined;

    const { students: student, users: user, classes: classData } = studentData;
    
    return {
      ...student,
      user: user!,
      class: classData!,
      assessments: []
    };
  }

  async getStudentByStudentId(studentId: string): Promise<(Student & { user: User }) | undefined> {
    const [result] = await db
      .select()
      .from(students)
      .leftJoin(users, eq(students.userId, users.id))
      .where(eq(students.studentId, studentId));
    
    if (!result || !result.students || !result.users) {
      return undefined;
    }
    
    return {
      ...result.students,
      user: result.users
    };
  }



  async getScoreSubjectRegistration(classId: string, subjectId: string, session: string, connection: Pick<typeof db, "select"> = db): Promise<{ isOptional: boolean; studentIds: string[] }> {
    const [cls] = await connection.select({ name: classes.name }).from(classes)
      .where(eq(classes.id, classId)).limit(1);
    if (!cls) throw new Error("Class not found");
    if (!(/-SS[23]$/i.test(classId) || /S\.?S\.?S?\.?\s*[23]\b/i.test(cls.name))) {
      return { isOptional: false, studentIds: [] };
    }
    const [rule] = await connection.select({ isOptional: classSubjectSessionSettings.isOptional })
      .from(classSubjectSessionSettings).where(and(
        eq(classSubjectSessionSettings.classId, classId),
        eq(classSubjectSessionSettings.subjectId, subjectId),
        eq(classSubjectSessionSettings.session, session),
      )).limit(1);
    if (!rule?.isOptional) return { isOptional: false, studentIds: [] };
    const selections = await connection.select({
      studentId: studentSubjectRegistrations.studentId,
      subjectIds: studentSubjectRegistrations.subjectIds,
    }).from(studentSubjectRegistrations).where(and(
      eq(studentSubjectRegistrations.classId, classId),
      eq(studentSubjectRegistrations.session, session),
    ));
    return {
      isOptional: true,
      studentIds: selections.filter(row => row.subjectIds.includes(subjectId)).map(row => row.studentId),
    };
  }

  async createOrUpdateAssessment(assessmentData: InsertAssessment, actor: AcademicActor, explicitScores = false): Promise<Assessment> {
    return db.transaction(async tx => {
      await assertAcademicWrite(tx, actor, assessmentData);
      // Serialise the natural assessment key across devices/replays without
      // changing existing records or requiring a destructive uniqueness migration.
      // Keep the existing broader lock so old offline replays cannot race a
      // cross-class save during rollout. Lookup below includes the class.
      const key = JSON.stringify([assessmentData.studentId,assessmentData.subjectId,assessmentData.term,assessmentData.session]);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))`);
    const [assignedSubject] = await tx.select({ id: classSubjects.id }).from(classSubjects)
      .where(and(
        eq(classSubjects.classId, assessmentData.classId),
        eq(classSubjects.subjectId, assessmentData.subjectId),
      )).limit(1);
    if (!assignedSubject) {
      throw new Error("This subject is not assigned to the selected class. Scores were not changed.");
    }
    const eligibility = await this.getScoreSubjectRegistration(
      assessmentData.classId, assessmentData.subjectId, assessmentData.session, tx,
    );
    if (eligibility.isOptional && !eligibility.studentIds.includes(assessmentData.studentId)) {
      throw new Error("Student is not registered for this optional SS2/SS3 subject. Register the student before recording or correcting scores.");
    }
    console.log("[DEBUG] Storage createOrUpdateAssessment called with:", assessmentData);
    console.log("[DEBUG] ClassId specifically:", assessmentData.classId);
    
    // A student can legitimately take the same subject in two classes during
    // one term. Never use a different class's assessment as the merge base
    // for a current-term transfer, including a manual "promotion" ledger row.
    const samePeriod = and(
      eq(assessments.studentId, assessmentData.studentId),
      eq(assessments.subjectId, assessmentData.subjectId),
      eq(assessments.term, assessmentData.term),
      eq(assessments.session, assessmentData.session),
    );
    let [existing] = await tx.select().from(assessments)
      .where(and(samePeriod, eq(assessments.classId, assessmentData.classId)))
      .orderBy(desc(assessments.updatedAt), desc(assessments.id)).limit(1);

    // When there is a score in another class but none in this class, allow a
    // separate score only for the school's active period. Historical marks
    // must be corrected in the class to which they were originally filed.
    if (!existing) {
      const [otherClassScore] = await tx.select({ classId: assessments.classId })
        .from(assessments).where(samePeriod).limit(1);
      if (otherClassScore) {
        const [target] = await tx.select({ schoolId: classes.schoolId })
          .from(classes).where(eq(classes.id, assessmentData.classId)).limit(1);
        const info = await this.getCurrentAcademicInfo(target?.schoolId, tx);
        if (info.currentSession !== assessmentData.session || info.currentTerm !== assessmentData.term) {
          throw new Error("A score already exists in another class for this historical period. Correct it in the original class.");
        }
        if (assessmentData.term === "Third Term") {
          const [bulkPromotion] = await tx.select({ id: promotionRecords.id })
            .from(promotionRecords).where(and(
              eq(promotionRecords.studentId, assessmentData.studentId),
              eq(promotionRecords.session, assessmentData.session),
              eq(promotionRecords.toClassId, assessmentData.classId),
              eq(promotionRecords.isBulk, true),
            )).limit(1);
          if (bulkPromotion) throw new Error("This student's end-of-session promotion is complete. Correct Third Term scores in the original class.");
        }
      }
    }

    if (existing) {
      // MERGE new values with existing values - only update fields that have real values
      // This fixes the bug where editing one field (e.g., CA2) would clear others (CA1, Exam)
      // Zero is a legitimate score; only omitted/null fields keep their existing value.
      const mergedFirstCA = assessmentData.firstCA == null ? existing.firstCA : Number(assessmentData.firstCA);
      const mergedSecondCA = assessmentData.secondCA == null ? existing.secondCA : Number(assessmentData.secondCA);
      const mergedExam = assessmentData.exam == null ? existing.exam : Number(assessmentData.exam);
      if ([mergedFirstCA, mergedSecondCA, mergedExam].some(v => v != null && !Number.isInteger(Number(v))) ||
          Number(mergedFirstCA) < 0 || Number(mergedFirstCA) > 20 ||
          Number(mergedSecondCA) < 0 || Number(mergedSecondCA) > 20 ||
          Number(mergedExam) < 0 || Number(mergedExam) > 60) {
        throw new Error('CA1/CA2 must be 0–20 and exam must be 0–60');
      }
      
      const total = Number(mergedFirstCA || 0) + Number(mergedSecondCA || 0) + Number(mergedExam || 0);
      const grade = calculateGrade(total).grade;

      // Update existing assessment with merged values
      const [updated] = await tx
        .update(assessments)
        .set({
          classId: existing.classId,
          firstCA: mergedFirstCA,
          secondCA: mergedSecondCA,
          exam: mergedExam,
          confirmedZeroMask: mergeConfirmedZeroMask(existing, assessmentData, explicitScores),
          total,
          grade,
          updatedAt: new Date()
        })
        .where(eq(assessments.id, existing.id))
        .returning();
      
      console.log("[DEBUG] Merged update - existing:", { firstCA: existing.firstCA, secondCA: existing.secondCA, exam: existing.exam });
      console.log("[DEBUG] Merged update - incoming:", { firstCA: assessmentData.firstCA, secondCA: assessmentData.secondCA, exam: assessmentData.exam });
      console.log("[DEBUG] Merged update - result:", { firstCA: mergedFirstCA, secondCA: mergedSecondCA, exam: mergedExam });
      
      return updated;
    } else {
      // For new assessments, use the provided values
      const ca1 = Number(assessmentData.firstCA ?? 0);
      const ca2 = Number(assessmentData.secondCA ?? 0);
      const examMark = Number(assessmentData.exam ?? 0);
      if (![ca1, ca2, examMark].every(Number.isInteger) ||
          ca1 < 0 || ca1 > 20 || ca2 < 0 || ca2 > 20 || examMark < 0 || examMark > 60) {
        throw new Error('CA1/CA2 must be 0–20 and exam must be 0–60');
      }
      const total = ca1 + ca2 + examMark;
      const grade = calculateGrade(total).grade;
      // Create new assessment
      const [assessment] = await tx
        .insert(assessments)
        .values({
          ...assessmentData,
          firstCA: assessmentData.firstCA ?? null,
          secondCA: assessmentData.secondCA ?? null,
          exam: assessmentData.exam ?? null,
          confirmedZeroMask: mergeConfirmedZeroMask(undefined, assessmentData, explicitScores),
          total,
          grade
        })
        .returning();
      return assessment;
    }
    });
  }

  async deleteAssessment(assessmentId: string, actor: AcademicActor): Promise<void> {
    await db.transaction(async tx => {
      const [record] = await tx.select().from(assessments).where(eq(assessments.id, assessmentId)).limit(1);
      if (!record) return;
      await assertAcademicWrite(tx, actor, record);
      await tx.delete(assessments).where(and(
        eq(assessments.id, assessmentId), eq(assessments.classId, record.classId),
        eq(assessments.term, record.term), eq(assessments.session, record.session),
      ));
    });
  }

  async getStudentAssessments(studentId: string, term: string, session: string, classId?: string): Promise<(Assessment & { subject: Subject })[]> {
    const conditions = [
      eq(assessments.studentId, studentId),
      eq(assessments.term, term),
      eq(assessments.session, session)
    ];

    if (classId) {
      conditions.push(eq(assessments.classId, classId));
    }

    const assessmentData = await db
      .select()
      .from(assessments)
      .leftJoin(subjects, eq(assessments.subjectId, subjects.id))
      .where(and(...conditions));

    // Mandatory subjects always belong to SS2/SS3 students. Registration
    // contains OPTIONAL subject IDs only. Keep legacy scored elective results
    // visible when no optional registration exists for an old academic session.
    if (classId) {
      const [cls] = await db.select({ name: classes.name }).from(classes).where(eq(classes.id, classId)).limit(1);
      const isSenior = /-SS[23]$/i.test(classId) || /S\.?S\.?S?\.?\s*[23]\b/i.test(cls?.name || '');
      const subjectLinks = await db.select({ subjectId: classSubjects.subjectId })
        .from(classSubjects).where(eq(classSubjects.classId, classId));
      const optionalRules = isSenior ? await db.select({ subjectId: classSubjectSessionSettings.subjectId })
        .from(classSubjectSessionSettings).where(and(
          eq(classSubjectSessionSettings.classId, classId),
          eq(classSubjectSessionSettings.session, session),
          eq(classSubjectSessionSettings.isOptional, true),
        )) : [];
      const optionalIds = new Set(optionalRules.map(r => r.subjectId));
      const subjectMap = new Map(subjectLinks.map(r => [r.subjectId, optionalIds.has(r.subjectId)]));
      const [registration] = isSenior ? await db.select().from(studentSubjectRegistrations).where(and(
        eq(studentSubjectRegistrations.studentId, studentId),
        eq(studentSubjectRegistrations.classId, classId),
        eq(studentSubjectRegistrations.session, session),
      )).limit(1) : [undefined];
      const selectedOptionalIds = new Set(registration?.subjectIds ?? []);
      return assessmentData
        .filter(({ assessments: row }) =>
          subjectMap.has(row.subjectId) && (
            !isSenior || !subjectMap.get(row.subjectId) ||
            (registration
              ? (selectedOptionalIds.has(row.subjectId) ||
                // Never hide legacy marked optional scores before an admin reconciles registration.
                [row.firstCA, row.secondCA, row.exam].some(v => Number(v ?? 0) > 0))
              : true)
          )
        )
        .map(({ assessments: row, subjects: subject }) => ({ ...row, subject: subject! }));
    }

    return assessmentData.map(({ assessments: assessment, subjects: subject }) => ({
      ...assessment,
      subject: subject!
    }));
  }

  async getStudentEnrolledClasses(studentId: string): Promise<Class[]> {
    // Get student's current class
    const student = await db
      .select()
      .from(students)
      .where(eq(students.id, studentId))
      .limit(1);

    const currentClassId = student[0]?.classId;
    
    // Get distinct class IDs from student's assessments history (filter out nulls)
    const assessmentClasses = await db
      .selectDistinct({ classId: assessments.classId })
      .from(assessments)
      .where(eq(assessments.studentId, studentId));

    // Filter out null class IDs and combine with current class
    const validClassIds = assessmentClasses
      .map(c => c.classId)
      .filter((id): id is string => id !== null);
    
    // Add current class if not already in the list
    if (currentClassId && !validClassIds.includes(currentClassId)) {
      validClassIds.push(currentClassId);
    }

    if (validClassIds.length === 0) {
      return [];
    }

    // Fetch class details using inArray for safe parameter binding
    const classDetails = await db
      .select()
      .from(classes)
      .where(inArray(classes.id, validClassIds));

    return classDetails;
  }

  async createReportCardTemplate(templateData: InsertReportCardTemplate): Promise<ReportCardTemplate> {
    const [template] = await db
      .insert(reportCardTemplates)
      .values(templateData)
      .returning();
    return template;
  }

  async getReportCardTemplates(): Promise<ReportCardTemplate[]> {
    return await db.select().from(reportCardTemplates);
  }

  async getDefaultReportCardTemplate(): Promise<ReportCardTemplate | undefined> {
    const [template] = await db
      .select()
      .from(reportCardTemplates)
      .where(eq(reportCardTemplates.isDefault, true));
    return template || undefined;
  }

  async getAllStudentsWithDetails(schoolId?: string): Promise<StudentWithDetails[]> {
    let query = db
      .select()
      .from(students)
      .leftJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id));

    if (schoolId) {
      query = query.where(and(eq(classes.schoolId, schoolId), eq(users.isActive, true)));
    } else {
      query = query.where(eq(users.isActive, true));
    }

    const studentsData = await query;

    return studentsData.map(({ students: student, users: user, classes: classData }) => ({
      ...student,
      user: user!,
      class: classData!,
      assessments: [] // Will be populated separately if needed
    }));
  }

  async getInactiveStudentsWithDetails(schoolId?: string): Promise<StudentWithDetails[]> {
    let query = db
      .select()
      .from(students)
      .leftJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id));

    if (schoolId) {
      query = query.where(and(eq(classes.schoolId, schoolId), eq(users.isActive, false)));
    } else {
      query = query.where(eq(users.isActive, false));
    }

    const studentsData = await query;

    return studentsData.map(({ students: student, users: user, classes: classData }) => ({
      ...student,
      user: user!,
      class: classData!,
      assessments: []
    }));
  }

  async getClassSubjects(classId: string, session?: string): Promise<(Subject & { customName: string | null; isOptional: boolean })[]> {
    const [subjectsData, sessionRules] = await Promise.all([
      db.select().from(subjects).innerJoin(classSubjects, eq(subjects.id, classSubjects.subjectId))
        .where(eq(classSubjects.classId, classId)),
      session ? db.select().from(classSubjectSessionSettings).where(and(
        eq(classSubjectSessionSettings.classId, classId),
        eq(classSubjectSessionSettings.session, session),
      )) : Promise.resolve([]),
    ]);
    const optionalIds = new Set(sessionRules.filter(r => r.isOptional).map(r => r.subjectId));
    return subjectsData.map(({ subjects: subject, class_subjects: cs }) => ({
      ...subject,
      name: cs.customName ?? subject.name,
      customName: cs.customName ?? null,
      // Default mandatory. Legacy class-wide flags never change a past session.
      isOptional: !!session && optionalIds.has(subject.id),
    }));
  }

  async updateClassSubjectCustomName(classId: string, subjectId: string, customName: string | null): Promise<void> {
    await db
      .update(classSubjects)
      .set({ customName: customName || null })
      .where(
        and(
          eq(classSubjects.classId, classId),
          eq(classSubjects.subjectId, subjectId)
        )
      );
  }

  async updateClassIgnoreAttendance(classId: string, ignoreAttendance: boolean): Promise<void> {
    await db
      .update(classes)
      .set({ ignoreAttendance })
      .where(eq(classes.id, classId));
  }

  async getClassAssessments(classId: string, subjectId: string, term: string, session: string): Promise<(Assessment & { student: StudentWithDetails })[]> {
    const [requestedClass] = await db.select({ schoolId: classes.schoolId })
      .from(classes).where(eq(classes.id, classId)).limit(1);
    const period = await this.getCurrentAcademicInfo(requestedClass?.schoolId);
    const current = period.currentSession === session && period.currentTerm === term;
    // Only genuine end-of-session bulk promotion may explain legacy misfiled
    // historical rows. Manual class changes must not leak marks across classes.
    const promoRoster = current ? [] : await db
      .selectDistinct({ studentId: promotionRecords.studentId })
      .from(promotionRecords).where(and(
        eq(promotionRecords.session, session),
        eq(promotionRecords.fromClassId, classId),
        eq(promotionRecords.isBulk, true),
      ));
    const rosterIds = promoRoster.map(r => r.studentId);
    const classMatch = rosterIds.length > 0
      ? or(eq(assessments.classId, classId), inArray(assessments.studentId, rosterIds))
      : eq(assessments.classId, classId);

    const assessmentsData = await db
      .select()
      .from(assessments)
      .leftJoin(students, eq(assessments.studentId, students.id))
      .leftJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .where(
        and(
          classMatch,
          eq(assessments.subjectId, subjectId),
          eq(assessments.term, term),
          eq(assessments.session, session)
        )
      );

    // Prefer the exact class row even if a legacy bulk-promotion fallback
    // also found an assessment. Never display two scores for one student.
    const byStudent = new Map<string, typeof assessmentsData[number]>();
    for (const row of assessmentsData) {
      const previous = byStudent.get(row.assessments.studentId);
      const exact = row.assessments.classId === classId;
      const previousExact = previous?.assessments.classId === classId;
      if (!previous || (exact && !previousExact) ||
          (exact === previousExact && Number(row.assessments.updatedAt ?? 0) > Number(previous.assessments.updatedAt ?? 0))) {
        byStudent.set(row.assessments.studentId, row);
      }
    }
    return Array.from(byStudent.values()).map(({ assessments: assessment, students: student, users: user, classes: classData }) => ({
      ...assessment,
      student: {
        ...student!,
        user: user!,
        class: classData!,
        assessments: [] // Will be populated separately if needed
      }
    }));
  }

  // Financial management methods
  async createFeeType(feeTypeData: InsertFeeType): Promise<FeeType> {
    const [feeType] = await db
      .insert(feeTypes)
      .values(feeTypeData)
      .returning();
    return feeType;
  }

  async getFeeTypes(schoolId?: string): Promise<FeeType[]> {
    if (schoolId) {
      return await db
        .select()
        .from(feeTypes)
        .where(and(eq(feeTypes.schoolId, schoolId), eq(feeTypes.isActive, true)));
    }
    return await db.select().from(feeTypes).where(eq(feeTypes.isActive, true));
  }

  async getFeeTypeById(id: string): Promise<FeeType | undefined> {
    const [feeType] = await db.select().from(feeTypes).where(eq(feeTypes.id, id));
    return feeType || undefined;
  }

  async updateFeeType(id: string, data: Partial<InsertFeeType>): Promise<FeeType> {
    const [updated] = await db
      .update(feeTypes)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(feeTypes.id, id))
      .returning();
    return updated;
  }

  async deleteFeeType(id: string): Promise<void> {
    await db.update(feeTypes).set({ isActive: false }).where(eq(feeTypes.id, id));
  }

  async getTuitionClassAmounts(feeTypeId: string, term?: string, session?: string): Promise<TuitionClassAmount[]> {
    const conditions: any[] = [eq(tuitionClassAmounts.feeTypeId, feeTypeId)];
    if (term) conditions.push(eq(tuitionClassAmounts.term, term));
    if (session) conditions.push(eq(tuitionClassAmounts.session, session));
    return await db.select().from(tuitionClassAmounts).where(and(...conditions));
  }

  async upsertTuitionClassAmounts(
    feeTypeId: string,
    amounts: { classId: string; amount: string; studentType?: string | null }[],
    term?: string,
    session?: string,
    audit?: TuitionRateAudit
  ): Promise<TuitionClassAmount[]> {
    if (!!term !== !!session) throw new Error('Tuition rates require both term and session or neither.');
    const keys = amounts.map(row => `${row.classId}:${row.studentType || ''}`);
    if (new Set(keys).size !== keys.length) throw new Error('Duplicate class/student-type tuition rate.');
    return db.transaction(async tx => {
      // Match the school's period-closing lock before changing configured rates.
      await tx.execute(sql`SELECT sc.id FROM schools sc JOIN fee_types ft ON ft.school_id=sc.id WHERE ft.id=${feeTypeId} FOR UPDATE OF sc`);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${feeTypeId + ':' + (term || '') + ':' + (session || '')},0))`);
      const scope = and(eq(tuitionClassAmounts.feeTypeId,feeTypeId),
        term ? eq(tuitionClassAmounts.term,term) : sql`${tuitionClassAmounts.term} IS NULL`,
        session ? eq(tuitionClassAmounts.session,session) : sql`${tuitionClassAmounts.session} IS NULL`);
      const before = audit ? await tx.select().from(tuitionClassAmounts).where(scope) : [];
      await tx.delete(tuitionClassAmounts).where(scope);
      const result = amounts.length ? await tx.insert(tuitionClassAmounts).values(amounts.map(row => ({feeTypeId,classId:row.classId,amount:row.amount,
        term:term || null,session:session || null,studentType:row.studentType ?? null}))).returning() : [];
      if (audit) await tx.insert(paymentAuditLogs).values({action:'update_tuition_amounts',entityType:'fee_type',entityId:feeTypeId,
        userId:audit.userId,schoolId:audit.schoolId,actorRole:audit.actorRole,actorName:audit.actorName?.slice(0,200),
        previousData:{amounts:before},newData:{amounts,term:term || null,session:session || null,verifiedHistoricalRate:true,verificationReason:audit.reason}});
      return result;
    });
  }

  /**
   * Build a fast per-student tuition resolver from a flat list of
   * tuition_class_amounts rows (fetched once per query).
   * Priority: scoped+typed > scoped+universal > global+typed > global+universal
   */
  buildTuitionResolver(
    allRows: any[],
    term?: string | null,
    session?: string | null,
  ): (classId: string, studentType: string | null) => number {
    // Pre-index: key = `classId:studentType:term:session`
    const idx = new Map<string, number>();
    for (const r of allRows) {
      const st = r.studentType ?? r.student_type ?? null; // handle both camel and snake case
      const t  = r.term ?? null;
      const s  = r.session ?? null;
      const key = `${r.classId ?? r.class_id}:${st ?? ''}:${t ?? ''}:${s ?? ''}`;
      idx.set(key, Number(r.amount));
    }
    return (classId: string, studentType: string | null): number => {
      const t = term ?? null;
      const s = session ?? null;
      if (t && s) {
        if (studentType) {
          const v = idx.get(`${classId}:${studentType}:${t}:${s}`);
          if (v !== undefined) return v;
        }
        const v = idx.get(`${classId}::${t}:${s}`);
        if (v !== undefined) return v;
      }
      if (studentType) {
        const v = idx.get(`${classId}:${studentType}::` );
        if (v !== undefined) return v;
      }
      return idx.get(`${classId}:::`) ?? 0;
    };
  }

  async assignFeesToStudent(studentId: string, feeTypeId: string, term: string, session: string, amount?: number): Promise<StudentFee> {
    // Get the fee type to determine amount if not provided
    const feeType = await this.getFeeTypeById(feeTypeId);
    let finalAmount = amount ?? (feeType ? Number(feeType.amount) : 0);
    if (amount === undefined && feeType?.isTuition) {
      if (!feeType.schoolId) throw new Error('Tuition must belong to a school.');
      const entry = (await this.getStudentPaymentLedger(feeType.schoolId,undefined,term,session)).entries.find(row => row.studentDbId===studentId);
      if (!entry?.tuitionKnown) throw new Error(entry?.tuitionReason || 'Verify historical tuition before assigning an individual charge.');
      finalAmount = entry.tuitionAssigned;
    }

    const [studentFee] = await db
      .insert(studentFees)
      .values({
        studentId,
        feeTypeId,
        term,
        session,
        amount: finalAmount.toString(),
        status: 'pending'
      })
      .returning();
    return studentFee;
  }

  async assignFeeToClass(classId: string, feeTypeId: string, term: string, session: string, dueDate: string, notes?: string): Promise<StudentFee[]> {
    // Get all students in the class
    // Get the fee type to determine amount
    const feeType = await this.getFeeTypeById(feeTypeId);
    if (!feeType) {
      throw new Error('Fee type not found');
    }

    const tuitionLedger = feeType.isTuition && feeType.schoolId ? await this.getStudentPaymentLedger(feeType.schoolId,classId,term,session) : null;
    if (tuitionLedger?.entries.some(entry => !entry.tuitionKnown)) throw new Error('Some tuition charges are not verified. Review historical class rates before assigning fees.');
    const classStudents = tuitionLedger ? tuitionLedger.entries.map(entry => ({id:entry.studentDbId})) : await this.getStudentsByClass(classId);
    const studentFeePromises = classStudents.map(async (student) => {
      // Check if student already has this fee for this term and session
      const existingFees = await this.getStudentFees(student.id, term, session);
      const hasExistingFee = existingFees.some(fee => fee.feeTypeId === feeTypeId);
      
      if (!hasExistingFee) {
        return await db
          .insert(studentFees)
          .values({
            studentId: student.id,
            feeTypeId,
            term,
            session,
            amount: tuitionLedger ? String(tuitionLedger.entries.find(entry => entry.studentDbId===student.id)!.tuitionAssigned) : feeType.amount,
            status: 'pending',
            dueDate: new Date(dueDate),
            notes
          })
          .returning();
      }
      return null;
    });

    const results = await Promise.all(studentFeePromises);
    return results.filter(result => result !== null).flat();
  }

  async getStudentFees(studentId: string, term?: string, session?: string, classId?: string): Promise<StudentFeeWithDetails[]> {
    const conditions = [eq(studentFees.studentId, studentId)];
    if (term) conditions.push(eq(studentFees.term, term));
    if (session) conditions.push(eq(studentFees.session, session));
    // Note: classId not used for fees filtering as fees follow the student regardless of class

    const results = await db
      .select()
      .from(studentFees)
      .leftJoin(feeTypes, eq(studentFees.feeTypeId, feeTypes.id))
      .leftJoin(students, eq(studentFees.studentId, students.id))
      .leftJoin(users, eq(students.userId, users.id))
      .where(and(...conditions));

    // Get payments for each student fee
    const studentFeeIds = results.map(r => r.student_fees.id);
    const paymentsResults = studentFeeIds.length > 0 ? 
      await db.select().from(payments).where(inArray(payments.studentFeeId, studentFeeIds)) : [];

    return results.map(({ student_fees: studentFee, fee_types: feeType, students: student, users: user }) => ({
      ...studentFee,
      feeType: feeType!,
      student: {
        ...student!,
        user: user!
      },
      payments: paymentsResults.filter(p => p.studentFeeId === studentFee.id)
    }));
  }

  async getAllStudentFees(schoolId?: string, term?: string, session?: string): Promise<StudentFeeWithDetails[]> {
    const conditions = [];
    if (schoolId) conditions.push(eq(classes.schoolId, schoolId));
    if (term) conditions.push(eq(studentFees.term, term));
    if (session) conditions.push(eq(studentFees.session, session));

    let query = db
      .select()
      .from(studentFees)
      .leftJoin(feeTypes, eq(studentFees.feeTypeId, feeTypes.id))
      .leftJoin(students, eq(studentFees.studentId, students.id))
      .leftJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id));

    if (conditions.length > 0) {
      query = query.where(and(...conditions));
    }

    const results = await query;

    return results.map(({ student_fees: studentFee, fee_types: feeType, students: student, users: user }) => ({
      ...studentFee,
      feeType: feeType!,
      student: {
        ...student!,
        user: user!
      },
      payments: []
    }));
  }

  async updateStudentFeeStatus(id: string, status: string): Promise<StudentFee> {
    const [updated] = await db
      .update(studentFees)
      .set({ status, updatedAt: new Date() })
      .where(eq(studentFees.id, id))
      .returning();
    return updated;
  }

  async recordPayment(paymentData: InsertPayment): Promise<Payment> {
    const [payment] = await db
      .insert(payments)
      .values(paymentData)
      .returning();

    // Update the student fee status if fully paid
    const studentFee = await db.select().from(studentFees).where(eq(studentFees.id, paymentData.studentFeeId));
    if (studentFee.length > 0) {
      const totalPaid = await this.getTotalPaidForStudentFee(paymentData.studentFeeId);
      const feeAmount = Number(studentFee[0].amount);
      
      if (totalPaid >= feeAmount) {
        await this.updateStudentFeeStatus(paymentData.studentFeeId, 'paid');
      }
    }

    return payment;
  }

  async getTotalPaidForStudentFee(studentFeeId: string): Promise<number> {
    const paymentsResult = await db
      .select()
      .from(payments)
      .where(eq(payments.studentFeeId, studentFeeId));
    
    return paymentsResult.reduce((total, payment) => total + Number(payment.amount), 0);
  }

  async getPayments(studentId?: string, studentFeeId?: string, schoolId?: string, term?: string, session?: string, classId?: string): Promise<PaymentWithDetails[]> {
    const conditions = [];
    if (studentId) conditions.push(eq(payments.studentId, studentId));
    if (studentFeeId) conditions.push(eq(payments.studentFeeId, studentFeeId));
    if (term) conditions.push(eq(studentFees.term, term));
    if (session) conditions.push(eq(studentFees.session, session));
    if (schoolId) conditions.push(eq(feeTypes.schoolId, schoolId));
    // Note: classId not used for payments filtering as payments follow the student regardless of class

    const results = await db
      .select()
      .from(payments)
      .leftJoin(studentFees, eq(payments.studentFeeId, studentFees.id))
      .leftJoin(feeTypes, eq(studentFees.feeTypeId, feeTypes.id))
      .leftJoin(students, eq(payments.studentId, students.id))
      .leftJoin(users, eq(students.userId, users.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(payments.paymentDate));

    const recordedByUserIds = results.map(r => r.payments.recordedBy).filter(Boolean) as string[];
    const uniqueRecordedByIds = Array.from(new Set(recordedByUserIds));
    
    const recordedByUsers: Record<string, any> = {};
    if (uniqueRecordedByIds.length > 0) {
      const recordedByUsersData = await db
        .select({
          id: users.id,
          firstName: users.firstName, middleName: users.middleName,
          lastName: users.lastName,
          email: users.email,
          role: users.role,
        })
        .from(users)
        .where(sql`${users.id} IN ${uniqueRecordedByIds}`);
      
      recordedByUsersData.forEach(u => {
        recordedByUsers[u.id] = u;
      });
    }

    return results.map(({ payments: payment, student_fees: studentFee, fee_types: feeType, students: student, users: user }) => ({
      ...payment,
      studentFee: studentFee ? {
        ...studentFee,
        feeType: feeType
      } : null,
      student: student ? {
        ...student,
        user: user
      } : null,
      recordedBy: payment.recordedBy ? recordedByUsers[payment.recordedBy] : null
    }));
  }

  async getPaymentById(id: string): Promise<PaymentWithDetails | undefined> {
    const [result] = await db
      .select()
      .from(payments)
      .leftJoin(studentFees, eq(payments.studentFeeId, studentFees.id))
      .leftJoin(feeTypes, eq(studentFees.feeTypeId, feeTypes.id))
      .leftJoin(students, eq(payments.studentId, students.id))
      .leftJoin(users, eq(students.userId, users.id))
      .where(eq(payments.id, id));

    if (!result) return undefined;

    const { payments: payment, student_fees: studentFee, fee_types: feeType, students: student, users: user } = result;

    return {
      ...payment,
      studentFee: {
        ...studentFee!,
        feeType: feeType!
      },
      student: {
        ...student!,
        user: user!
      }
    };
  }

  async getStudentPaymentLedger(schoolId: string, classId?: string, term?: string, session?: string, confirmedFrom?: string, confirmedTo?: string) {
    return db.transaction(async tx => {
      const academicRows = await tx.execute(sql`SELECT current_term AS "currentTerm",current_session AS "currentSession" FROM schools WHERE id=${schoolId}`);
      const academic = academicRows.rows[0] as { currentTerm: string; currentSession: string } | undefined;
      const history = await loadFinanceHistory(tx, schoolId);
      const historyIds = history.studentIds.length ? sql.join(history.studentIds.map(id => sql`${id}`), sql`,`) : sql`NULL`;
      const rows = await tx.execute(sql`
        WITH allocated AS (
          SELECT fpr.student_id,fpr.amount,fpr.purpose,fpr.payment_date,fpr.confirmed_at,fpr.id AS payment_id
          FROM fee_payment_records fpr
          WHERE fpr.school_id=${schoolId} AND fpr.status='confirmed' AND fpr.student_id IS NOT NULL
            ${term ? sql`AND fpr.term=${term}` : sql``} ${session ? sql`AND fpr.session=${session}` : sql``}
            ${confirmedDateClause('fpr', confirmedFrom, confirmedTo)}
          UNION ALL
          SELECT fpss.student_id,fpss.amount,COALESCE(fpss.purpose,fpr.purpose),fpr.payment_date,fpr.confirmed_at,fpr.id
          FROM fee_payment_student_splits fpss JOIN fee_payment_records fpr ON fpr.id=fpss.payment_record_id
          WHERE fpr.school_id=${schoolId} AND fpr.status='confirmed'
            ${term ? sql`AND fpr.term=${term}` : sql``} ${session ? sql`AND fpr.session=${session}` : sql``}
            ${confirmedDateClause('fpr', confirmedFrom, confirmedTo)}
        ), classified AS (
          SELECT a.*,EXISTS(SELECT 1 FROM fee_types ft WHERE ft.school_id=${schoolId} AND ft.is_tuition=true AND ft.name=a.purpose) AS is_tuition
          FROM allocated a
        ), totals AS (
          SELECT student_id,SUM(amount) AS paid,COALESCE(SUM(amount) FILTER(WHERE is_tuition),0) AS tuition_paid,
            COALESCE(SUM(amount) FILTER(WHERE NOT is_tuition),0) AS other_paid,COUNT(DISTINCT payment_id) AS payment_count,
            MAX(payment_date) AS last_payment,MAX(confirmed_at AT TIME ZONE 'UTC') AS last_confirmed
          FROM classified GROUP BY student_id
        ), charges AS (
          SELECT sf.student_id,SUM(sf.amount) AS amount FROM student_fees sf JOIN fee_types ft ON ft.id=sf.fee_type_id
          WHERE sf.term=${term || ''} AND sf.session=${session || ''} AND ft.school_id=${schoolId} AND ft.is_tuition=true
          GROUP BY sf.student_id
        )
        SELECT s.id AS "studentDbId",s.student_id AS "studentId",u.first_name AS "firstName",u.middle_name AS "middleName",u.last_name AS "lastName",
          s.class_id AS "classId",c.name AS "className",u.school_id AS "schoolId",s.parent_whatsapp AS "parentWhatsapp",s.discount,u.is_active AS "accountActive",
          s.student_type AS "studentType",s.student_type_flipped_term AS "flippedTerm",s.student_type_flipped_session AS "flippedSession",
          to_jsonb(s)->>'status' AS status,charges.amount AS "savedTuition",
          COALESCE(t.paid,0) AS "totalPaid",COALESCE(t.tuition_paid,0) AS "tuitionPaid",COALESCE(t.other_paid,0) AS "nonTuitionPaid",
          COALESCE(t.payment_count,0) AS "paymentCount",t.last_payment AS "lastPaymentDate",t.last_confirmed AS "lastConfirmedAt",
          COALESCE((SELECT jsonb_agg(proof) FROM (
            SELECT DISTINCT a.class_id AS "classId",ac.name AS "className",'assessment' AS kind
            FROM assessments a JOIN classes ac ON ac.id=a.class_id WHERE a.student_id=s.id AND a.term=${term || ''} AND a.session=${session || ''} AND ac.school_id=${schoolId}
            UNION SELECT DISTINCT pr.from_class_id,pc.name,'promotion' FROM promotion_records pr LEFT JOIN classes pc ON pc.id=pr.from_class_id
            WHERE pr.student_id=s.id AND pr.school_id=${schoolId} AND pr.session=${session || ''} AND pr.is_bulk=true
          ) proof),'[]'::jsonb) AS "legacyClasses"
        FROM students s JOIN users u ON u.id=s.user_id LEFT JOIN classes c ON c.id=s.class_id
        LEFT JOIN totals t ON t.student_id=s.id LEFT JOIN charges ON charges.student_id=s.id
        WHERE u.school_id=${schoolId} OR t.student_id IS NOT NULL OR charges.student_id IS NOT NULL OR s.id IN (${historyIds})
        ORDER BY u.last_name,u.first_name,s.id`);
      // Historical exact-scope rates survive fee-type deactivation. General
      // defaults are considered only for the current period and active types.
      const feeRows = await tx.execute(sql`SELECT id,is_active AS active FROM fee_types WHERE school_id=${schoolId} AND is_tuition=true`);
      const rateRows = await tx.execute(sql`SELECT r.class_id AS "classId",r.amount,r.term,r.session,r.student_type AS "studentType",r.fee_type_id AS "feeTypeId",ft.is_active AS active
        FROM tuition_class_amounts r JOIN fee_types ft ON ft.id=r.fee_type_id WHERE ft.school_id=${schoolId} AND ft.is_tuition=true`);
      const rates = rateRows.rows as any[];
      const entries = (rows.rows as any[]).flatMap(row => {
        const facts = resolveHistoricalTuition({ student: { ...row, paymentCount: Number(row.paymentCount) || 0 },schoolId,
          period: term && session ? { term,session } : undefined,
          currentPeriod: academic?.currentTerm && academic?.currentSession ? { term: academic.currentTerm,session: academic.currentSession } : undefined,
          rates,events: history.eventsByStudent.get(row.studentDbId),snapshots: history.snapshotsByStudent.get(row.studentDbId),classNames: history.classNames });
        if (!facts.included || classId && facts.classId !== classId) return [];
        const tuitionPaid = Number(row.tuitionPaid) || 0;
        return [{ ...row,...facts,accountActive: row.accountActive === true,totalAssigned: facts.tuitionAssigned,
          tuitionPaid,nonTuitionPaid: Number(row.nonTuitionPaid) || 0,totalPaid: Number(row.totalPaid) || 0,
          balance: facts.tuitionKnown ? Math.max(0,Math.round((facts.tuitionAssigned-tuitionPaid)*100)/100) : 0,
          paymentCount: Number(row.paymentCount) || 0,
          lastPaymentDate: row.lastPaymentDate ? new Date(row.lastPaymentDate).toISOString() : null,
          lastConfirmedAt: row.lastConfirmedAt ? new Date(row.lastConfirmedAt).toISOString() : null }];
      }).sort((a,b) => a.className.localeCompare(b.className) || a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
      return { entries: confirmedFrom || confirmedTo ? entries.filter(entry => entry.paymentCount > 0) : entries,
        meta: { hasTuitionFeeType: feeRows.rows.length > 0,hasGlobalTuition: rates.some(rate => !rate.term && !rate.session && rate.active !== false),
          hasScopedTuition: rates.some(rate => rate.term===term && rate.session===session),
          historical: !!term && !!session && (term!==academic?.currentTerm || session!==academic?.currentSession) } };
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
  }

  async getStudentTuitionBalances(schoolId: string, term: string, session: string) {
    const ledger = await this.getStudentPaymentLedger(schoolId, undefined, term, session);
    return ledger.entries.map(entry => ({ studentDbId: entry.studentDbId,tuitionAssigned: entry.tuitionAssigned,
      tuitionPaid: entry.tuitionPaid,tuitionKnown: entry.tuitionKnown,tuitionSource: entry.tuitionSource,tuitionReason: entry.tuitionReason }));
  }

  // Per-student confirmed-payment totals using the same UNION the Payment
  // Broadsheet relies on (records + multi-student splits). No purpose filter —
  // every confirmed payment in scope counts toward the student. Used by
  // getPaymentBroadsheet, getFinancialSummary, and getTuitionCollectionByClass
  // so all three views reconcile.
  private async getConfirmedPaymentTotalsByStudent(
    schoolId?: string,
    term?: string,
    session?: string,
    purpose?: string,
    confirmedFrom?: string,
    confirmedTo?: string,
  ): Promise<Map<string, number>> {
    const schoolFpr = schoolId ? sql`AND fpr.school_id = ${schoolId}` : sql``;
    const termFpr = term ? sql`AND fpr.term = ${term}` : sql``;
    const sessFpr = session ? sql`AND fpr.session = ${session}` : sql``;
    const purposeFpr = purpose ? sql`AND fpr.purpose = ${purpose}` : sql``;
    const schoolFpr2 = schoolId ? sql`AND fpr2.school_id = ${schoolId}` : sql``;
    const termFpr2 = term ? sql`AND fpr2.term = ${term}` : sql``;
    const sessFpr2 = session ? sql`AND fpr2.session = ${session}` : sql``;
    const purposeFpr2 = purpose ? sql`AND COALESCE(fpss.purpose, fpr2.purpose) = ${purpose}` : sql``;

    const rows = await db.execute(sql`
      SELECT student_id AS "studentId",
             COALESCE(SUM(amount), 0)::numeric AS "totalPaid"
      FROM (
        SELECT fpr.student_id, fpr.amount
        FROM fee_payment_records fpr
        WHERE fpr.status = 'confirmed'
          AND fpr.student_id IS NOT NULL
          ${schoolFpr} ${termFpr} ${sessFpr} ${purposeFpr} ${confirmedDateClause('fpr', confirmedFrom, confirmedTo)}
        UNION ALL
        SELECT fpss.student_id, fpss.amount
        FROM fee_payment_student_splits fpss
        JOIN fee_payment_records fpr2 ON fpr2.id = fpss.payment_record_id
        WHERE fpr2.status = 'confirmed'
          ${schoolFpr2} ${termFpr2} ${sessFpr2} ${purposeFpr2} ${confirmedDateClause('fpr2', confirmedFrom, confirmedTo)}
      ) combined
      GROUP BY student_id
    `);
    const out = new Map<string, number>();
    for (const r of (((rows as any).rows ?? rows) as any[])) {
      out.set(r.studentId, Number(r.totalPaid || 0));
    }
    return out;
  }

  async getPaymentBroadsheet(schoolId: string, term: string, session: string, confirmedFrom?: string, confirmedTo?: string) {
    const { entries } = await this.getStudentPaymentLedger(schoolId, undefined, term, session, confirmedFrom, confirmedTo);
    const groups = new Map<string, { classId: string; className: string; students: any[] }>();
    for (const entry of entries) {
      const classId = entry.classId || 'unverified';
      if (!groups.has(classId)) groups.set(classId, { classId,className: entry.className,students: [] });
      groups.get(classId)!.students.push({ studentId: entry.studentDbId,firstName: entry.firstName,middleName: entry.middleName,lastName: entry.lastName,
        sowaId: entry.studentId,totalAssigned: entry.tuitionAssigned,totalPaid: entry.tuitionPaid,balance: entry.balance,
        tuitionKnown: entry.tuitionKnown,tuitionSource: entry.tuitionSource,tuitionReason: entry.tuitionReason,
        nonTuitionPaid: entry.nonTuitionPaid,status: (!entry.tuitionKnown ? 'unverified' : entry.balance===0 ? 'paid' : entry.tuitionPaid>0 ? 'partial' : 'unpaid') as 'unverified' | 'paid' | 'partial' | 'unpaid' });
    }
    const totals = (students: any[]) => students.reduce((sum,entry) => ({totalAssigned: sum.totalAssigned+(entry.tuitionKnown ? entry.totalAssigned : 0),
      totalPaid: sum.totalPaid+entry.totalPaid,balance: sum.balance+(entry.tuitionKnown ? entry.balance : 0),
      unverifiedCount: sum.unverifiedCount+(entry.tuitionKnown ? 0 : 1)}),{totalAssigned:0,totalPaid:0,balance:0,unverifiedCount:0});
    const classes = Array.from(groups.values()).map(group => ({ ...group,classTotals: totals(group.students) }));
    return { classes,grandTotal: totals(classes.flatMap(group => group.students)) };
  }

  async getFinancialSummary(schoolId?: string, term?: string, session?: string): Promise<{
    totalFees: number;
    totalPaid: number;
    totalPending: number;
    totalOverdue: number;
    totalRevenue: number;
    actualTuitionCollected: number;
    totalOutstanding: number;
    collectionRate: number | null;
    studentsOwing: number;
    totalPosFees: number;
    tuitionUnverifiedCount: number;
    typeBreakdown: {
      new:       { totalFees: number; actualCollected: number; studentsOwing: number };
      returning: { totalFees: number; actualCollected: number; studentsOwing: number };
    };
  }> {
    const revenueConditions: any[] = [eq(feePaymentRecords.status, 'confirmed')];
    if (schoolId) revenueConditions.push(eq(feePaymentRecords.schoolId, schoolId));
    if (term) revenueConditions.push(eq(feePaymentRecords.term, term));
    if (session) revenueConditions.push(eq(feePaymentRecords.session, session));

    const [revenueRow] = await db
      .select({ total: sql<string>`COALESCE(SUM(${feePaymentRecords.amount}), 0)` })
      .from(feePaymentRecords)
      .where(and(...revenueConditions));
    const totalRevenue = Number(revenueRow?.total || 0);

    const schoolIds = schoolId ? [schoolId] : (await db.select({id:schools.id}).from(schools)).map(row=>row.id);
    const ledgers = await Promise.all(schoolIds.map(id=>this.getStudentPaymentLedger(id, undefined, term, session)));
    const summary = summarizeTuition(ledgers.flatMap(ledger=>ledger.entries));

    // Sum POS fees absorbed for Moniepoint-matched allocations.
    // Fee per allocation = |bankTransactionAmount - allocatedAmount|.
    const posFeeRows = await db.execute(sql`
      SELECT COALESCE(SUM(ABS(bt.amount - pa.allocated_amount)), 0) AS total
      FROM payment_allocations pa
      JOIN bank_transactions bt ON bt.id = pa.bank_transaction_id
      JOIN bank_statements bs ON bs.id = bt.statement_id
      JOIN fee_payment_records fpr ON fpr.id = pa.payment_record_id
      WHERE bs.bank_format = 'moniepoint'
        AND fpr.status = 'confirmed'
        ${schoolId ? sql`AND fpr.school_id = ${schoolId}` : sql``}
        ${term ? sql`AND fpr.term = ${term}` : sql``}
        ${session ? sql`AND fpr.session = ${session}` : sql``}
    `);
    const totalPosFees = Number(((posFeeRows as any).rows ?? posFeeRows)[0]?.total || 0);

    return { ...summary, totalPending:0, totalOverdue:0, totalRevenue, totalPosFees };
  }

  async getTuitionCollectionByClass(schoolId: string, term?: string, session?: string) {
    const { entries } = await this.getStudentPaymentLedger(schoolId, undefined, term, session);
    const schoolClasses = await db.select({ id: classes.id,name: classes.name }).from(classes).where(eq(classes.schoolId,schoolId));
    const groups = new Map<string, { className: string; entries: typeof entries }>(schoolClasses.map(cls => [cls.id,{className:cls.name,entries:[]} ]));
    for (const entry of entries) {
      const id = entry.classId || 'unverified';
      if (!groups.has(id)) groups.set(id,{className:entry.className,entries:[]});
      groups.get(id)!.entries.push(entry);
    }
    return Array.from(groups).map(([classId,group]) => {
      const summary = summarizeTuition(group.entries);
      return { classId,className: group.className,activeStudentCount: group.entries.length,
        expectedTuition: summary.totalFees,tuitionCollected: summary.actualTuitionCollected,
        tuitionConfirmed: summary.totalPaid,tuitionUnverifiedCount: summary.tuitionUnverifiedCount,
        collectionRate: summary.tuitionUnverifiedCount>0 || summary.totalFees===0 ? null : summary.collectionRate };
    });
  }

  // Settings operations
  async getSetting(key: string): Promise<Setting | undefined> {
    const [setting] = await db.select().from(settings).where(eq(settings.key, key));
    return setting || undefined;
  }

  async setSetting(key: string, value: string): Promise<Setting> {
    const existingSetting = await this.getSetting(key);
    
    if (existingSetting) {
      const [updatedSetting] = await db
        .update(settings)
        .set({ value, updatedAt: new Date() })
        .where(eq(settings.key, key))
        .returning();
      return updatedSetting;
    } else {
      const [newSetting] = await db
        .insert(settings)
        .values({ key, value })
        .returning();
      return newSetting;
    }
  }

  // Academic Sessions and Terms Management
  async createAcademicSession(sessionData: InsertAcademicSession): Promise<AcademicSession> {
    const [session] = await db
      .insert(academicSessions)
      .values(sessionData)
      .returning();
    return session;
  }

  async getAcademicSessions(): Promise<AcademicSession[]> {
    return await db.select().from(academicSessions).orderBy(desc(academicSessions.createdAt));
  }

  async getActiveAcademicSession(): Promise<AcademicSession | undefined> {
    const [session] = await db.select().from(academicSessions).where(eq(academicSessions.isActive, true));
    return session;
  }

  async setActiveAcademicSession(sessionId: string): Promise<AcademicSession> {
    // Deactivate all sessions first
    await db.update(academicSessions).set({ isActive: false });
    
    // Activate the selected session
    const [session] = await db
      .update(academicSessions)
      .set({ isActive: true, updatedAt: new Date() })
      .where(eq(academicSessions.id, sessionId))
      .returning();
    return session;
  }

  async createAcademicTerm(termData: InsertAcademicTerm): Promise<AcademicTerm> {
    const [term] = await db
      .insert(academicTerms)
      .values(termData)
      .returning();
    return term;
  }

  async getAcademicTerms(sessionId?: string): Promise<AcademicTerm[]> {
    let query = db.select().from(academicTerms);
    
    if (sessionId) {
      query = query.where(eq(academicTerms.sessionId, sessionId));
    }
    
    return await query.orderBy(asc(academicTerms.termName));
  }

  async getActiveTerm(): Promise<AcademicTerm | undefined> {
    const [term] = await db.select().from(academicTerms).where(eq(academicTerms.isActive, true));
    return term;
  }

  async setActiveTerm(termId: string): Promise<AcademicTerm> {
    // Deactivate all terms first
    await db.update(academicTerms).set({ isActive: false });
    
    // Activate the selected term
    const [term] = await db
      .update(academicTerms)
      .set({ isActive: true, updatedAt: new Date() })
      .where(eq(academicTerms.id, termId))
      .returning();
    return term;
  }

  // Student Promotion System
  async promoteStudentsToNextClass(currentClassId: string, nextClassId: string, studentIds: string[]): Promise<void> {
    await db
      .update(students)
      .set({ 
        classId: nextClassId,
        updatedAt: new Date()
      })
      .where(inArray(students.id, studentIds));
  }

  async hasBulkPromotionForSession(schoolId: string, session: string): Promise<{ promoted: boolean; promotedAt: Date | null; count: number }> {
    const rows = await db
      .select({ createdAt: promotionRecords.createdAt })
      .from(promotionRecords)
      .where(and(
        eq(promotionRecords.schoolId, schoolId),
        eq(promotionRecords.session, session),
        eq(promotionRecords.isBulk, true)
      ));
    return {
      promoted: rows.length > 0,
      promotedAt: rows.length > 0 ? rows[0].createdAt : null,
      count: rows.length,
    };
  }

  async recordPromotions(rows: { schoolId: string; session: string; studentId: string; fromClassId: string; toClassId: string; isBulk: boolean; promotedBy?: string }[]): Promise<void> {
    if (rows.length === 0) return;
    await db.insert(promotionRecords).values(rows);
  }

  async executeBulkPromotion(args: { schoolId: string; session: string; term?: string; promotedBy?: string; history?: HistoryContext; promotions: { currentClassId: string; nextClassId: string; studentIds: string[] }[] }): Promise<{ totalPromoted: number; totalGraduated: number }> {
    const { schoolId, session, term, promotedBy, promotions } = args;
    let totalPromoted = 0;
    let totalGraduated = 0;

    await db.transaction(async (tx) => {
      await setHistoryContext(tx, { ...args.history, actorId: promotedBy, action: 'promotion' });
      await lockHistorySchools(tx, [schoolId]);
      const [lockedSchool] = await tx.select().from(schools).where(eq(schools.id, schoolId));
      if (lockedSchool?.currentSession !== session || lockedSchool.currentTerm !== 'Third Term') throw Object.assign(new Error('School academic period changed; refresh before promoting'), { invalidPromotion: true });
      // Serialize bulk promotion per school+session: an advisory transaction lock
      // makes a concurrent second run (even with DISJOINT student sets, which the
      // per-student unique index would not catch) wait here, then fail the
      // already-promoted recheck below and roll back.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`bulk-promotion:${schoolId}:${session}`}))`);
      const [alreadyRun] = await tx
        .select({ id: promotionRecords.id })
        .from(promotionRecords)
        .where(and(
          eq(promotionRecords.schoolId, schoolId),
          eq(promotionRecords.session, session),
          eq(promotionRecords.isBulk, true)
        ))
        .limit(1);
      if (alreadyRun) {
        throw Object.assign(new Error("Students were already promoted for this session"), { alreadyPromoted: true });
      }

      // Validate ownership & membership INSIDE the transaction:
      // - every from/to class must belong to this school ('graduated' allowed as target)
      // - every student must currently be in the class they're promoted from
      const classIds = Array.from(new Set(promotions.flatMap(p =>
        p.nextClassId === 'graduated' ? [p.currentClassId] : [p.currentClassId, p.nextClassId]
      )));
      const ownedClasses = await tx
        .select({ id: classes.id, schoolId: classes.schoolId })
        .from(classes)
        .where(inArray(classes.id, classIds));
      const ownedIds = new Set(ownedClasses.filter(c => c.schoolId === schoolId).map(c => c.id));
      for (const cid of classIds) {
        if (!ownedIds.has(cid)) {
          throw Object.assign(new Error(`Class ${cid} does not belong to this school`), { invalidPromotion: true });
        }
      }
      const allStudentIds = promotions.flatMap(p => p.studentIds);
      const studentRows = await tx
        .select({ id: students.id, classId: students.classId, status: students.status })
        .from(students)
        .where(inArray(students.id, allStudentIds)).orderBy(students.id).for('update');
      if (studentRows.some(s => s.status !== 'active')) throw Object.assign(new Error('Only active students can be promoted'), { invalidPromotion: true });
      if (new Set(allStudentIds).size !== allStudentIds.length) throw Object.assign(new Error('A student cannot appear twice in a promotion'), { invalidPromotion: true });
      const studentClass = new Map(studentRows.map(s => [s.id, s.classId]));
      for (const p of promotions) {
        for (const sid of p.studentIds) {
          if (studentClass.get(sid) !== p.currentClassId) {
            throw Object.assign(new Error("One or more students are not currently in the class they are being promoted from"), { invalidPromotion: true });
          }
        }
      }

      // Ledger rows FIRST: the unique partial index (school_id, session, student_id)
      // WHERE is_bulk makes a concurrent second bulk run fail here and roll back
      // before any student rows are touched.
      const ledgerRows = promotions.flatMap(p =>
        p.studentIds.map(studentId => ({
          schoolId,
          session,
          studentId,
          fromClassId: p.currentClassId,
          toClassId: p.nextClassId,
          isBulk: true,
          promotedBy,
        }))
      );
      if (ledgerRows.length === 0) return;
      await tx.insert(promotionRecords).values(ledgerRows);

      for (const p of promotions) {
        if (p.studentIds.length === 0) continue;
        if (p.nextClassId === 'graduated') {
          const targetStudents = await tx
            .select({ userId: students.userId })
            .from(students)
            .where(inArray(students.id, p.studentIds));
          await tx
            .update(students)
            .set({ status: 'graduated', statusSession: session, statusTerm: term, updatedAt: new Date() })
            .where(inArray(students.id, p.studentIds));
          const userIds = targetStudents.map(s => s.userId).filter(Boolean) as string[];
          if (userIds.length > 0) {
            await tx.update(users).set({ isActive: false }).where(inArray(users.id, userIds));
          }
          totalGraduated += p.studentIds.length;
        } else {
          await tx
            .update(students)
            .set({ classId: p.nextClassId, updatedAt: new Date() })
            .where(inArray(students.id, p.studentIds));
          totalPromoted += p.studentIds.length;
        }
      }
    });

    return { totalPromoted, totalGraduated };
  }

  async markStudentsAsGraduated(studentIds: string[], session?: string, term?: string): Promise<void> {
    const targetStudents = await db
      .select({ userId: students.userId })
      .from(students)
      .where(inArray(students.id, studentIds));

    await db
      .update(students)
      .set({ 
        status: 'graduated',
        statusSession: session,
        statusTerm: term,
        updatedAt: new Date()
      })
      .where(inArray(students.id, studentIds));

    const userIds = targetStudents.map(s => s.userId).filter(Boolean) as string[];
    if (userIds.length > 0) {
      await db
        .update(users)
        .set({ isActive: false })
        .where(inArray(users.id, userIds));
    }
  }

  async getStudentSchoolIds(studentIds: string[]): Promise<{ id: string; schoolId: string | null }[]> {
    const rows = await db
      .select({ id: students.id, schoolId: classes.schoolId })
      .from(students)
      .leftJoin(classes, eq(students.classId, classes.id))
      .where(inArray(students.id, studentIds));
    return rows;
  }

  async markStudentsAsWithdrawn(studentIds: string[], history: HistoryContext = {}): Promise<void> {
    if (!studentIds.length) return;
    await db.transaction(async (tx) => {
      await setHistoryContext(tx, { ...history, action: 'withdrawal' });
      const ids = Array.from(new Set(studentIds)).sort();
      const schoolsForStudents = await tx.select({ id: students.id, schoolId: classes.schoolId }).from(students).innerJoin(classes, eq(students.classId, classes.id)).where(inArray(students.id, ids));
      if (schoolsForStudents.length !== ids.length) throw new StudentHistoryError('One or more students were not found');
      if (history.actorRole && history.actorRole !== 'admin' && schoolsForStudents.some(s => s.schoolId !== history.schoolId)) throw new StudentHistoryError('Cannot manage students outside your school', 403);
      await lockHistorySchools(tx, schoolsForStudents.map(s => s.schoolId!).filter(Boolean));
      if (!await claimHistoryCommand(tx, history, { action: 'withdrawal', studentIds: ids, reason: history.reason ?? null })) return;
      const rows = await tx.select().from(students).where(inArray(students.id, ids)).orderBy(students.id).for('update');
      const originalSchools = new Map(schoolsForStudents.map(s => [s.id, s.schoolId]));
      const classRows = await tx.select().from(classes).where(inArray(classes.id, Array.from(new Set(rows.map(s => s.classId)))));
      const schoolByClass = new Map(classRows.map(c => [c.id,c.schoolId]));
      if (rows.some(s => schoolByClass.get(s.classId) !== originalSchools.get(s.id))) throw new StudentHistoryError('Student school changed; refresh before withdrawing', 409);
      if (rows.some(s => s.status === 'graduated')) throw new StudentHistoryError('Graduated students cannot be marked withdrawn');
      // Repeated unkeyed clicks are no-ops. They preserve the original period.
      const changing = rows.filter(s => s.status !== 'withdrawn');
      if (!changing.length) return;
      await tx.update(students).set({ status: 'withdrawn', updatedAt: new Date() }).where(inArray(students.id, changing.map(s => s.id)));
      await tx.update(users).set({ isActive: false }).where(inArray(users.id, changing.map(s => s.userId)));
    });
  }

  async getGraduatedStudents(schoolId?: string): Promise<StudentWithDetails[]> {
    let query = db
      .select()
      .from(students)
      .leftJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .where(schoolId ? and(eq(classes.schoolId, schoolId), eq(students.status, 'graduated')) : eq(students.status, 'graduated'));

    const studentsData = await query;
    return studentsData.map(({ students: student, users: user, classes: classData }) => ({
      ...student,
      user: user!,
      class: classData!,
      assessments: []
    }));
  }

  async getWithdrawnStudents(schoolId?: string): Promise<StudentWithDetails[]> {
    let query = db
      .select()
      .from(students)
      .leftJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .where(schoolId ? and(eq(classes.schoolId, schoolId), eq(students.status, 'withdrawn')) : eq(students.status, 'withdrawn'));

    const studentsData = await query;
    return studentsData.map(({ students: student, users: user, classes: classData }) => ({
      ...student,
      user: user!,
      class: classData!,
      assessments: []
    }));
  }

  async getPromotionMismatches(schoolId: string, term: string, session: string): Promise<{
    mismatched: Array<{ id: string; studentId: string; firstName: string | null; middleName: string | null; lastName: string | null; currentClassId: string; currentClassName: string; resolvedClassId: string; resolvedClassName: string; status: string }>;
    noHistory: Array<{ id: string; studentId: string; firstName: string | null; middleName: string | null; lastName: string | null; currentClassId: string; currentClassName: string; status: string }>;
  }> {
    // 1. All active+graduated students in this school
    const schoolStudents = await db
      .select({
        id: students.id,
        userId: students.userId,
        classId: students.classId,
        studentId: students.studentId,
        status: students.status,
        firstName: users.firstName,
        middleName: users.middleName,
        lastName: users.lastName,
        currentClassName: classes.name,
      })
      .from(students)
      .innerJoin(classes, eq(students.classId, classes.id))
      .innerJoin(users, eq(students.userId, users.id))
      .where(and(
        eq(classes.schoolId, schoolId),
        inArray(students.status, ['active', 'graduated'])
      ));

    if (schoolStudents.length === 0) return { mismatched: [], noHistory: [] };

    const studentIds = schoolStudents.map(s => s.id);

    // 2. Distinct (studentId, classId) for the given term+session
    const termRows = await db
      .selectDistinct({ studentId: assessments.studentId, classId: assessments.classId })
      .from(assessments)
      .where(and(
        inArray(assessments.studentId, studentIds),
        eq(assessments.term, term),
        eq(assessments.session, session)
      ));

    const termClassByStudent = new Map<string, string>();
    for (const a of termRows) termClassByStudent.set(a.studentId, a.classId);

    // 3. For students with no term assessment, fall back to most recent from any term
    const withoutTermIds = studentIds.filter(id => !termClassByStudent.has(id));
    const recentClassByStudent = new Map<string, string>();

    if (withoutTermIds.length > 0) {
      // Numeric order for terms so we can compare correctly
      const termOrderVal = term === 'First Term' ? 1 : term === 'Second Term' ? 2 : 3;

      // Only include assessments from periods <= selected term/session
      // (exclude post-promotion records that could give wrong rollback targets)
      const notFutureFilter = sql`(
        ${assessments.session} < ${session}
        OR (
          ${assessments.session} = ${session}
          AND CASE ${assessments.term}
            WHEN 'First Term' THEN 1
            WHEN 'Second Term' THEN 2
            WHEN 'Third Term' THEN 3
            ELSE 0
          END <= ${termOrderVal}
        )
      )`;

      const recentRows = await db
        .select({ studentId: assessments.studentId, classId: assessments.classId })
        .from(assessments)
        .where(and(
          inArray(assessments.studentId, withoutTermIds),
          notFutureFilter
        ))
        .orderBy(
          desc(assessments.session),
          sql`CASE ${assessments.term} WHEN 'Third Term' THEN 3 WHEN 'Second Term' THEN 2 WHEN 'First Term' THEN 1 ELSE 0 END DESC`,
          desc(assessments.createdAt)
        );

      for (const a of recentRows) {
        if (!recentClassByStudent.has(a.studentId)) recentClassByStudent.set(a.studentId, a.classId);
      }
    }

    // 4. Fetch class names for all resolved class IDs
    const resolvedIds = new Set([...termClassByStudent.values(), ...recentClassByStudent.values()]);
    const classNameMap = new Map<string, string>();
    if (resolvedIds.size > 0) {
      const classRows = await db
        .select({ id: classes.id, name: classes.name })
        .from(classes)
        .where(inArray(classes.id, [...resolvedIds]));
      for (const c of classRows) classNameMap.set(c.id, c.name);
    }

    // 5. Categorise
    const mismatched: Array<any> = [];
    const noHistory: Array<any> = [];

    for (const s of schoolStudents) {
      const resolvedClassId = termClassByStudent.get(s.id) ?? recentClassByStudent.get(s.id);
      const base = {
        id: s.id, studentId: s.studentId,
        firstName: s.firstName, middleName: s.middleName, lastName: s.lastName,
        currentClassId: s.classId, currentClassName: s.currentClassName, status: s.status,
      };
      if (!resolvedClassId) {
        noHistory.push(base);
      } else if (resolvedClassId !== s.classId || s.status === 'graduated') {
        mismatched.push({ ...base, resolvedClassId, resolvedClassName: classNameMap.get(resolvedClassId) ?? '' });
      }
    }

    return { mismatched, noHistory };
  }

  async rollbackStudentClasses(moves: { studentId: string; targetClassId: string }[], history: HistoryContext = {}): Promise<number> {
    if (!moves.length) return 0;
    return db.transaction(async (tx) => {
      await setHistoryContext(tx, { ...history, action: 'rollback' });
      const owned = await tx.select({ id: students.id, schoolId: classes.schoolId }).from(students).innerJoin(classes, eq(students.classId, classes.id)).where(inArray(students.id, moves.map(m => m.studentId)));
      const destinations = await tx.select().from(classes).where(inArray(classes.id, moves.map(m => m.targetClassId)));
      await lockHistorySchools(tx, owned.map(s => s.schoolId!).concat(destinations.map(c => c.schoolId!)).filter(Boolean));
      if (!await claimHistoryCommand(tx, history, { action: 'rollback', moves, reason: history.reason ?? null })) return 0;
      for (const move of [...moves].sort((a,b) => a.studentId.localeCompare(b.studentId))) {
        await authorizeStudentMutation(tx, move.studentId, move.targetClassId, history);
        const [student] = await tx.select().from(students).where(eq(students.id, move.studentId)).for('update');
        if (student.status === 'withdrawn') throw new StudentHistoryError('Readmit a withdrawn student explicitly before correcting their class');
        await tx.update(students).set({ classId: move.targetClassId, status: 'active', updatedAt: new Date() }).where(eq(students.id, move.studentId));
        await tx.update(users).set({ isActive: true }).where(eq(users.id, student.userId));
      }
      return moves.length;
    });
  }

  // Enhanced student creation helper methods

  // Advanced term progression system
  async advanceAcademicTerm(): Promise<{ newTerm: string; newSession: string }> {
    try {
      // Get current active term and session
      const currentAcademicInfo = await this.getCurrentAcademicInfo();
      const currentTerm = currentAcademicInfo.currentTerm;
      const currentSession = currentAcademicInfo.currentSession;

      if (!currentTerm || !currentSession) {
        throw new Error("No active term or session found");
      }

      let newTerm: string;
      let newSession: string;

      // Determine next term progression
      if (currentTerm === "First Term") {
        newTerm = "Second Term";
        newSession = currentSession;
      } else if (currentTerm === "Second Term") {
        newTerm = "Third Term";
        newSession = currentSession;
      } else if (currentTerm === "Third Term") {
        // Advance to next session
        newTerm = "First Term";
        const [startYear, endYear] = currentSession.split('/');
        const nextStartYear = parseInt(startYear) + 1;
        const nextEndYear = parseInt(endYear) + 1;
        newSession = `${nextStartYear}/${nextEndYear}`;
      } else {
        throw new Error("Invalid current term");
      }

      // Check if new session needs to be created
      if (newSession !== currentSession) {
        const existingSession = await db
          .select()
          .from(academicSessions)
          .where(eq(academicSessions.sessionYear, newSession))
          .limit(1);

        if (existingSession.length === 0) {
          // Create new session
          await db.insert(academicSessions).values({
            sessionYear: newSession,
            startDate: new Date(),
            endDate: new Date(new Date().getFullYear() + 1, 7, 31), // End of next August
            isActive: false
          });
        }
      }

      // Get the session ID
      const [session] = await db
        .select()
        .from(academicSessions)
        .where(eq(academicSessions.sessionYear, newSession));

      if (!session) {
        throw new Error("Failed to find or create session");
      }

      // Check if new term exists for this session
      const existingTerm = await db
        .select()
        .from(academicTerms)
        .where(
          and(
            eq(academicTerms.sessionId, session.id),
            eq(academicTerms.termName, newTerm)
          )
        )
        .limit(1);

      let termId: string;

      if (existingTerm.length === 0) {
        // Create new term
        const [newTermRecord] = await db.insert(academicTerms).values({
          sessionId: session.id,
          termName: newTerm,
          startDate: new Date(),
          endDate: new Date(new Date().getTime() + 90 * 24 * 60 * 60 * 1000), // 90 days later
          isActive: false
        }).returning();
        termId = newTermRecord.id;
      } else {
        termId = existingTerm[0].id;
      }

      // Deactivate all current terms and sessions (scoped by school if needed)
      await db.update(academicTerms).set({ isActive: false });
      await db.update(academicSessions).set({ isActive: false });

      // Activate new session and term
      await db
        .update(academicSessions)
        .set({ isActive: true })
        .where(eq(academicSessions.id, session.id));

      await db
        .update(academicTerms)
        .set({ isActive: true })
        .where(eq(academicTerms.id, termId));

      return { newTerm, newSession };
    } catch (error) {
      console.error("Error advancing academic term:", error);
      throw error;
    }
  }









  async initializeAcademicCalendar(): Promise<{ session: string; term: string }> {
    try {
      // Check if any active session/term exists
      const currentInfo = await this.getCurrentAcademicInfo();
      if (currentInfo.currentSession && currentInfo.currentTerm) {
        return {
          session: currentInfo.currentSession,
          term: currentInfo.currentTerm
        };
      }

      // Use transaction for safe initialization
      return await db.transaction(async (tx) => {
        // Create default session for current academic year
        const currentYear = new Date().getFullYear();
        const sessionYear = `${currentYear}/${currentYear + 1}`;

        // Upsert session - create if doesn't exist
        let session;
        const [existingSession] = await tx
          .select()
          .from(academicSessions)
          .where(eq(academicSessions.sessionYear, sessionYear))
          .limit(1);

        if (existingSession) {
          session = existingSession;
        } else {
          [session] = await tx
            .insert(academicSessions)
            .values({
              sessionYear,
              startDate: new Date(),
              endDate: new Date(currentYear + 1, 7, 31), // End of next August
              isActive: false
            })
            .returning();
        }

        // Check if First Term already exists for this session
        const [existingTerm] = await tx
          .select()
          .from(academicTerms)
          .where(
            and(
              eq(academicTerms.sessionId, session.id),
              eq(academicTerms.termName, "First Term")
            )
          )
          .limit(1);

        let term;
        if (existingTerm) {
          term = existingTerm;
        } else {
          // Create First Term for this session
          [term] = await tx
            .insert(academicTerms)
            .values({
              termName: "First Term",
              sessionId: session.id,
              startDate: new Date(),
              endDate: new Date(currentYear, 11, 15), // Mid December
              resumptionDate: new Date(currentYear, 8, 15), // Mid September
              isActive: false
            })
            .returning();
        }

        // Safely deactivate other sessions and terms, then activate the new ones
        await tx.update(academicSessions).set({ isActive: false }).where(ne(academicSessions.id, session.id));
        await tx.update(academicTerms).set({ isActive: false }).where(ne(academicTerms.id, term.id));
        
        await tx.update(academicSessions)
          .set({ isActive: true })
          .where(eq(academicSessions.id, session.id));
        
        await tx.update(academicTerms)
          .set({ isActive: true })
          .where(eq(academicTerms.id, term.id));

        return {
          session: sessionYear,
          term: "First Term"
        };
      });
    } catch (error) {
      console.error("Error initializing academic calendar:", error);
      throw error;
    }
  }

  async getCurrentAcademicInfo(schoolId?: string, connection: Pick<typeof db, "select"> = db): Promise<{
    currentSession: string | null;
    currentTerm: string | null;
  }> {
    try {
      // If schoolId provided, use that school's own term/session
      if (schoolId) {
        const [school] = await connection
          .select({ currentTerm: schools.currentTerm, currentSession: schools.currentSession })
          .from(schools)
          .where(eq(schools.id, schoolId));
        if (school?.currentTerm && school?.currentSession) {
          return { currentSession: school.currentSession, currentTerm: school.currentTerm };
        }
      }

      // Fall back to global active flags
      const [activeSession] = await connection
        .select()
        .from(academicSessions)
        .where(eq(academicSessions.isActive, true));

      const [activeTerm] = await connection
        .select({
          termName: academicTerms.termName,
          sessionYear: academicSessions.sessionYear
        })
        .from(academicTerms)
        .leftJoin(academicSessions, eq(academicTerms.sessionId, academicSessions.id))
        .where(eq(academicTerms.isActive, true));

      return {
        currentSession: activeSession?.sessionYear || activeTerm?.sessionYear || null,
        currentTerm: activeTerm?.termName || null
      };
    } catch (error) {
      console.error("Error getting current academic info:", error);
      return { currentSession: null, currentTerm: null };
    }
  }

  async advanceAcademicTermForSchool(schoolId: string, history: HistoryContext = {}, expected?: { term: string; session: string }): Promise<{ newTerm: string; newSession: string; unchanged?: boolean }> {
    return db.transaction(async (tx) => {
      await setHistoryContext(tx, { ...history, action: 'academic_period' });
      if (history.actorRole && history.actorRole !== 'admin' && history.schoolId !== schoolId) throw new StudentHistoryError('Cannot change another school academic period', 403);
      await lockHistorySchools(tx, [schoolId]);
      try {
        const [school] = await tx.select().from(schools).where(eq(schools.id, schoolId));
        if (!school) throw new StudentHistoryError('School not found', 404);
        const currentInfo = { currentTerm: school.currentTerm, currentSession: school.currentSession };
        const currentTerm = currentInfo.currentTerm;
        const currentSession = currentInfo.currentSession;

        if (!currentTerm || !currentSession) {
          throw new Error("No active term or session found for this school");
        }
        // Recheck the requested source period under the school transaction lock.
        if (expected && !matchesReportPeriod({ term: currentTerm, session: currentSession }, expected)) {
          return { newTerm: currentTerm, newSession: currentSession, unchanged: true };
        }

        // The calendar cannot move to a new school session before its promotion.
        if (expected && currentTerm === "Third Term") {
          const [promotion] = await tx.select({ id: promotionRecords.id }).from(promotionRecords).where(and(
            eq(promotionRecords.schoolId, schoolId), eq(promotionRecords.session, currentSession), eq(promotionRecords.isBulk, true)
          )).limit(1);
          if (!promotion) throw new Error("Complete the school's bulk promotion before advancing the session");
        }
        let newTerm: string;
        let newSession: string;

        if (currentTerm === "First Term") {
          newTerm = "Second Term";
          newSession = currentSession;
        } else if (currentTerm === "Second Term") {
          newTerm = "Third Term";
          newSession = currentSession;
        } else if (currentTerm === "Third Term") {
          newTerm = "First Term";
          const [startYear, endYear] = currentSession.split('/');
          newSession = `${parseInt(startYear) + 1}/${parseInt(endYear) + 1}`;
        } else {
          throw new Error("Invalid current term");
        }

        // Ensure the session record exists in academic_sessions
        const existingSession = await tx
          .select()
          .from(academicSessions)
          .where(eq(academicSessions.sessionYear, newSession))
          .limit(1);

        if (existingSession.length === 0) {
          await tx.insert(academicSessions).values({
            sessionYear: newSession,
            startDate: new Date(),
            endDate: new Date(new Date().getFullYear() + 1, 7, 31),
            isActive: false
          });
        }

        // Ensure the term record exists in academic_terms for that session
        const [session] = await tx
          .select()
          .from(academicSessions)
          .where(eq(academicSessions.sessionYear, newSession));

        const existingTerm = await tx
          .select()
          .from(academicTerms)
          .where(and(eq(academicTerms.sessionId, session.id), eq(academicTerms.termName, newTerm)))
          .limit(1);

        if (existingTerm.length === 0) {
          await tx.insert(academicTerms).values({
            sessionId: session.id,
            termName: newTerm,
            startDate: new Date(),
            endDate: new Date(new Date().getTime() + 90 * 24 * 60 * 60 * 1000),
            isActive: false
          });
        }

        // Update ONLY this school's current term/session
        await tx
          .update(schools)
          .set({ currentTerm: newTerm, currentSession: newSession, updatedAt: new Date() })
          .where(eq(schools.id, schoolId));

        return { newTerm, newSession };
      } catch (error) {
        console.error("Error advancing academic term for school:", error);
        throw error;
      }
    });
  }

  // Directly set a school's current term and session
  async setSchoolAcademicInfo(schoolId: string, term: string, session: string, history: HistoryContext = {}): Promise<void> {
    await db.transaction(async (tx) => {
      await setHistoryContext(tx, { ...history, action: 'academic_period' });
      await lockHistorySchools(tx, [schoolId]);
      if (history.actorRole && history.actorRole !== 'admin' && history.schoolId !== schoolId) throw new StudentHistoryError('Cannot change another school academic period', 403);
      await tx.update(schools).set({ currentTerm: term, currentSession: session, updatedAt: new Date() }).where(eq(schools.id, schoolId));
    });
  }

  // Attendance tracking methods
  async getStudentAttendance(studentId: string, term?: string, session?: string): Promise<Attendance[]> {
    let query = db.select().from(attendance).where(eq(attendance.studentId, studentId));
    
    if (term && session) {
      query = query.where(and(eq(attendance.term, term), eq(attendance.session, session))) as any;
    } else if (term) {
      query = query.where(eq(attendance.term, term)) as any;
    } else if (session) {
      query = query.where(eq(attendance.session, session)) as any;
    }
    
    return await query;
  }

  async getClassAttendance(classId: string, term: string, session: string): Promise<(Attendance & { student: StudentWithDetails })[]> {
    const result = await db.select({
      id: attendance.id,
      studentId: attendance.studentId,
      classId: attendance.classId,
      term: attendance.term,
      session: attendance.session,
      totalDays: attendance.totalDays,
      presentDays: attendance.presentDays,
      absentDays: attendance.absentDays,
      createdAt: attendance.createdAt,
      updatedAt: attendance.updatedAt,
      student: {
        id: students.id,
        userId: students.userId,
        classId: students.classId,
        studentId: students.studentId,
        dateOfBirth: students.dateOfBirth,
        parentWhatsapp: students.parentWhatsapp,
        address: students.address,
        status: students.status,
        createdAt: students.createdAt,
        updatedAt: students.updatedAt,
        user: {
          id: users.id,
          email: users.email,
          password: users.password,
          firstName: users.firstName, middleName: users.middleName,
          lastName: users.lastName,
          role: users.role,
          schoolId: users.schoolId,
          isActive: users.isActive,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        },
        class: {
          id: classes.id,
          name: classes.name,
          description: classes.description,
          schoolId: classes.schoolId,
          createdAt: classes.createdAt,
          updatedAt: classes.updatedAt,
        }
      }
    })
    .from(attendance)
    .innerJoin(students, eq(attendance.studentId, students.id))
    .innerJoin(users, eq(students.userId, users.id))
    .innerJoin(classes, eq(students.classId, classes.id))
    .where(and(
      eq(attendance.classId, classId),
      eq(attendance.term, term),
      eq(attendance.session, session)
    ));
    
    return result as (Attendance & { student: StudentWithDetails })[];
  }

  async setAcademyAttendanceTotal(term: string, session: string, totalDays: number): Promise<{ totalDays: number; updatedCount: number }> {
    if (!validAttendancePeriod(term, session) || !validTotalSchoolDays(totalDays)) throw new Error("Invalid attendance period or total");
    const key = attendanceTotalKey(term, session);
    return db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
      const period = and(eq(attendance.term, term), eq(attendance.session, session));
      const [conflict] = await tx.select({ presentDays: attendance.presentDays }).from(attendance)
        .where(and(period, sql`${attendance.presentDays} > ${totalDays}`)).limit(1);
      if (conflict) throw new AttendanceTotalConflict(`Cannot set ${totalDays} days: an existing attendance record has ${conflict.presentDays} present days. Review recorded attendance first.`);
      await tx.insert(settings).values({ key, value: String(totalDays) })
        .onConflictDoUpdate({ target: settings.key, set: { value: String(totalDays), updatedAt: new Date() } });
      const updated = await tx.update(attendance)
        .set({ totalDays, absentDays: sql`${totalDays} - ${attendance.presentDays}`, updatedAt: new Date() })
        .where(and(period, sql`(${attendance.totalDays} <> ${totalDays} OR ${attendance.absentDays} <> ${totalDays} - ${attendance.presentDays})`))
        .returning({ id: attendance.id });
      return { totalDays, updatedCount: updated.length };
    });
  }

  async upsertAttendance(attendanceData: InsertAttendance, actor: AcademicActor, requireAcademyTotal = true): Promise<Attendance> {
    const key = attendanceTotalKey(attendanceData.term, attendanceData.session);
    return db.transaction(async tx => {
      await assertAcademicWrite(tx, actor, attendanceData);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
      const [setting] = await tx.select({ value: settings.value }).from(settings).where(eq(settings.key, key));
      const total = readAttendanceTotal(setting?.value);
      if (requireAcademyTotal && total === null) throw new AttendanceTotalConflict("The main administrator must set total school days for this term first.");
      if (total !== null && attendanceData.totalDays !== total) throw new AttendanceTotalConflict("Total school days have changed. Refresh attendance before saving.");
      const existing = await tx.select().from(attendance)
        .where(and(
          eq(attendance.studentId, attendanceData.studentId),
          eq(attendance.term, attendanceData.term),
          eq(attendance.session, attendanceData.session)
        )).limit(1);
      if (existing.length > 0) {
        if (actor.role !== "admin" && existing[0].classId !== attendanceData.classId) {
          throw new AcademicPeriodLocked("Attendance belongs to a different class. Contact the main admin.");
        }
        const [updated] = await tx.update(attendance).set({
          totalDays: attendanceData.totalDays, presentDays: attendanceData.presentDays,
          absentDays: attendanceData.absentDays, updatedAt: new Date(),
        }).where(eq(attendance.id, existing[0].id)).returning();
        return updated;
      }
      const [created] = await tx.insert(attendance).values(attendanceData).returning();
      return created;
    });
  }

  async getAttendanceByStudent(studentId: string, term: string, session: string, classId?: string): Promise<Attendance | undefined> {
    const conditions = [
      eq(attendance.studentId, studentId),
      eq(attendance.term, term),
      eq(attendance.session, session),
    ];
    if (classId) conditions.push(eq(attendance.classId, classId));
    const result = await db.select().from(attendance)
      .where(and(...conditions))
      .limit(1);
    return result[0];
  }

  // Report Card operations
  async getAllGeneratedReportCards(schoolId?: string): Promise<GeneratedReportCard[]> {
    if (schoolId) {
      const result = await db
        .select({ report: generatedReportCards })
        .from(generatedReportCards)
        .innerJoin(classes, eq(generatedReportCards.classId, classes.id))
        .where(and(eq(classes.schoolId, schoolId), eq(generatedReportCards.isCurrent, true)))
        .orderBy(desc(generatedReportCards.generatedAt));
      return result.map(r => r.report);
    }
    return await db.select().from(generatedReportCards)
      .where(eq(generatedReportCards.isCurrent, true))
      .orderBy(desc(generatedReportCards.generatedAt));
  }

  async getGeneratedReportCardsByStudent(studentId: string): Promise<GeneratedReportCard[]> {
    return await db.select()
      .from(generatedReportCards)
      .where(and(eq(generatedReportCards.studentId, studentId), eq(generatedReportCards.isCurrent, true)))
      .orderBy(desc(generatedReportCards.generatedAt));
  }

  async getGeneratedReportCardsByClass(classId: string): Promise<GeneratedReportCard[]> {
    return await db.select()
      .from(generatedReportCards)
      .where(and(eq(generatedReportCards.classId, classId), eq(generatedReportCards.isCurrent, true)))
      .orderBy(desc(generatedReportCards.generatedAt));
  }

  async hasGeneratedReportCard(studentId: string, classId: string, term: string, session: string): Promise<boolean> {
    const [existing] = await db.select({ id: generatedReportCards.id })
      .from(generatedReportCards)
      .where(and(
        eq(generatedReportCards.studentId, studentId),
        eq(generatedReportCards.classId, classId),
        eq(generatedReportCards.term, term),
        eq(generatedReportCards.session, session),
        eq(generatedReportCards.isCurrent, true),
      ))
      .limit(1);
    return !!existing;
  }

  async createGeneratedReportCard(reportCardData: InsertGeneratedReportCard, actor: AcademicActor): Promise<GeneratedReportCard> {
    return db.transaction(async tx => {
      await assertAcademicWrite(tx, actor, reportCardData);
      // Re-generation refreshes the one current report; older legacy duplicates
      // are kept inactive for audit. A partial unique index prevents concurrent
      // requests from inserting two current rows.
      const [existing] = await tx.select().from(generatedReportCards).where(and(
        eq(generatedReportCards.studentId, reportCardData.studentId),
        eq(generatedReportCards.classId, reportCardData.classId),
        eq(generatedReportCards.term, reportCardData.term),
        eq(generatedReportCards.session, reportCardData.session),
        eq(generatedReportCards.isCurrent, true),
      )).orderBy(desc(generatedReportCards.generatedAt)).limit(1);
      if (existing) {
        // Repeated Generate is idempotent. Even issue metadata is preserved.
        return existing;
      }
      // Concurrent creation will be rejected by uq_one_current_generated_report.
      // The calling API may safely retry if a second request won the race.
      const [created] = await tx.insert(generatedReportCards).values({
        ...reportCardData, isCurrent: true,
      }).returning();
      return created;
    });
  }

  async deleteGeneratedReportCard(reportCardId: string, actor: AcademicActor): Promise<void> {
    const [archived] = await db.select({ id: reportCardVersions.id })
      .from(reportCardVersions).where(eq(reportCardVersions.reportCardId, reportCardId)).limit(1);
    if (archived) throw new Error("An issued report cannot be deleted. Issue a correction instead.");
    await db.transaction(async tx => {
      const [record] = await tx.select().from(generatedReportCards).where(eq(generatedReportCards.id, reportCardId)).limit(1);
      if (!record) return;
      await assertAcademicWrite(tx, actor, record);
      const [removed] = await tx.delete(generatedReportCards).where(eq(generatedReportCards.id, reportCardId)).returning();
      if (removed?.isCurrent) await tx.delete(studentReportAccess).where(and(
        eq(studentReportAccess.classId, removed.classId), eq(studentReportAccess.term, removed.term),
        eq(studentReportAccess.session, removed.session), eq(studentReportAccess.studentId, removed.studentId),
        inArray(studentReportAccess.mode, ["issued", "online"])
      ));
    });
  }

  async clearGeneratedReportCards(opts: { schoolId: string; classId?: string; term?: string; session?: string }, actor: AcademicActor): Promise<number> {
    const { schoolId, classId, term, session } = opts;

    // Build the set of class IDs that belong to this school
    const schoolClasses = await db.select({ id: classes.id }).from(classes).where(eq(classes.schoolId, schoolId));
    const schoolClassIds = schoolClasses.map((c) => c.id);
    if (schoolClassIds.length === 0) return 0;

    // Scope to a specific class if provided, otherwise all school classes
    if (classId && !schoolClassIds.includes(classId)) throw new Error("Class outside selected school");
    const targetClassIds = classId ? [classId] : schoolClassIds;

    const conditions = [inArray(generatedReportCards.classId, targetClassIds)];
    if (term) conditions.push(eq(generatedReportCards.term, term));
    if (session) conditions.push(eq(generatedReportCards.session, session));

    // Bulk clear must never erase a report with an immutable issued version.
    const target = await db.select({ id: generatedReportCards.id }).from(generatedReportCards)
      .where(and(...conditions));
    if (target.length) {
      const [issued] = await db.select({ id: reportCardVersions.id })
        .from(reportCardVersions).where(inArray(reportCardVersions.reportCardId, target.map(r => r.id))).limit(1);
      if (issued) throw new Error("One or more reports have official issued versions. Cannot clear them.");
    }
    return db.transaction(async tx => {
      await assertAcademicWrite(tx, actor, opts);
      // Revoke only the current reports being cleared. Leave unrelated online releases alone.
      await tx.delete(studentReportAccess).where(and(
        inArray(studentReportAccess.mode, ["issued", "online"]),
        sql`(student_id, class_id, term, session) IN (
          SELECT student_id, class_id, term, session FROM generated_report_cards
          WHERE is_current AND ${and(...conditions)}
        )`
      ));
      const deleted = await tx.delete(generatedReportCards).where(and(...conditions)).returning({ id: generatedReportCards.id });
      return deleted.length;
    });
  }

  async validateReportCardData(studentId: string, classId: string, term: string, session: string): Promise<{ hasAllScores: boolean; hasAttendance: boolean; missingSubjects: string[] }> {
    // Get class information to determine if it's SS2 or SS3
    const [classInfo] = await db
      .select()
      .from(classes)
      .where(eq(classes.id, classId));

    // Get all subjects assigned to the class
    const classSubjectsQuery = await db
      .select({ subject: subjects })
      .from(classSubjects)
      .leftJoin(subjects, eq(classSubjects.subjectId, subjects.id))
      .where(eq(classSubjects.classId, classId));
    const optionalRules = await db.select({ subjectId: classSubjectSessionSettings.subjectId })
      .from(classSubjectSessionSettings).where(and(
        eq(classSubjectSessionSettings.classId, classId),
        eq(classSubjectSessionSettings.session, session),
        eq(classSubjectSessionSettings.isOptional, true),
      ));
    const optionalIds = new Set(optionalRules.map(r => r.subjectId));

    const preservedReport = await loadPreservedSubjectReport(classId, session, term);
    const assignedSubjects = preservedReport?.subjects ?? (await loadReportPeriodSubjects(classId, session, term)) ?? classSubjectsQuery.map(cs => cs.subject).filter(Boolean) as Subject[];

    // Get all assessments for this student in this term/session
    const studentAssessments = preservedReport?.scores.filter(score => score.studentId === studentId) ?? await db
      .select()
      .from(assessments)
      .where(
        and(
          eq(assessments.studentId, studentId),
          eq(assessments.classId, classId),
          eq(assessments.term, term),
          eq(assessments.session, session)
        )
      );

    // SS2/SS3: mandatory subjects always count. Only chosen optionals are required.
    // Blank subjects that were not chosen never block report generation.
    const senior = /-SS[23]$/i.test(classId) || /S\.?S\.?S?\.?\s*[23]\b/i.test(classInfo?.name || '');
    const [registration] = senior ? await db.select().from(studentSubjectRegistrations).where(and(
      eq(studentSubjectRegistrations.studentId, studentId),
      eq(studentSubjectRegistrations.classId, classId),
      eq(studentSubjectRegistrations.session, session),
    )).limit(1) : [undefined];
    const selectedOptional = new Set(registration?.subjectIds || []);
    const requiredSubjects = classSubjectsQuery
      .filter(row => row.subject != null && (!senior || !optionalIds.has(row.subject.id) || selectedOptional.has(row.subject.id)))
      .map(row => row.subject!);
    const unregisteredWithMarks = senior ? classSubjectsQuery
      .filter(row => row.subject != null && optionalIds.has(row.subject.id) && !selectedOptional.has(row.subject.id))
      .filter(row => studentAssessments.some(a => a.subjectId === row.subject!.id &&
        [a.firstCA, a.secondCA, a.exam].some(v => Number(v ?? 0) > 0)))
      .map(row => "Review unregistered optional subject: " + row.subject!.name) : [];
    const missingSubjects = requiredSubjects.filter(subject => {
      const row = studentAssessments.find(a => a.subjectId === subject.id);
      return !row || [row.firstCA, row.secondCA, row.exam].some(v => v == null) ||
        Number(row.firstCA) < 0 || Number(row.firstCA) > 20 ||
        Number(row.secondCA) < 0 || Number(row.secondCA) > 20 ||
        Number(row.exam) < 0 || Number(row.exam) > 60;
    }).map(subject => subject.name);
    const commentClassCode = resolveReportCommentClassCode(classId, classInfo?.name || "");
    const [selectedComments] = await db.select().from(studentReportComments).where(and(
      eq(studentReportComments.studentId, studentId),
      eq(studentReportComments.classId, classId),
      eq(studentReportComments.term, term),
      eq(studentReportComments.session, session),
    )).limit(1);
    const commentMissing = !commentClassCode
      ? ["Class comment library level not configured"]
      : [
          ...(!selectedComments?.teacherCommentId ||
            !validateReportCommentId(selectedComments.teacherCommentId, commentClassCode, "teacher")
            ? ["Class Teacher's Comment"] : []),
        ];
    const adjustedMissingSubjects = [...unregisteredWithMarks, ...missingSubjects, ...commentMissing];
    const hasAllScores = requiredSubjects.length > 0 && adjustedMissingSubjects.length === 0;

    // Check attendance data
    const attendanceRecord = await db
      .select()
      .from(attendance)
      .where(
        and(
          eq(attendance.studentId, studentId),
          eq(attendance.classId, classId),
          eq(attendance.term, term),
          eq(attendance.session, session)
        )
      )
      .limit(1);

    const hasAttendance = attendanceRecord.length > 0 && attendanceRecord[0].totalDays > 0;

    return {
      hasAllScores,
      hasAttendance,
      missingSubjects: adjustedMissingSubjects
    };
  }

  async validateReportCardDataBulk(classId: string, term: string, session: string): Promise<{
    results: Record<string, { hasAllScores: boolean; hasAttendance: boolean; missingSubjects: string[] }>;
    summary: { total: number; ready: number; partial: number; incomplete: number };
  }> {
    const [classInfo] = await db
      .select()
      .from(classes)
      .where(eq(classes.id, classId));

    const classSubjectsQuery = await db
      .select({ subject: subjects })
      .from(classSubjects)
      .leftJoin(subjects, eq(classSubjects.subjectId, subjects.id))
      .where(eq(classSubjects.classId, classId));
    const optionalRules = await db.select({ subjectId: classSubjectSessionSettings.subjectId })
      .from(classSubjectSessionSettings).where(and(
        eq(classSubjectSessionSettings.classId, classId),
        eq(classSubjectSessionSettings.session, session),
        eq(classSubjectSessionSettings.isOptional, true),
      ));
    const optionalIds = new Set(optionalRules.map(r => r.subjectId));

    const preservedReport = await loadPreservedSubjectReport(classId, session, term);
    const assignedSubjects = preservedReport?.subjects ?? (await loadReportPeriodSubjects(classId, session, term)) ?? classSubjectsQuery.map(cs => cs.subject).filter(Boolean) as Subject[];

    // Task #198: if the one-time bulk promotion already ran for this class's session,
    // students have MOVED to their next classes (or graduated and been deactivated).
    // Validate against the HISTORICAL roster — promotion-ledger members plus students
    // with assessments filed under this class+session — not the current classId roster.
    const [promoRow] = await db
      .select({ id: promotionRecords.id })
      .from(promotionRecords)
      .where(and(
        eq(promotionRecords.session, session),
        eq(promotionRecords.fromClassId, classId),
        eq(promotionRecords.isBulk, true)
      ))
      .limit(1);

    let classStudents: { id: string; firstName: string | null; middleName?: string | null; lastName: string | null }[];
    if (promoRow) {
      const ledgerIds = await db
        .selectDistinct({ studentId: promotionRecords.studentId })
        .from(promotionRecords)
        .where(and(
          eq(promotionRecords.session, session),
          eq(promotionRecords.fromClassId, classId)
        ));
      const assessedIds = await db
        .selectDistinct({ studentId: assessments.studentId })
        .from(assessments)
        .where(and(
          eq(assessments.classId, classId),
          eq(assessments.term, term),
          eq(assessments.session, session)
        ));
      const historicalIds = Array.from(new Set([...ledgerIds, ...assessedIds].map(r => r.studentId)));
      classStudents = historicalIds.length
        ? await db
            .select({ id: students.id, firstName: users.firstName, middleName: users.middleName, lastName: users.lastName })
            .from(students)
            .leftJoin(users, eq(students.userId, users.id))
            .where(inArray(students.id, historicalIds))
        : [];
    } else {
      classStudents = await db
        .select({ id: students.id, firstName: users.firstName, middleName: users.middleName, lastName: users.lastName })
        .from(students)
        .leftJoin(users, eq(students.userId, users.id))
        .where(and(eq(students.classId, classId), eq(users.isActive, true)));
    }

    if (classStudents.length === 0) {
      return { results: {}, summary: { total: 0, ready: 0, partial: 0, incomplete: 0 } };
    }

    const studentIds = classStudents.map(s => s.id);

    const allAssessments = preservedReport?.scores ?? await db
      .select()
      .from(assessments)
      .where(
        and(
          inArray(assessments.studentId, studentIds),
          eq(assessments.classId, classId),
          eq(assessments.term, term),
          eq(assessments.session, session)
        )
      );

    const allAttendance = await db
      .select()
      .from(attendance)
      .where(
        and(
          inArray(attendance.studentId, studentIds),
          eq(attendance.classId, classId),
          eq(attendance.term, term),
          eq(attendance.session, session)
        )
      );

    const senior = /-SS[23]$/i.test(classId) || /S\.?S\.?S?\.?\s*[23]\b/i.test(classInfo?.name || '');
    const registrations = senior ? await db.select().from(studentSubjectRegistrations).where(and(
      eq(studentSubjectRegistrations.classId, classId),
      eq(studentSubjectRegistrations.session, session),
      inArray(studentSubjectRegistrations.studentId, studentIds),
    )) : [];
    const registrationByStudent = new Map(registrations.map(r => [r.studentId, r]));
    const commentClassCode = resolveReportCommentClassCode(classId, classInfo?.name || "");
    const comments = await db.select().from(studentReportComments).where(and(
      eq(studentReportComments.classId, classId),
      eq(studentReportComments.term, term),
      eq(studentReportComments.session, session),
      inArray(studentReportComments.studentId, studentIds),
    ));
    const commentsByStudent = new Map(comments.map(c => [c.studentId, c]));
    const results: Record<string, { hasAllScores: boolean; hasAttendance: boolean; missingSubjects: string[] }> = {};
    let ready = 0, partial = 0, incomplete = 0;

    for (const student of classStudents) {
      const studentAssessments = allAssessments.filter(a => a.studentId === student.id);
      const selectedOptional = new Set(registrationByStudent.get(student.id)?.subjectIds || []);
      const requiredSubjects = classSubjectsQuery
        .filter(row => row.subject != null && (!senior || !optionalIds.has(row.subject.id) || selectedOptional.has(row.subject.id)))
        .map(row => row.subject!);
      const unregisteredWithMarks = senior ? classSubjectsQuery
        .filter(row => row.subject != null && optionalIds.has(row.subject.id) && !selectedOptional.has(row.subject.id))
        .filter(row => studentAssessments.some(a => a.subjectId === row.subject!.id &&
          [a.firstCA, a.secondCA, a.exam].some(v => Number(v ?? 0) > 0)))
        .map(row => "Review unregistered optional subject: " + row.subject!.name) : [];
      const missingSubjects = requiredSubjects.filter(subject => {
        const row = studentAssessments.find(a => a.subjectId === subject.id);
        return !row || [row.firstCA, row.secondCA, row.exam].some(v => v == null) ||
          Number(row.firstCA) < 0 || Number(row.firstCA) > 20 ||
          Number(row.secondCA) < 0 || Number(row.secondCA) > 20 ||
          Number(row.exam) < 0 || Number(row.exam) > 60;
      }).map(subject => subject.name);
      const selectedComments = commentsByStudent.get(student.id);
      const commentMissing = !commentClassCode
        ? ["Class comment library level not configured"]
        : [
            ...(!selectedComments?.teacherCommentId ||
              !validateReportCommentId(selectedComments.teacherCommentId, commentClassCode, "teacher")
              ? ["Class Teacher's Comment"] : []),
          ];
      const adjustedMissing = [...unregisteredWithMarks, ...missingSubjects, ...commentMissing];
      const hasAllScores = requiredSubjects.length > 0 && adjustedMissing.length === 0;

      const studentAttendance = allAttendance.find(a => a.studentId === student.id);
      const hasAttendance = !!studentAttendance && studentAttendance.totalDays > 0;

      results[student.id] = { hasAllScores, hasAttendance, missingSubjects: adjustedMissing };

      if (hasAllScores) ready++;
      else if (studentAssessments.length > 0) partial++;
      else incomplete++;
    }

    return {
      results,
      summary: { total: classStudents.length, ready, partial, incomplete }
    };
  }

  async validateReportCardDataSchool(term: string, session: string, schoolId?: string): Promise<{
    classes: Record<string, {
      className: string;
      totalStudents: number;
      validatedStudents: number;
      issues: string[];
    }>;
    studentResults: Record<string, { hasAllScores: boolean; hasAttendance: boolean; missingSubjects: string[] }>;
    summary: { totalStudents: number; readyStudents: number };
  }> {
    let schoolClasses;
    if (schoolId) {
      schoolClasses = await db.select().from(classes).where(eq(classes.schoolId, schoolId));
    } else {
      schoolClasses = await db.select().from(classes);
    }

    const classResults: Record<string, { className: string; totalStudents: number; validatedStudents: number; issues: string[] }> = {};
    const allStudentResults: Record<string, { hasAllScores: boolean; hasAttendance: boolean; missingSubjects: string[] }> = {};
    let totalStudents = 0;
    let readyStudents = 0;

    for (const cls of schoolClasses) {
      const bulkResult = await this.validateReportCardDataBulk(cls.id, term, session);

      const issues: string[] = [];
      // Name lookup for issue lines — keyed off the validated roster (which may be
      // historical after a bulk promotion), not the class's current students.
      const validatedIds = Object.keys(bulkResult.results);
      const classStudents = validatedIds.length
        ? await db
            .select({ id: students.id, firstName: users.firstName, middleName: users.middleName, lastName: users.lastName })
            .from(students)
            .leftJoin(users, eq(students.userId, users.id))
            .where(inArray(students.id, validatedIds))
        : [];

      const studentNameMap = new Map(classStudents.map(s => [s.id, formatStudentName(s)]));

      for (const [studentId, result] of Object.entries(bulkResult.results)) {
        allStudentResults[studentId] = result;
        if (!result.hasAllScores || !result.hasAttendance) {
          const name = studentNameMap.get(studentId) || studentId;
          const parts: string[] = [];
          if (!result.hasAllScores && result.missingSubjects.length > 0) {
            parts.push(`Missing subjects: ${result.missingSubjects.slice(0, 2).join(", ")}${result.missingSubjects.length > 2 ? ` +${result.missingSubjects.length - 2}` : ""}`);
          } else if (!result.hasAllScores) {
            parts.push("Missing scores");
          }
          if (!result.hasAttendance) parts.push("No attendance");
          issues.push(`${name}: ${parts.join(", ")}`);
        }
      }

      classResults[cls.id] = {
        className: cls.name,
        totalStudents: bulkResult.summary.total,
        validatedStudents: bulkResult.summary.ready,
        issues
      };

      totalStudents += bulkResult.summary.total;
      readyStudents += bulkResult.summary.ready;
    }

    return {
      classes: classResults,
      studentResults: allStudentResults,
      summary: { totalStudents, readyStudents }
    };
  }

  // Enhanced student creation helpers
  async getSchoolNumber(schoolId: string, connection: Pick<typeof db, 'select'> = db): Promise<string> {
    // Get school info and extract number from name or use a default pattern
    const school = await connection.select().from(schools).where(eq(schools.id, schoolId)).limit(1);
    if (school.length > 0) {
      // Try to extract number from school name (e.g., "School 1" -> "1")
      const match = school[0].name.match(/(\d+)/);
      if (match) {
        return match[1];
      }
    }
    // Default to "1" if no number found
    return "1";
  }

  async getStudentCountForSchool(schoolId: string): Promise<number> {
    // Count existing students in the school (through classes)
    const result = await db
      .select({ count: sql<number>`count(*)` })
      .from(students)
      .leftJoin(classes, eq(students.classId, classes.id))
      .where(eq(classes.schoolId, schoolId));
    
    return result[0]?.count || 0;
  }

  async getClassById(classId: string): Promise<Class | undefined> {
    const result = await db.select().from(classes).where(eq(classes.id, classId)).limit(1);
    return result[0];
  }

  async updateSchool(schoolId: string, data: Partial<School>): Promise<School> {
    const [updated] = await db
      .update(schools)
      .set(data)
      .where(eq(schools.id, schoolId))
      .returning();
    
    if (!updated) {
      throw new Error('School not found');
    }
    
    return updated;
  }

  async updateUserProfile(userId: string, data: Partial<User>): Promise<User> {
    const [updated] = await db
      .update(users)
      .set(data)
      .where(eq(users.id, userId))
      .returning();
    
    if (!updated) {
      throw new Error('User not found');
    }
    
    return updated;
  }

  // New methods for teacher grading interface
  async getAssessmentsByClassTermSession(classId: string, term: string, session: string): Promise<(Assessment & { subject: Subject })[]> {
    const result = await db
      .select({
        id: assessments.id,
        studentId: assessments.studentId,
        subjectId: assessments.subjectId,
        classId: assessments.classId,
        term: assessments.term,
        session: assessments.session,
        firstCA: assessments.firstCA,
        secondCA: assessments.secondCA,
        exam: assessments.exam,
        confirmedZeroMask: assessments.confirmedZeroMask,
        total: assessments.total,
        grade: assessments.grade,
        remark: assessments.remark,
        createdAt: assessments.createdAt,
        updatedAt: assessments.updatedAt,
        subject: {
          id: subjects.id,
          name: subjects.name,
          code: subjects.code,
          description: subjects.description,
          createdAt: subjects.createdAt,
          updatedAt: subjects.updatedAt
        }
      })
      .from(assessments)
      .leftJoin(subjects, eq(assessments.subjectId, subjects.id))
      .where(
        and(
          eq(assessments.classId, classId),
          eq(assessments.term, term),
          eq(assessments.session, session)
        )
      );

    return result.map(row => ({
      ...row,
      subject: row.subject as Subject
    })) as (Assessment & { subject: Subject })[];
  }

  async getStudentsByClassTermSession(classId: string, term: string, session: string): Promise<StudentWithDetails[]> {
    // Historical class roster: exact assessment rows, plus genuine bulk
    // promotion members for older reports. Manual transfers can have scores
    // in both classes in the same term.
    const distinctRows = await db
      .selectDistinct({ studentId: assessments.studentId })
      .from(assessments)
      .where(
        and(
          eq(assessments.classId, classId),
          eq(assessments.term, term),
          eq(assessments.session, session)
        )
      );

    const promoFromThisClass = await db
      .selectDistinct({ studentId: promotionRecords.studentId })
      .from(promotionRecords)
      .where(
        and(
          eq(promotionRecords.session, session),
          eq(promotionRecords.fromClassId, classId),
          eq(promotionRecords.isBulk, true)
        )
      );

    const includeIds = new Set<string>([
      ...distinctRows.map(r => r.studentId),
      ...promoFromThisClass.map(r => r.studentId),
    ]);
    if (includeIds.size === 0) return [];

    // An explicit assessment in this class is authoritative, even when a
    // manual move during the session also appears in the promotion ledger.
    const ids = Array.from(includeIds);

    const studentsData = await db
      .select()
      .from(students)
      .leftJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .where(inArray(students.id, ids));

    // The roster is for a specific historical class+term+session, so return each
    // student with THAT class — not their current class. Students may have since been
    // promoted (e.g. JSS1 → JSS2); using their current class here would make report
    // cards compute the wrong "Promoted to" class and fetch attendance/behavioral
    // data against the wrong class.
    const [historicalClass] = await db.select().from(classes).where(eq(classes.id, classId));

    return studentsData.map(({ students: student, users: user, classes: classData }) => ({
      ...student,
      classId: historicalClass ? classId : student.classId,
      user: user!,
      class: (historicalClass ?? classData)!,
      assessments: []
    }));
  }

  async getStudentsByClassTermSessionForFinance(classId: string, term: string, session: string): Promise<StudentWithDetails[]> {
    // Finance-aware roster: used by the finance tab's class filter.
    // Primary: assessment-derived (same as scores, covers classes with both scores and fees).
    // Fallback for finance-only classes (no assessed subjects): students whose current
    // classId matches AND who have payment records for the selected session.
    // Finance-only classes don't have academic promotions, so current classId is a
    // reliable proxy for historical class membership, and joining payment records
    // ensures we only surface students who actually paid in that session.
    const distinctRows = await db
      .selectDistinct({ studentId: assessments.studentId })
      .from(assessments)
      .where(
        and(
          eq(assessments.classId, classId),
          eq(assessments.term, term),
          eq(assessments.session, session)
        )
      );

    let ids: string[] = distinctRows.map(r => r.studentId);

    if (ids.length === 0) {
      // Finance-only class fallback: scoped to class membership via current classId
      // joined with payment records for the selected session.
      const payerRows = await db
        .selectDistinct({ studentId: feePaymentRecords.studentId })
        .from(feePaymentRecords)
        .innerJoin(students, eq(feePaymentRecords.studentId, students.id))
        .where(
          and(
            eq(students.classId, classId),
            eq(feePaymentRecords.term, term),
            eq(feePaymentRecords.session, session),
            isNotNull(feePaymentRecords.studentId)
          )
        );
      ids = payerRows.map(r => r.studentId!);
    }

    if (ids.length === 0) return [];

    const studentsData = await db
      .select()
      .from(students)
      .leftJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .where(inArray(students.id, ids));

    return studentsData.map(({ students: student, users: user, classes: classData }) => ({
      ...student,
      user: user!,
      class: classData!,
      assessments: []
    }));
  }

  async createOrUpdateNonAcademicRating(ratingData: InsertNonAcademicRating, actor: AcademicActor): Promise<NonAcademicRating> {
    return db.transaction(async tx => {
      await assertAcademicWrite(tx, actor, ratingData);
      // Check if rating already exists
      const existing = await tx
        .select()
        .from(nonAcademicRatings)
        .where(
          and(
            eq(nonAcademicRatings.studentId, ratingData.studentId),
            eq(nonAcademicRatings.classId, ratingData.classId),
            eq(nonAcademicRatings.term, ratingData.term),
            eq(nonAcademicRatings.session, ratingData.session)
          )
        )
        .limit(1);

      if (existing.length > 0) {
        // Update existing rating
        const [updated] = await tx
          .update(nonAcademicRatings)
          .set({
            ...ratingData,
            updatedAt: new Date()
          })
          .where(eq(nonAcademicRatings.id, existing[0].id))
          .returning();
        return updated;
      } else {
        // Create new rating
        const [created] = await tx
          .insert(nonAcademicRatings)
          .values(ratingData)
          .returning();
        return created;
      }
    });
  }

  async getNonAcademicRatingsByClass(classId: string, term: string, session: string): Promise<NonAcademicRating[]> {
    // Promotion-aware, mirroring getClassAssessments: ratings may have been saved
    // under a student's NEW class after promotion. Include ratings for students whose
    // promotion record for this session says they came FROM this class.
    const promoRoster = await db
      .selectDistinct({ studentId: promotionRecords.studentId })
      .from(promotionRecords)
      .where(
        and(
          eq(promotionRecords.session, session),
          eq(promotionRecords.fromClassId, classId)
        )
      );
    const rosterIds = promoRoster.map(r => r.studentId);
    const classMatch = rosterIds.length > 0
      ? or(eq(nonAcademicRatings.classId, classId), inArray(nonAcademicRatings.studentId, rosterIds))
      : eq(nonAcademicRatings.classId, classId);

    const rows = await db
      .select()
      .from(nonAcademicRatings)
      .where(
        and(
          classMatch,
          eq(nonAcademicRatings.term, term),
          eq(nonAcademicRatings.session, session)
        )
      );

    // De-duplicate: at most one rating per student. Precedence: row filed under the
    // requested class first, otherwise the most recently updated row. Consumers pick
    // the first match by studentId, so duplicates would be nondeterministic otherwise.
    const byStudent = new Map<string, NonAcademicRating>();
    for (const row of rows) {
      const prev = byStudent.get(row.studentId);
      if (!prev) { byStudent.set(row.studentId, row); continue; }
      const prevExact = prev.classId === classId;
      const rowExact = row.classId === classId;
      if (rowExact && !prevExact) { byStudent.set(row.studentId, row); continue; }
      if (rowExact === prevExact) {
        const prevTime = prev.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
        const rowTime = row.updatedAt ? new Date(row.updatedAt).getTime() : 0;
        if (rowTime > prevTime) byStudent.set(row.studentId, row);
      }
    }
    return Array.from(byStudent.values());
  }

  async getNonAcademicRatingByStudent(studentId: string, classId: string, term: string, session: string): Promise<NonAcademicRating | undefined> {
    const [rating] = await db
      .select()
      .from(nonAcademicRatings)
      .where(
        and(
          eq(nonAcademicRatings.studentId, studentId),
          eq(nonAcademicRatings.classId, classId),
          eq(nonAcademicRatings.term, term),
          eq(nonAcademicRatings.session, session)
        )
      );
    if (rating) return rating;
    // Fall back to a class-agnostic match: ratings can sit under a different class
    // after promotion. Deterministic when duplicates exist: most recently updated wins.
    const [anyClass] = await db
      .select()
      .from(nonAcademicRatings)
      .where(
        and(
          eq(nonAcademicRatings.studentId, studentId),
          eq(nonAcademicRatings.term, term),
          eq(nonAcademicRatings.session, session)
        )
      )
      .orderBy(desc(nonAcademicRatings.updatedAt))
      .limit(1);
    return anyClass;
  }

  async createCalendarEvent(eventData: InsertCalendarEvent): Promise<CalendarEvent> {
    const [event] = await db
      .insert(calendarEvents)
      .values(eventData)
      .returning();
    return event;
  }

  async getCalendarEvents(schoolId?: string): Promise<CalendarEvent[]> {
    let query = db.select().from(calendarEvents);
    
    if (schoolId) {
      query = query.where(
        and(
          eq(calendarEvents.schoolId, schoolId),
          eq(calendarEvents.isSystemWide, false)
        )
      ) as any;
    } else {
      query = query.where(eq(calendarEvents.isSystemWide, true)) as any;
    }
    
    return await query.orderBy(asc(calendarEvents.eventDate));
  }

  // News operations
  async createNews(newsData: InsertNews): Promise<News> {
    const [newsItem] = await db
      .insert(news)
      .values(newsData)
      .returning();
    return newsItem;
  }

  async getAllNews(limit?: number): Promise<(News & { author: Omit<User, 'password' | 'passwordUpdatedAt'> })[]> {
    const query = db
      .select({
        id: news.id,
        title: news.title,
        content: news.content,
        imageUrl: news.imageUrl,
        tag: news.tag,
        publishedAt: news.publishedAt,
        authorId: news.authorId,
        createdAt: news.createdAt,
        updatedAt: news.updatedAt,
        author: {
          id: users.id,
          email: users.email,
          firstName: users.firstName, middleName: users.middleName,
          lastName: users.lastName,
          role: users.role,
          schoolId: users.schoolId,
          isActive: users.isActive,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        }
      })
      .from(news)
      .leftJoin(users, eq(news.authorId, users.id))
      .orderBy(desc(news.publishedAt));

    const result = await (limit === undefined ? query : query.limit(limit));
    return result.map(row => ({
      ...row,
      author: row.author as Omit<User, 'password' | 'passwordUpdatedAt'>
    }));
  }

  async getAllPublishedNews(): Promise<(News & { author: Omit<User, 'password' | 'passwordUpdatedAt'> })[]> {
    const result = await db
      .select({
        id: news.id,
        title: news.title,
        content: news.content,
        imageUrl: news.imageUrl,
        tag: news.tag,
        publishedAt: news.publishedAt,
        authorId: news.authorId,
        createdAt: news.createdAt,
        updatedAt: news.updatedAt,
        author: {
          id: users.id,
          email: users.email,
          firstName: users.firstName, middleName: users.middleName,
          lastName: users.lastName,
          role: users.role,
          schoolId: users.schoolId,
          isActive: users.isActive,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        }
      })
      .from(news)
      .leftJoin(users, eq(news.authorId, users.id))
      .where(isNotNull(news.publishedAt))
      .orderBy(desc(news.publishedAt));

    return result.map(row => ({
      ...row,
      author: row.author as Omit<User, 'password' | 'passwordUpdatedAt'>
    }));
  }

  async deleteNews(newsId: string): Promise<void> {
    await db.delete(news).where(eq(news.id, newsId));
  }

  // Notification operations
  async createNotification(userId: string, message: string): Promise<Notification> {
    const [notification] = await db.insert(notifications).values({
      userId,
      message,
    }).returning();
    return notification;
  }

  async createNotificationForAllStudents(message: string, schoolId?: string): Promise<Notification[]> {
    // Get all students, optionally filtered by school
    let studentQuery = db
      .select({
        userId: students.userId,
      })
      .from(students)
      .leftJoin(users, eq(students.userId, users.id));

    if (schoolId) {
      studentQuery = studentQuery
        .leftJoin(classes, eq(students.classId, classes.id))
        .where(eq(classes.schoolId, schoolId)) as any;
    }

    const studentsData = await studentQuery;

    // Create notification for each student
    const notificationPromises = studentsData.map(student =>
      db.insert(notifications).values({
        userId: student.userId,
        message,
      }).returning()
    );

    const results = await Promise.all(notificationPromises);
    return results.map(([notification]) => notification);
  }

  async getNotificationsByUser(userId: string): Promise<Notification[]> {
    return await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt));
  }

  async getUnreadNotificationCount(userId: string): Promise<number> {
    const result = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, userId),
          eq(notifications.isRead, false)
        )
      );

    return result[0]?.count || 0;
  }

  async markNotificationAsRead(notificationId: string): Promise<Notification> {
    const [notification] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.id, notificationId))
      .returning();

    return notification;
  }

  // Published Scores operations
  async publishScores(classId: string, term: string, session: string, publishedBy: string, nextTermResumes: Date): Promise<void> {
    // Check if already published
    const existing = await db
      .select()
      .from(publishedScores)
      .where(
        and(
          eq(publishedScores.classId, classId),
          eq(publishedScores.term, term),
          eq(publishedScores.session, session)
        )
      );

    if (existing.length > 0) {
      // Already published, update the publishedAt time and nextTermResumes
      await db
        .update(publishedScores)
        .set({ publishedAt: new Date(), publishedBy, nextTermResumes })
        .where(
          and(
            eq(publishedScores.classId, classId),
            eq(publishedScores.term, term),
            eq(publishedScores.session, session)
          )
        );
    } else {
      // Not yet published, insert new record
      await db.insert(publishedScores).values({
        classId,
        term,
        session,
        publishedBy,
        nextTermResumes,
      });
    }
  }

  async unpublishScores(classId: string, term: string, session: string): Promise<void> {
    await db.transaction(async tx => {
      await tx.delete(publishedScores).where(and(
        eq(publishedScores.classId, classId), eq(publishedScores.term, term), eq(publishedScores.session, session)
      ));
      await tx.delete(studentReportAccess).where(and(
        eq(studentReportAccess.classId, classId), eq(studentReportAccess.term, term),
        eq(studentReportAccess.session, session), inArray(studentReportAccess.mode, ["issued", "online"])
      ));
    });
  }

  async checkIfScoresPublished(classId: string, term: string, session: string): Promise<boolean> {
    const result = await db
      .select()
      .from(publishedScores)
      .where(
        and(
          eq(publishedScores.classId, classId),
          eq(publishedScores.term, term),
          eq(publishedScores.session, session)
        )
      );

    return result.length > 0;
  }

  async getPublishedScoreInfo(classId: string, term: string, session: string): Promise<PublishedScore | undefined> {
    const result = await db
      .select()
      .from(publishedScores)
      .where(
        and(
          eq(publishedScores.classId, classId),
          eq(publishedScores.term, term),
          eq(publishedScores.session, session)
        )
      );

    return result[0];
  }

  async getPublishedScoresByClass(classId: string): Promise<any[]> {
    return await db
      .select()
      .from(publishedScores)
      .where(eq(publishedScores.classId, classId))
      .orderBy(desc(publishedScores.publishedAt));
  }

  async getFeePaymentByClientRequestId(clientRequestId: string): Promise<FeePaymentRecord | undefined> {
    const [record] = await db
      .select()
      .from(feePaymentRecords)
      .where(eq(feePaymentRecords.clientRequestId, clientRequestId))
      .limit(1);
    return record || undefined;
  }

  async getStudentByClientRequestId(clientRequestId: string): Promise<Student | undefined> {
    const [student] = await db
      .select()
      .from(students)
      .where(eq(students.clientRequestId, clientRequestId))
      .limit(1);
    return student || undefined;
  }

  // Fee Payment Records (Payment Tracking & Reconciliation)
  async recordFeePayment(data: InsertFeePaymentRecord): Promise<FeePaymentRecord> {
    console.log('[recordFeePayment] Recording new payment:', data);
    const [record] = await db
      .insert(feePaymentRecords)
      .values({
        ...data,
        status: 'recorded',
      })
      .returning();

    // Task #128: same student + amount + calendar day, NOT reversed.
    // Comparison pool intentionally includes confirmed payments so the flag
    // surfaces real duplicates that another bursar already confirmed.
    if (record.studentId) {
      const purposeMatch = record.purpose
        ? eq(feePaymentRecords.purpose, record.purpose)
        : sql`${feePaymentRecords.purpose} IS NULL`;
      const earlier = await db
        .select({ id: feePaymentRecords.id })
        .from(feePaymentRecords)
        .where(and(
          eq(feePaymentRecords.studentId, record.studentId),
          sql`${feePaymentRecords.amount}::numeric = ${record.amount}::numeric`,
          sql`DATE(${feePaymentRecords.paymentDate}) = DATE(${record.paymentDate})`,
          purposeMatch,
          ne(feePaymentRecords.status, 'reversed'),
          ne(feePaymentRecords.id, record.id),
        ))
        .orderBy(asc(feePaymentRecords.createdAt))
        .limit(1);
      if (earlier.length > 0) {
        const [updated] = await db
          .update(feePaymentRecords)
          .set({ possibleDuplicate: true, duplicateOfPaymentId: earlier[0].id })
          .where(eq(feePaymentRecords.id, record.id))
          .returning();
        console.log('[recordFeePayment] Flagged as possible duplicate of', earlier[0].id);
        return updated;
      }
    }

    console.log('[recordFeePayment] Created payment record:', record.id);
    return record;
  }

  async clearPaymentDuplicateFlag(id: string): Promise<FeePaymentRecord> {
    const [updated] = await db
      .update(feePaymentRecords)
      .set({ possibleDuplicate: false, duplicateOfPaymentId: null })
      .where(eq(feePaymentRecords.id, id))
      .returning();
    if (!updated) throw new Error('Payment record not found');
    return updated;
  }

  async clearTransactionDuplicateFlag(id: string): Promise<BankTransaction> {
    const [updated] = await db
      .update(bankTransactions)
      .set({ possibleDuplicate: false, duplicateOfTransactionId: null })
      .where(eq(bankTransactions.id, id))
      .returning();
    if (!updated) throw new Error('Bank transaction not found');
    return updated;
  }

  // Task #128: scan a freshly-uploaded batch of bank transactions and flag any
  // that share school + calendar day + amount + normalized depositor with an
  // EARLIER same-school transaction. Returns count flagged. Comparison pool
  // includes ALL prior transactions (matched/unmatched/confirmed).
  async flagBankTransactionDuplicates(transactionIds: string[]): Promise<number> {
    if (transactionIds.length === 0) return 0;
    const { extractDepositor } = await import('./pdf-parser');
    const newRows = await db
      .select()
      .from(bankTransactions)
      .where(inArray(bankTransactions.id, transactionIds));

    // Process in deterministic chronological order so peers inserted in the
    // same batch resolve duplicate-of pointers to the strictly earlier row.
    const orderedRows = [...newRows].sort((a, b) => {
      const at = (a.createdAt ?? new Date(0)).getTime();
      const bt = (b.createdAt ?? new Date(0)).getTime();
      if (at !== bt) return at - bt;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    let flagged = 0;
    for (const row of orderedRows) {
      if (!row.schoolId) continue;
      const depKey = extractDepositor(row.rawDescription);
      if (!depKey) continue;
      // Strictly-earlier predicate: createdAt < row.createdAt, or equal
      // createdAt with lexicographically smaller id (stable tiebreaker).
      const rowCreatedAt = row.createdAt ?? new Date(0);
      const candidates = await db
        .select()
        .from(bankTransactions)
        .where(and(
          eq(bankTransactions.schoolId, row.schoolId),
          ne(bankTransactions.id, row.id),
          sql`${bankTransactions.amount}::numeric = ${row.amount}::numeric`,
          sql`DATE(${bankTransactions.transactionDate}) = DATE(${row.transactionDate})`,
          sql`(${bankTransactions.createdAt} < ${rowCreatedAt} OR (${bankTransactions.createdAt} = ${rowCreatedAt} AND ${bankTransactions.id} < ${row.id}))`,
        ))
        .orderBy(asc(bankTransactions.createdAt), asc(bankTransactions.id));

      const match = candidates.find((c) => extractDepositor(c.rawDescription) === depKey);
      if (match) {
        await db
          .update(bankTransactions)
          .set({ possibleDuplicate: true, duplicateOfTransactionId: match.id })
          .where(eq(bankTransactions.id, row.id));
        flagged++;
      }
    }
    return flagged;
  }

  async createFeePaymentWithSplits(
    record: Omit<InsertFeePaymentRecord, 'studentId'>,
    splits: Array<{ studentId: string; amount: number }>
  ): Promise<FeePaymentRecord> {
    console.log('[createFeePaymentWithSplits] Recording multi-student payment with', splits.length, 'splits');
    const insertData: InsertFeePaymentRecord = {
      ...record,
      studentId: undefined,
      status: 'recorded',
    };

    const paymentRecord = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(feePaymentRecords)
        .values(insertData)
        .returning();

      await tx.insert(feePaymentStudentSplits).values(
        splits.map(s => ({
          paymentRecordId: created.id,
          studentId: s.studentId,
          amount: s.amount.toString(),
        }))
      );

      return created;
    });

    // Task #128: per-split duplicate detection. For each student in the
    // split, check whether an EARLIER non-reversed payment exists for the
    // same student + same per-split amount + same calendar day. The lookup
    // pool covers both single-student payment rows AND any row whose splits
    // include that student at that amount.
    let oldestMatchPaymentId: string | null = null;
    let oldestMatchCreatedAt: Date | null = null;
    const paymentDateSql = paymentRecord.paymentDate;
    for (const split of splits) {
      // Single-student earlier payments: same student + same amount + same day
      const purposeMatch = paymentRecord.purpose
        ? eq(feePaymentRecords.purpose, paymentRecord.purpose)
        : sql`${feePaymentRecords.purpose} IS NULL`;
      const singleMatches = await db
        .select({ id: feePaymentRecords.id, createdAt: feePaymentRecords.createdAt })
        .from(feePaymentRecords)
        .where(and(
          eq(feePaymentRecords.studentId, split.studentId),
          sql`${feePaymentRecords.amount}::numeric = ${split.amount}`,
          sql`DATE(${feePaymentRecords.paymentDate}) = DATE(${paymentDateSql})`,
          purposeMatch,
          ne(feePaymentRecords.status, 'reversed'),
          ne(feePaymentRecords.id, paymentRecord.id),
        ))
        .orderBy(asc(feePaymentRecords.createdAt))
        .limit(1);

      // Split-component earlier payments: another payment whose split row
      // matches this student + this per-split amount, on the same day.
      const splitMatches = await db
        .select({ id: feePaymentRecords.id, createdAt: feePaymentRecords.createdAt })
        .from(feePaymentStudentSplits)
        .innerJoin(
          feePaymentRecords,
          eq(feePaymentStudentSplits.paymentRecordId, feePaymentRecords.id)
        )
        .where(and(
          eq(feePaymentStudentSplits.studentId, split.studentId),
          sql`${feePaymentStudentSplits.amount}::numeric = ${split.amount}`,
          sql`DATE(${feePaymentRecords.paymentDate}) = DATE(${paymentDateSql})`,
          purposeMatch,
          ne(feePaymentRecords.status, 'reversed'),
          ne(feePaymentRecords.id, paymentRecord.id),
        ))
        .orderBy(asc(feePaymentRecords.createdAt))
        .limit(1);

      const candidates = [...singleMatches, ...splitMatches];
      for (const c of candidates) {
        const ct = c.createdAt ?? new Date(0);
        if (oldestMatchCreatedAt === null || ct.getTime() < oldestMatchCreatedAt.getTime()) {
          oldestMatchCreatedAt = ct;
          oldestMatchPaymentId = c.id;
        }
      }
    }

    if (oldestMatchPaymentId) {
      const [updated] = await db
        .update(feePaymentRecords)
        .set({ possibleDuplicate: true, duplicateOfPaymentId: oldestMatchPaymentId })
        .where(eq(feePaymentRecords.id, paymentRecord.id))
        .returning();
      console.log('[createFeePaymentWithSplits] Flagged split payment', paymentRecord.id, 'as possible duplicate of', oldestMatchPaymentId);
      return updated;
    }

    console.log('[createFeePaymentWithSplits] Created payment record:', paymentRecord.id, 'with splits for', splits.length, 'students');
    return paymentRecord;
  }

  // Task #128 phase 2: cleared-pair memory. Stores pairs canonical-sorted so
  // re-scans skip them regardless of which side was inspected first.
  async recordClearedDuplicatePair(
    kind: 'transaction' | 'payment',
    idA: string,
    idB: string,
    userId: string | null,
  ): Promise<void> {
    if (!idA || !idB || idA === idB) return;
    const [a, b] = idA < idB ? [idA, idB] : [idB, idA];
    try {
      await db.insert(clearedDuplicatePairs).values({
        kind,
        entityAId: a,
        entityBId: b,
        clearedBy: userId,
      });
    } catch (e: any) {
      // Unique-index violation just means we already remembered this pair.
      if (!String(e?.message || '').includes('uniq_cleared_duplicate_pairs')) {
        console.warn('[recordClearedDuplicatePair] insert failed:', e?.message);
      }
    }
  }

  async isClearedDuplicatePair(
    kind: 'transaction' | 'payment',
    idA: string,
    idB: string,
  ): Promise<boolean> {
    if (!idA || !idB || idA === idB) return false;
    const [a, b] = idA < idB ? [idA, idB] : [idB, idA];
    const rows = await db
      .select({ id: clearedDuplicatePairs.id })
      .from(clearedDuplicatePairs)
      .where(and(
        eq(clearedDuplicatePairs.kind, kind),
        eq(clearedDuplicatePairs.entityAId, a),
        eq(clearedDuplicatePairs.entityBId, b),
      ))
      .limit(1);
    return rows.length > 0;
  }

  // Task #128 phase 2: re-scan an existing statement for similar duplicates.
  // - Compares each transaction in the statement against the entire school's
  //   transaction history (same school, same calendar day, same amount, same
  //   normalized depositor).
  // - Skips pairs already in `cleared_duplicate_pairs`.
  // - Never overwrites an existing duplicateOfTransactionId — only newly
  //   detected matches are flagged.
  async rescanStatementForDuplicates(statementId: string): Promise<{
    scanned: number;
    newlyFlagged: number;
    unchanged: number;
    flaggedTransactionIds: string[];
  }> {
    const { extractDepositor } = await import('./pdf-parser');
    // Only credit transactions can be duplicate deposits; debit rows are never flagged.
    const stmtRows = await db
      .select()
      .from(bankTransactions)
      .where(and(
        eq(bankTransactions.statementId, statementId),
        eq(bankTransactions.transactionType, 'credit'),
      ))
      .orderBy(asc(bankTransactions.createdAt), asc(bankTransactions.id));

    const flaggedIds: string[] = [];
    let unchanged = 0;
    for (const row of stmtRows) {
      if (row.possibleDuplicate) { unchanged++; continue; }
      if (!row.schoolId) { unchanged++; continue; }
      const depKey = extractDepositor(row.rawDescription);
      if (!depKey) { unchanged++; continue; }
      // Strictly-earlier predicate so a newer row never gets pointed at a
      // newer row (avoids "A is duplicate of B" while "B is duplicate of A"):
      // require candidate.createdAt < row.createdAt, or equal createdAt with
      // smaller id as a tiebreaker. Also filter out the row itself.
      const candidates = await db
        .select()
        .from(bankTransactions)
        .where(and(
          eq(bankTransactions.schoolId, row.schoolId),
          eq(bankTransactions.transactionType, 'credit'),
          ne(bankTransactions.id, row.id),
          sql`${bankTransactions.amount}::numeric = ${row.amount}::numeric`,
          sql`DATE(${bankTransactions.transactionDate}) = DATE(${row.transactionDate})`,
          sql`(${bankTransactions.createdAt} < ${row.createdAt} OR (${bankTransactions.createdAt} = ${row.createdAt} AND ${bankTransactions.id} < ${row.id}))`,
        ))
        .orderBy(asc(bankTransactions.createdAt), asc(bankTransactions.id));

      let chosen: typeof candidates[number] | null = null;
      for (const c of candidates) {
        if (extractDepositor(c.rawDescription) !== depKey) continue;
        if (await this.isClearedDuplicatePair('transaction', row.id, c.id)) continue;
        chosen = c;
        break;
      }
      if (chosen) {
        await db
          .update(bankTransactions)
          .set({ possibleDuplicate: true, duplicateOfTransactionId: chosen.id })
          .where(eq(bankTransactions.id, row.id));
        flaggedIds.push(row.id);
      } else {
        unchanged++;
      }
    }

    return {
      scanned: stmtRows.length,
      newlyFlagged: flaggedIds.length,
      unchanged,
      flaggedTransactionIds: flaggedIds,
    };
  }

  async getStudentPaymentHistory(
    studentId: string,
    schoolId: string,
    status?: string,
    term?: string,
    session?: string,
  ): Promise<Array<{
    id: string;
    paymentRecordId: string;
    amount: string;
    purpose: string | null;
    paymentMethod: string | null;
    reference: string | null;
    status: string;
    paymentDate: string | null;
    createdAt: string | null;
    confirmedAt: string | null;
    isSplit: boolean;
    possibleDuplicate?: boolean;
  }>> {
    const result = await db.execute(sql`
      SELECT
        fpr.id AS "id",
        fpr.id AS "paymentRecordId",
        fpr.amount::text AS "amount",
        fpr.purpose AS "purpose",
        fpr.payment_method AS "paymentMethod",
        fpr.reference AS "reference",
        fpr.status AS "status",
        fpr.payment_date AS "paymentDate",
        fpr.created_at AS "createdAt",
        fpr.confirmed_at AS "confirmedAt",
        fpr.possible_duplicate AS "possibleDuplicate",
        false AS "isSplit"
      FROM fee_payment_records fpr
      WHERE fpr.student_id = ${studentId}
        AND fpr.school_id = ${schoolId}
        ${status ? sql`AND fpr.status = ${status}` : sql``}
        ${term ? sql`AND fpr.term = ${term}` : sql``}
        ${session ? sql`AND fpr.session = ${session}` : sql``}
      UNION ALL
      SELECT
        fpss.id AS "id",
        fpr2.id AS "paymentRecordId",
        fpss.amount::text AS "amount",
        COALESCE(fpss.purpose, fpr2.purpose) AS "purpose",
        fpr2.payment_method AS "paymentMethod",
        fpr2.reference AS "reference",
        fpr2.status AS "status",
        fpr2.payment_date AS "paymentDate",
        fpr2.created_at AS "createdAt",
        fpr2.confirmed_at AS "confirmedAt",
        fpr2.possible_duplicate AS "possibleDuplicate",
        true AS "isSplit"
      FROM fee_payment_student_splits fpss
      JOIN fee_payment_records fpr2 ON fpr2.id = fpss.payment_record_id
      WHERE fpss.student_id = ${studentId}
        AND fpr2.school_id = ${schoolId}
        ${status ? sql`AND fpr2.status = ${status}` : sql``}
        ${term ? sql`AND fpr2.term = ${term}` : sql``}
        ${session ? sql`AND fpr2.session = ${session}` : sql``}
      ORDER BY "paymentDate" DESC NULLS LAST
    `);
    const rows = ((result as any).rows ?? result) as any[];
    return rows.map((r) => ({
      id: r.id,
      paymentRecordId: r.paymentRecordId,
      amount: String(r.amount),
      purpose: r.purpose ?? null,
      paymentMethod: r.paymentMethod ?? null,
      reference: r.reference ?? null,
      status: r.status,
      paymentDate: r.paymentDate ? new Date(r.paymentDate).toISOString() : null,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : null,
      confirmedAt: r.confirmedAt ? new Date(r.confirmedAt).toISOString() : null,
      isSplit: r.isSplit === true || r.isSplit === 't' || r.isSplit === 'true',
      possibleDuplicate: r.possibleDuplicate === true || r.possibleDuplicate === 't' || r.possibleDuplicate === 'true',
    }));
  }

  async getSplitsForPaymentRecord(paymentRecordId: string): Promise<any[]> {
    const rows = await db
      .select({
        split: feePaymentStudentSplits,
        student: students,
        user: users,
        class: classes,
      })
      .from(feePaymentStudentSplits)
      .leftJoin(students, eq(feePaymentStudentSplits.studentId, students.id))
      .leftJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .where(eq(feePaymentStudentSplits.paymentRecordId, paymentRecordId));

    return rows.map((r) => ({
      ...r.split,
      student: r.student
        ? {
            ...r.student,
            user: r.user ?? undefined,
            class: r.class ?? undefined,
          }
        : null,
    }));
  }

  async getFeePaymentRecords(filters: { 
    schoolId?: string; 
    studentId?: string; 
    status?: string; 
    startDate?: Date; 
    endDate?: Date;
    term?: string;
    session?: string;
  }): Promise<FeePaymentRecordWithDetails[]> {
    console.log('[getFeePaymentRecords] Fetching with filters:', filters);
    
    const conditions: any[] = [];
    
    if (filters.schoolId) {
      conditions.push(eq(feePaymentRecords.schoolId, filters.schoolId));
    }
    if (filters.studentId) {
      conditions.push(eq(feePaymentRecords.studentId, filters.studentId));
    }
    if (filters.status) {
      conditions.push(eq(feePaymentRecords.status, filters.status));
    }
    if (filters.startDate) {
      conditions.push(sql`${feePaymentRecords.paymentDate} >= ${filters.startDate}`);
    }
    if (filters.endDate) {
      conditions.push(sql`${feePaymentRecords.paymentDate} <= ${filters.endDate}`);
    }
    if (filters.term) {
      conditions.push(eq(feePaymentRecords.term, filters.term));
    }
    if (filters.session) {
      conditions.push(eq(feePaymentRecords.session, filters.session));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const recorderUsers = alias(users, 'recorder_users');
    const reverserUsers = alias(users, 'reverser_users');

    const records = await db
      .select({
        record: feePaymentRecords,
        student: students,
        user: users,
        class: classes,
        recordedByUser: {
          id: recorderUsers.id,
          firstName: recorderUsers.firstName,
          lastName: recorderUsers.lastName,
          email: recorderUsers.email,
        },
        reversedByUser: {
          id: reverserUsers.id,
          firstName: reverserUsers.firstName,
          lastName: reverserUsers.lastName,
          email: reverserUsers.email,
        },
      })
      .from(feePaymentRecords)
      .leftJoin(students, eq(feePaymentRecords.studentId, students.id))
      .leftJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .leftJoin(recorderUsers, eq(feePaymentRecords.recordedBy, recorderUsers.id))
      .leftJoin(reverserUsers, eq(feePaymentRecords.reversedBy, reverserUsers.id))
      .where(whereClause)
      .orderBy(desc(feePaymentRecords.paymentDate), desc(feePaymentRecords.createdAt));

    const result: FeePaymentRecordWithDetails[] = records.map(row => ({
      ...row.record,
      student: row.student ? {
        ...row.student,
        user: row.user!,
        class: row.class!,
      } : null,
      recordedByUser: row.recordedByUser as User | undefined,
      // Only attach reverser when the join produced a row (id is non-null).
      reversedByUser: row.reversedByUser?.id ? (row.reversedByUser as User) : undefined,
    }));

    // Enrich records with Moniepoint POS fee absorbed (per matched allocation).
    if (result.length > 0) {
      const allIds = result.map(r => r.id);
      const posFeeRows = await db.execute(sql`
        SELECT pa.payment_record_id AS "paymentRecordId",
               COALESCE(SUM(ABS(bt.amount - pa.allocated_amount)), 0) AS "posFee"
        FROM payment_allocations pa
        JOIN bank_transactions bt ON bt.id = pa.bank_transaction_id
        JOIN bank_statements bs ON bs.id = bt.statement_id
        WHERE bs.bank_format = 'moniepoint'
          AND pa.payment_record_id IN (${sql.join(allIds.map(id => sql`${id}`), sql`, `)})
        GROUP BY pa.payment_record_id
      `);
      const posRows = ((posFeeRows as any).rows ?? posFeeRows) as { paymentRecordId: string; posFee: string | number }[];
      const posFeeMap = new Map(posRows.map(r => [r.paymentRecordId, Number(r.posFee)]));
      result.forEach(r => {
        const fee = posFeeMap.get(r.id);
        if (fee && fee > 0) r.posFee = fee;
      });
    }

    // Enrich confirmed/reversed records with their first matched bank transaction
    const matchableIds = result.filter(r => r.status !== 'recorded').map(r => r.id);
    if (matchableIds.length > 0) {
      const matchRows = await db
        .select({
          paymentRecordId: paymentAllocations.paymentRecordId,
          id: bankTransactions.id,
          transactionDate: bankTransactions.transactionDate,
          amount: bankTransactions.amount,
          reference: bankTransactions.reference,
          rawDescription: bankTransactions.rawDescription,
          createdAt: paymentAllocations.createdAt,
        })
        .from(paymentAllocations)
        .innerJoin(bankTransactions, eq(paymentAllocations.bankTransactionId, bankTransactions.id))
        .where(inArray(paymentAllocations.paymentRecordId, matchableIds))
        .orderBy(desc(paymentAllocations.createdAt));
      const matchMap = new Map<string, typeof matchRows[number]>();
      for (const row of matchRows) {
        if (!matchMap.has(row.paymentRecordId)) matchMap.set(row.paymentRecordId, row);
      }
      result.forEach(r => {
        const m = matchMap.get(r.id);
        if (m) {
          r.matchedTransaction = {
            id: m.id,
            transactionDate: m.transactionDate,
            amount: m.amount,
            reference: m.reference,
            rawDescription: m.rawDescription,
          };
        }
      });
    }

    // Enrich multi-student records with splitCount AND the per-student split
    // rows (with student name + studentId) so the records list can:
    //   - render real names instead of just "Split: N students"
    //   - let the client-side name/ID search filter find a multi-student
    //     record whenever any of its child students matches.
    const multiIds = result.filter(r => !r.student).map(r => r.id);
    if (multiIds.length > 0) {
      const splitRows = await db
        .select({
          id: feePaymentStudentSplits.id,
          paymentRecordId: feePaymentStudentSplits.paymentRecordId,
          studentId: feePaymentStudentSplits.studentId,
          amount: feePaymentStudentSplits.amount,
          purpose: feePaymentStudentSplits.purpose,
          createdAt: feePaymentStudentSplits.createdAt,
          studentDbId: students.id,
          studentDisplayId: students.studentId,
          firstName: users.firstName, middleName: users.middleName,
          lastName: users.lastName,
        })
        .from(feePaymentStudentSplits)
        .leftJoin(students, eq(feePaymentStudentSplits.studentId, students.id))
        .leftJoin(users, eq(students.userId, users.id))
        .where(inArray(feePaymentStudentSplits.paymentRecordId, multiIds));
      const splitsByPayment = new Map<string, NonNullable<FeePaymentRecordWithDetails['splits']>>();
      for (const r of splitRows) {
        const list = splitsByPayment.get(r.paymentRecordId) ?? [];
        list.push({
          id: r.id,
          paymentRecordId: r.paymentRecordId,
          studentId: r.studentId,
          amount: r.amount,
          purpose: r.purpose,
          createdAt: r.createdAt,
          student: r.studentDbId && r.studentDisplayId
            ? {
                id: r.studentDbId,
                studentId: r.studentDisplayId,
                user: { firstName: r.firstName ?? '', middleName: r.middleName ?? null, lastName: r.lastName ?? '' },
              }
            : undefined,
        });
        splitsByPayment.set(r.paymentRecordId, list);
      }
      result.forEach(r => {
        if (!r.student) {
          const list = splitsByPayment.get(r.id) ?? [];
          r.splits = list;
          r.splitCount = list.length;
        }
      });
    }

    console.log('[getFeePaymentRecords] Found', result.length, 'records');
    return result;
  }

  async getFeePaymentRecordById(id: string): Promise<FeePaymentRecordWithDetails | undefined> {
    console.log('[getFeePaymentRecordById] Fetching record:', id);
    
    const recorderUsers = alias(users, 'recorder_users_single');
    const confirmerUsers = alias(users, 'confirmer_users_single');
    const reverserUsers = alias(users, 'reverser_users_single');

    const [row] = await db
      .select({
        record: feePaymentRecords,
        student: students,
        user: users,
        class: classes,
        recordedByUser: {
          id: recorderUsers.id,
          firstName: recorderUsers.firstName,
          lastName: recorderUsers.lastName,
          email: recorderUsers.email,
        },
        confirmedByUser: {
          id: confirmerUsers.id,
          firstName: confirmerUsers.firstName,
          lastName: confirmerUsers.lastName,
          email: confirmerUsers.email,
        },
        reversedByUser: {
          id: reverserUsers.id,
          firstName: reverserUsers.firstName,
          lastName: reverserUsers.lastName,
          email: reverserUsers.email,
        },
      })
      .from(feePaymentRecords)
      .leftJoin(students, eq(feePaymentRecords.studentId, students.id))
      .leftJoin(users, eq(students.userId, users.id))
      .leftJoin(classes, eq(students.classId, classes.id))
      .leftJoin(recorderUsers, eq(feePaymentRecords.recordedBy, recorderUsers.id))
      .leftJoin(confirmerUsers, eq(feePaymentRecords.confirmedBy, confirmerUsers.id))
      .leftJoin(reverserUsers, eq(feePaymentRecords.reversedBy, reverserUsers.id))
      .where(eq(feePaymentRecords.id, id));

    if (!row || !row.record) {
      console.log('[getFeePaymentRecordById] Record not found');
      return undefined;
    }

    const allocations = await db
      .select()
      .from(paymentAllocations)
      .where(eq(paymentAllocations.paymentRecordId, id));

    const result: FeePaymentRecordWithDetails = {
      ...row.record,
      student: row.student ? {
        ...row.student,
        user: row.user!,
        class: row.class!,
      } : null,
      recordedByUser: row.recordedByUser?.id ? (row.recordedByUser as User) : undefined,
      confirmedByUser: row.confirmedByUser?.id ? (row.confirmedByUser as User) : undefined,
      reversedByUser: row.reversedByUser?.id ? (row.reversedByUser as User) : undefined,
      allocations,
    };

    // Compute Moniepoint POS fee absorbed for this record (if any).
    const posFeeRows = await db.execute(sql`
      SELECT COALESCE(SUM(ABS(bt.amount - pa.allocated_amount)), 0) AS "posFee"
      FROM payment_allocations pa
      JOIN bank_transactions bt ON bt.id = pa.bank_transaction_id
      JOIN bank_statements bs ON bs.id = bt.statement_id
      WHERE bs.bank_format = 'moniepoint' AND pa.payment_record_id = ${id}
    `);
    const posFee = Number(((posFeeRows as any).rows ?? posFeeRows)[0]?.posFee || 0);
    if (posFee > 0) result.posFee = posFee;

    console.log('[getFeePaymentRecordById] Found record:', id);
    return result;
  }

  async confirmFeePayment(paymentId: string, bankTransactionId: string, confirmedBy: string): Promise<FeePaymentRecord> {
    console.log('[confirmFeePayment] Confirming payment:', paymentId);

    // Save the confirmed record to a method-scoped variable so the auto-flip
    // block below can reference it after the transaction commits.
    const confirmedRecord = await db.transaction(async (tx) => {
      const [record] = await tx
        .update(feePaymentRecords)
        .set({
          status: 'confirmed',
          confirmedBy,
          confirmedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(feePaymentRecords.id, paymentId))
        .returning();

      if (!record) {
        throw new Error('Payment record not found');
      }

      const existing = await tx
        .select({ id: paymentAllocations.id })
        .from(paymentAllocations)
        .where(and(
          eq(paymentAllocations.paymentRecordId, paymentId),
          eq(paymentAllocations.bankTransactionId, bankTransactionId),
        ))
        .limit(1);

      if (existing.length === 0) {
        await tx.insert(paymentAllocations).values({
          paymentRecordId: paymentId,
          bankTransactionId,
          allocatedAmount: record.amount,
          allocatedBy: confirmedBy,
        });
      }

      // Atomically flip the bank transaction to confirmed so we cannot end up
      // with a confirmed payment linked to an unmatched/incorrect-status transaction.
      await tx
        .update(bankTransactions)
        .set({ status: 'confirmed', matchConfidence: 100, updatedAt: new Date() })
        .where(eq(bankTransactions.id, bankTransactionId));

      console.log('[confirmFeePayment] Payment confirmed:', paymentId);
      return record;
    });

    // Auto-flip: after the first payment is confirmed for a 'new' student,
    // mark them as 'returning' so subsequent terms use the returning rate.
    // Runs outside the transaction — a flip failure NEVER rolls back the
    // already-committed payment confirmation.
    try {
      // Collect all student IDs involved (direct payment + split allocations)
      const studentIds = new Set<string>();
      if (confirmedRecord.studentId) studentIds.add(confirmedRecord.studentId);
      const splits = await db
        .select({ studentId: feePaymentStudentSplits.studentId })
        .from(feePaymentStudentSplits)
        .where(eq(feePaymentStudentSplits.paymentRecordId, confirmedRecord.id));
      splits.forEach(s => studentIds.add(s.studentId));

      if (studentIds.size > 0) {
        // Also record which term/session the flip occurred in so ledger queries
        // can still apply the 'new' rate for the term that triggered the flip.
        await db.update(students)
          .set({
            studentType: 'returning',
            studentTypeFlippedTerm: confirmedRecord.term ?? null,
            studentTypeFlippedSession: confirmedRecord.session ?? null,
            updatedAt: new Date(),
          })
          .where(and(
            inArray(students.id, [...studentIds]),
            eq(students.studentType, 'new'),
          ));
      }
    } catch (flipErr) {
      console.error('[confirmFeePayment] Failed to auto-flip student_type:', flipErr);
    }

    return confirmedRecord;
  }

  async unconfirmFeePayment(paymentId: string): Promise<{ payment: FeePaymentRecord; bankTransactionIds: string[] }> {
    console.log('[unconfirmFeePayment] Unconfirming payment:', paymentId);

    return await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ status: feePaymentRecords.status })
        .from(feePaymentRecords)
        .where(eq(feePaymentRecords.id, paymentId))
        .limit(1);

      if (!current) {
        throw new Error('Payment record not found');
      }
      if (current.status !== 'confirmed') {
        throw new Error(`Cannot unconfirm a payment with status '${current.status}'`);
      }

      const allocs = await tx
        .select({ bankTransactionId: paymentAllocations.bankTransactionId })
        .from(paymentAllocations)
        .where(eq(paymentAllocations.paymentRecordId, paymentId));
      const bankTransactionIds = allocs.map(a => a.bankTransactionId);

      if (bankTransactionIds.length > 0) {
        // Serialize against concurrent confirm/allocate on the same bank tx
        // by taking a row-level lock before we read-then-write its status.
        await tx
          .select({ id: bankTransactions.id })
          .from(bankTransactions)
          .where(inArray(bankTransactions.id, bankTransactionIds))
          .for('update');

        await tx
          .delete(paymentAllocations)
          .where(eq(paymentAllocations.paymentRecordId, paymentId));

        for (const txId of bankTransactionIds) {
          const remaining = await tx
            .select({ id: paymentAllocations.id })
            .from(paymentAllocations)
            .where(eq(paymentAllocations.bankTransactionId, txId))
            .limit(1);
          if (remaining.length === 0) {
            await tx
              .update(bankTransactions)
              .set({ status: 'unmatched', matchConfidence: 0, updatedAt: new Date() })
              .where(eq(bankTransactions.id, txId));
          }
        }
      }

      const [record] = await tx
        .update(feePaymentRecords)
        .set({
          status: 'recorded',
          confirmedBy: null,
          confirmedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(feePaymentRecords.id, paymentId))
        .returning();

      if (!record) {
        throw new Error('Payment record not found');
      }

      console.log('[unconfirmFeePayment] Payment unconfirmed:', paymentId);
      return { payment: record, bankTransactionIds };
    });
  }

  async reverseFeePayment(paymentId: string, reversedBy: string, reason: string): Promise<{ payment: FeePaymentRecord; bankTransactionIds: string[] }> {
    console.log('[reverseFeePayment] Reversing payment:', paymentId, 'Reason:', reason);

    return await db.transaction(async (tx) => {
      // Free any linked bank transactions so the bank credit can be re-allocated.
      // Mirrors unconfirmFeePayment so reverse and unconfirm leave bank-side state
      // consistent: drop allocations, then reset orphaned bank tx rows to unmatched.
      const allocs = await tx
        .select({ bankTransactionId: paymentAllocations.bankTransactionId })
        .from(paymentAllocations)
        .where(eq(paymentAllocations.paymentRecordId, paymentId));
      const bankTransactionIds = allocs.map(a => a.bankTransactionId);

      if (bankTransactionIds.length > 0) {
        // Serialize against concurrent confirm/allocate on the same bank tx
        // by taking a row-level lock before we read-then-write its status.
        await tx
          .select({ id: bankTransactions.id })
          .from(bankTransactions)
          .where(inArray(bankTransactions.id, bankTransactionIds))
          .for('update');

        await tx
          .delete(paymentAllocations)
          .where(eq(paymentAllocations.paymentRecordId, paymentId));

        for (const txId of bankTransactionIds) {
          const remaining = await tx
            .select({ id: paymentAllocations.id })
            .from(paymentAllocations)
            .where(eq(paymentAllocations.bankTransactionId, txId))
            .limit(1);
          if (remaining.length === 0) {
            await tx
              .update(bankTransactions)
              .set({ status: 'unmatched', matchConfidence: 0, updatedAt: new Date() })
              .where(eq(bankTransactions.id, txId));
          }
        }
      }

      const [record] = await tx
        .update(feePaymentRecords)
        .set({
          status: 'reversed',
          reversedBy,
          reversedAt: new Date(),
          reversalReason: reason,
          updatedAt: new Date(),
        })
        .where(eq(feePaymentRecords.id, paymentId))
        .returning();

      if (!record) {
        throw new Error('Payment record not found');
      }

      console.log('[reverseFeePayment] Payment reversed:', paymentId, 'released bank tx:', bankTransactionIds.length);
      return { payment: record, bankTransactionIds };
    });
  }

  async createMultiStudentAllocation(bankTransactionId: string, allocations: Array<{ studentId: string; amount: number; term?: string; session?: string; notes?: string; }>, allocatedBy: string): Promise<{ paymentRecords: FeePaymentRecord[]; allocations: any[] }> {
    console.log('[createMultiStudentAllocation] Creating allocations for bank transaction:', bankTransactionId);
    
    const createdPaymentRecords: FeePaymentRecord[] = [];
    const createdAllocations: any[] = [];

    try {
      // Create a fee_payment_record for each student
      for (const allocation of allocations) {
        console.log('[createMultiStudentAllocation] Processing allocation for student:', allocation.studentId, 'Amount:', allocation.amount);
        
        const [paymentRecord] = await db
          .insert(feePaymentRecords)
          .values({
            studentId: allocation.studentId,
            amount: allocation.amount.toString(),
            paymentMethod: 'bank_transfer',
            paymentDate: new Date(),
            term: allocation.term,
            session: allocation.session,
            status: 'confirmed',
            notes: allocation.notes,
            recordedBy: allocatedBy,
            confirmedBy: allocatedBy,
            confirmedAt: new Date(),
          })
          .returning();

        if (!paymentRecord) {
          throw new Error(`Failed to create payment record for student ${allocation.studentId}`);
        }

        createdPaymentRecords.push(paymentRecord);

        // Create a payment_allocation linking the payment to the bank transaction
        const [allocationRecord] = await db
          .insert(paymentAllocations)
          .values({
            paymentRecordId: paymentRecord.id,
            bankTransactionId,
            allocatedAmount: allocation.amount.toString(),
            allocatedBy,
          })
          .returning();

        if (!allocationRecord) {
          throw new Error(`Failed to create payment allocation for student ${allocation.studentId}`);
        }

        createdAllocations.push(allocationRecord);
        console.log('[createMultiStudentAllocation] Allocation created for student:', allocation.studentId);
      }

      // Update the bank transaction status to 'matched'
      const [updatedTransaction] = await db
        .update(bankTransactions)
        .set({
          status: 'confirmed',
          updatedAt: new Date(),
        })
        .where(eq(bankTransactions.id, bankTransactionId))
        .returning();

      if (!updatedTransaction) {
        throw new Error('Bank transaction not found');
      }

      console.log('[createMultiStudentAllocation] Bank transaction status updated to matched:', bankTransactionId);
      
      return {
        paymentRecords: createdPaymentRecords,
        allocations: createdAllocations,
      };
    } catch (error) {
      console.error('[createMultiStudentAllocation] Error:', error);
      throw error;
    }
  }

  async createPaymentAuditLog(data: InsertPaymentAuditLog): Promise<PaymentAuditLog> {
    console.log('[createPaymentAuditLog] Creating audit log:', data.action, data.entityType);
    
    const [log] = await db
      .insert(paymentAuditLogs)
      .values(data)
      .returning();

    console.log('[createPaymentAuditLog] Audit log created:', log.id);
    return log;
  }

  // Task #215: unified activity log writer (same table as payment audit logs,
  // so all legacy payment entries stay in the same searchable trail).
  async createActivityLog(data: InsertPaymentAuditLog): Promise<PaymentAuditLog> {
    const [log] = await db
      .insert(paymentAuditLogs)
      .values(data)
      .returning();
    return log;
  }

  // Category → entity types covered by that category.
  private static ACTIVITY_CATEGORY_MAP: Record<string, string[]> = {
    scores: ['assessment', 'score'],
    students: ['student'],
    finance: ['payment_record', 'bank_transaction', 'bank_statement', 'allocation', 'payment', 'bank_account', 'fee_type'],
    system: ['user', 'term', 'report_card', 'school', 'session', 'class', 'subject'],
  };

  async getActivityLogs(filters: {
    schoolId?: string;
    actionType?: string;
    userId?: string;
    dateFrom?: Date;
    dateTo?: Date;
    studentSearch?: string;
    page: number;
    pageSize: number;
  }): Promise<{ logs: any[]; total: number }> {
    const conditions: any[] = [];
    if (filters.schoolId) conditions.push(eq(paymentAuditLogs.schoolId, filters.schoolId));
    if (filters.userId) conditions.push(eq(paymentAuditLogs.userId, filters.userId));
    if (filters.dateFrom) conditions.push(gte(paymentAuditLogs.createdAt, filters.dateFrom));
    if (filters.dateTo) conditions.push(lte(paymentAuditLogs.createdAt, filters.dateTo));
    if (filters.actionType) {
      const types = DatabaseStorage.ACTIVITY_CATEGORY_MAP[filters.actionType];
      if (types) conditions.push(inArray(paymentAuditLogs.entityType, types));
    }
    // Search the entire audit history before pagination. Match current student
    // names/IDs as well as identifiers embedded in historical and batch snapshots.
    const term = filters.studentSearch?.trim().slice(0, 120);
    if (term) {
      const pattern = '%' + term.replace(/[\\%_]/g, '\\    const where = conditions.length > 0 ? and(...conditions) : undefined;') + '%';
      conditions.push(sql`(
        EXISTS (
          SELECT 1 FROM students st
          JOIN users su ON su.id = st.user_id
          WHERE (
            concat_ws(' ', su.first_name, su.middle_name, su.last_name) ILIKE ${pattern} ESCAPE '\\'
            OR st.student_id ILIKE ${pattern} ESCAPE '\\'
          )
          AND (
            ${paymentAuditLogs.entityId} = st.id::text
            OR ${paymentAuditLogs.entityId} = st.user_id::text
            OR ${paymentAuditLogs.previousData}::text ILIKE ('%' || st.id::text || '%')
            OR ${paymentAuditLogs.newData}::text ILIKE ('%' || st.id::text || '%')
            OR ${paymentAuditLogs.previousData}::text ILIKE ('%' || st.student_id || '%')
            OR ${paymentAuditLogs.newData}::text ILIKE ('%' || st.student_id || '%')
          )
        )
        OR ${paymentAuditLogs.previousData}::text ILIKE ${pattern} ESCAPE '\\'
        OR ${paymentAuditLogs.newData}::text ILIKE ${pattern} ESCAPE '\\'
      )`);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ count: total }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(paymentAuditLogs)
      .where(where);

    const rows = await db
      .select({
        log: paymentAuditLogs,
        userFirstName: users.firstName, userMiddleName: users.middleName,
        userLastName: users.lastName,
        userRole: users.role,
        schoolName: schools.name,
      })
      .from(paymentAuditLogs)
      .leftJoin(users, eq(paymentAuditLogs.userId, users.id))
      .leftJoin(schools, eq(paymentAuditLogs.schoolId, schools.id))
      .where(where)
      .orderBy(desc(paymentAuditLogs.createdAt))
      .limit(filters.pageSize)
      .offset((filters.page - 1) * filters.pageSize);

    // Resolve references for this page only. Keep the stored audit snapshots intact.
    const allStudents = await db.select({
      id: students.id, userId: students.userId, studentId: students.studentId,
      firstName: users.firstName, middleName: users.middleName, lastName: users.lastName,
    }).from(students).innerJoin(users, eq(students.userId, users.id));
    const [allClasses, allSubjects, allSchools] = await Promise.all([
      db.select({ id: classes.id, name: classes.name }).from(classes),
      db.select({ id: subjects.id, name: subjects.name }).from(subjects),
      db.select({ id: schools.id, name: schools.name }).from(schools),
    ]);
    const referenceNames: Record<string, string> = {};
    for (const st of allStudents) {
      const name = [st.firstName, st.middleName, st.lastName].filter(Boolean).join(' ');
      referenceNames[st.id] = name + ' (' + st.studentId + ')';
      referenceNames[st.userId] = name + ' (' + st.studentId + ')';
    }
    for (const item of [...allClasses, ...allSubjects, ...allSchools]) referenceNames[item.id] = item.name;

    const logs = rows.map((r) => ({
      id: r.log.id,
      action: r.log.action,
      entityType: r.log.entityType,
      entityId: r.log.entityId,
      userId: r.log.userId,
      // Prefer the immutable name snapshot (survives actor deletion), then the join.
      userName: r.log.actorName || [r.userFirstName, r.userLastName].filter(Boolean).join(' ') || (r.log.userId ? 'Unknown user' : 'Deleted user'),
      // Prefer the role held at the time of the action; fall back to current role.
      userRole: r.log.actorRole || r.userRole || 'unknown',
      schoolId: r.log.schoolId,
      schoolName: r.schoolName,
      previousData: r.log.previousData,
      newData: r.log.newData,
      referenceNames,
      createdAt: r.log.createdAt,
    }));

    return { logs, total };
  }

  /**
   * Import a whole statement atomically, BEFORE accepting any of its credits.
   * Existing email/SMS/statement rows are read under a per-school lock; only
   * reliably identified duplicates are skipped. Never deletes/updates any
   * existing bank transaction, payment or allocation.
   */
  async importStatementWithoutDuplicates(data: {
    fileName: string; fileType: string; bankFormat?: string;
    uploadedBy: string; schoolId?: string; transactions: StatementCredit[];
  }): Promise<{
    statement: BankStatement;
    summary: { totalTransactions: number; newTransactions: number; duplicatesSkipped: number; possibleDuplicatesFlagged: number };
    skipped: SkippedStatementCredit[];
  }> {
    const { transactions } = data;
    if (!transactions.length) throw new Error("Statement contains no credit transactions");
    const dates = transactions.map(t => creditDateKey(t.date));
    if (dates.some(d => !/^\d{4}-\d{2}-\d{2}$/.test(d))) {
      throw new Error("Statement contains an invalid transaction date");
    }
    const minDate = dates.reduce((a, b) => a < b ? a : b);
    const maxDate = dates.reduce((a, b) => a > b ? a : b);

    return db.transaction(async tx => {
      // Serializes two uploads for the same school so neither can plan
      // against a stale snapshot. Does not change confirmed payments.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"statement-import:" + (data.schoolId ?? "unassigned")}))`);

      const schoolCondition = data.schoolId
        ? eq(bankTransactions.schoolId, data.schoolId)
        : isNull(bankTransactions.schoolId);
      const existing = await tx
        .select({
          id: bankTransactions.id,
          schoolId: bankTransactions.schoolId,
          transactionDate: bankTransactions.transactionDate,
          amount: bankTransactions.amount,
          transactionType: bankTransactions.transactionType,
          rawDescription: bankTransactions.rawDescription,
          fingerprint: bankTransactions.fingerprint,
          source: bankTransactions.source,
          smsAccount: bankTransactions.smsAccount,
          emailFrom: bankTransactions.emailFrom,
          emailSubject: bankTransactions.emailSubject,
          bankFormat: bankStatements.bankFormat,
        })
        .from(bankTransactions)
        .leftJoin(bankStatements, eq(bankTransactions.statementId, bankStatements.id))
        .where(and(
          schoolCondition,
          eq(bankTransactions.transactionType, "credit"),
          sql`DATE(${bankTransactions.transactionDate}) BETWEEN ${minDate}::date AND ${maxDate}::date`,
        ));

      const accounts = data.schoolId
        ? await tx.select({
          maskedAccountNumber: schoolBankAccounts.maskedAccountNumber,
          bankName: schoolBankAccounts.bankName,
        }).from(schoolBankAccounts).where(eq(schoolBankAccounts.schoolId, data.schoolId))
        : [];

      const planned = planStatementImport(transactions, existing, {
        schoolId: data.schoolId, bankFormat: data.bankFormat, accounts,
      });

      const [statement] = await tx.insert(bankStatements).values({
        fileName: data.fileName,
        fileType: data.fileType,
        bankFormat: data.bankFormat,
        uploadedBy: data.uploadedBy,
        schoolId: data.schoolId,
        dateRangeStart: new Date(minDate + "T00:00:00.000Z"),
        dateRangeEnd: new Date(maxDate + "T00:00:00.000Z"),
        totalTransactions: transactions.length,
        newTransactions: 0,
        duplicatesSkipped: 0,
        processedAt: new Date(),
      }).returning();

      let newCount = 0;
      const skipped = [...planned.skipped];
      for (const t of planned.imports) {
        const [yyyy, mm, dd] = creditDateKey(t.date).split("-");
        // DB's unique SHA constraint remains a second-line defence in case
        // the same exact row was inserted by a concurrent email poll.
        const [created] = await tx.insert(bankTransactions).values({
          statementId: statement.id,
          schoolId: data.schoolId,
          transactionDate: new Date(`${yyyy}-${mm}-${dd}T00:00:00.000Z`),
          amount: t.credit.toString(),
          transactionType: "credit",
          rawDescription: t.rawDescription,
          normalizedDescription: t.rawDescription.toLowerCase().trim(),
          fingerprint: t.fingerprint,
          source: "statement",
          status: "unmatched",
          classification: t.rawDescription.length < 20 ? "code_only" : "named",
        }).onConflictDoNothing({ target: bankTransactions.fingerprint }).returning();
        if (created) {
          newCount++;
        } else {
          skipped.push({
            date: t.date, amount: t.credit, description: t.rawDescription,
            existingTransactionId: "", reason: "exact_fingerprint",
          });
        }
      }

      const summary = {
        totalTransactions: transactions.length,
        newTransactions: newCount,
        duplicatesSkipped: skipped.length,
        possibleDuplicatesFlagged: 0,
      };
      const [updated] = await tx.update(bankStatements).set({
        newTransactions: newCount,
        duplicatesSkipped: skipped.length,
      }).where(eq(bankStatements.id, statement.id)).returning();
      return { statement: updated, summary, skipped };
    });
  }

  async uploadBankStatement(data: { fileName: string; fileType: string; bankFormat?: string; uploadedBy: string; schoolId?: string; dateRangeStart?: Date; dateRangeEnd?: Date; }): Promise<BankStatement> {
    console.log('[uploadBankStatement] Creating bank statement record:', data.fileName, 'format:', data.bankFormat);
    
    const [statement] = await db
      .insert(bankStatements)
      .values({
        fileName: data.fileName,
        fileType: data.fileType,
        bankFormat: data.bankFormat,
        uploadedBy: data.uploadedBy,
        schoolId: data.schoolId,
        dateRangeStart: data.dateRangeStart,
        dateRangeEnd: data.dateRangeEnd,
        totalTransactions: 0,
        newTransactions: 0,
        duplicatesSkipped: 0,
      })
      .returning();

    console.log('[uploadBankStatement] Bank statement created:', statement.id);
    return statement;
  }

  async getBankStatements(schoolId?: string): Promise<BankStatement[]> {
    console.log('[getBankStatements] Fetching statements for school:', schoolId || 'all');
    
    const whereClause = schoolId ? eq(bankStatements.schoolId, schoolId) : undefined;

    // Task #128 phase 2: also return per-statement count of currently-flagged
    // possible-duplicate transactions so the Upload History UI can show a chip.
    const statements = await db
      .select({
        id: bankStatements.id,
        schoolId: bankStatements.schoolId,
        fileName: bankStatements.fileName,
        fileType: bankStatements.fileType,
        bankFormat: bankStatements.bankFormat,
        totalTransactions: bankStatements.totalTransactions,
        newTransactions: bankStatements.newTransactions,
        duplicatesSkipped: bankStatements.duplicatesSkipped,
        dateRangeStart: bankStatements.dateRangeStart,
        dateRangeEnd: bankStatements.dateRangeEnd,
        uploadedBy: bankStatements.uploadedBy,
        processedAt: bankStatements.processedAt,
        createdAt: bankStatements.createdAt,
        possibleDuplicatesCount: sql<number>`COALESCE((SELECT COUNT(*)::int FROM ${bankTransactions} bt WHERE bt.statement_id = ${bankStatements.id} AND bt.possible_duplicate = TRUE), 0)`,
      })
      .from(bankStatements)
      .where(whereClause)
      .orderBy(desc(bankStatements.createdAt));

    console.log('[getBankStatements] Found', statements.length, 'statements');
    return statements as unknown as BankStatement[];
  }

  async updateBankStatementCounts(id: string, totalTransactions: number, newTransactions: number, duplicatesSkipped: number): Promise<BankStatement> {
    console.log('[updateBankStatementCounts] Updating statement:', id);
    
    const [statement] = await db
      .update(bankStatements)
      .set({
        totalTransactions,
        newTransactions,
        duplicatesSkipped,
        processedAt: new Date(),
      })
      .where(eq(bankStatements.id, id))
      .returning();

    if (!statement) {
      throw new Error('Bank statement not found');
    }

    console.log('[updateBankStatementCounts] Statement updated:', id);
    return statement;
  }

  async createBankTransaction(data: InsertBankTransaction): Promise<BankTransaction> {
    console.log('[createBankTransaction] Creating transaction with fingerprint:', data.fingerprint);
    
    const [transaction] = await db
      .insert(bankTransactions)
      .values(data)
      .returning();

    console.log('[createBankTransaction] Transaction created:', transaction.id);
    return transaction;
  }

  async getBankTransactions(filters: { schoolId?: string; status?: string; startDate?: Date; endDate?: Date }): Promise<BankTransaction[]> {
    console.log('[getBankTransactions] Fetching with filters:', filters);
    
    const conditions = [];
    if (filters.schoolId) {
      conditions.push(eq(bankTransactions.schoolId, filters.schoolId));
    }
    if (filters.status) {
      conditions.push(eq(bankTransactions.status, filters.status));
    }
    if (filters.startDate) {
      conditions.push(sql`${bankTransactions.transactionDate} >= ${filters.startDate}`);
    }
    if (filters.endDate) {
      conditions.push(sql`${bankTransactions.transactionDate} <= ${filters.endDate}`);
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    
    const rows = await db
      .select({
        tx: bankTransactions,
        bankFormat: bankStatements.bankFormat,
      })
      .from(bankTransactions)
      .leftJoin(bankStatements, eq(bankTransactions.statementId, bankStatements.id))
      .where(whereClause)
      .orderBy(desc(bankTransactions.transactionDate));

    const transactions: BankTransaction[] = rows.map(r => ({ ...r.tx, bankFormat: r.bankFormat ?? null }));
    console.log('[getBankTransactions] Found', transactions.length, 'transactions');
    return transactions;
  }

  async getUnmatchedBankTransactions(schoolId?: string): Promise<BankTransaction[]> {
    console.log('[getUnmatchedBankTransactions] Fetching unmatched for school:', schoolId || 'all');
    
    const conditions = [eq(bankTransactions.status, 'unmatched')];
    if (schoolId) {
      conditions.push(eq(bankTransactions.schoolId, schoolId));
    }
    
    const rows = await db
      .select({
        tx: bankTransactions,
        bankFormat: bankStatements.bankFormat,
      })
      .from(bankTransactions)
      .leftJoin(bankStatements, eq(bankTransactions.statementId, bankStatements.id))
      .where(and(...conditions))
      .orderBy(desc(bankTransactions.transactionDate));

    const transactions: BankTransaction[] = rows.map(r => ({ ...r.tx, bankFormat: r.bankFormat ?? null }));
    console.log('[getUnmatchedBankTransactions] Found', transactions.length, 'unmatched transactions');
    return transactions;
  }

  async getBankTransactionsWithAllocations(filters: { schoolId?: string; status?: string }): Promise<BankTransactionWithAllocationSummaries[]> {
    console.log('[getBankTransactionsWithAllocations] Fetching with filters:', filters);

    // Self-heal at view-time: any bank transaction whose status implies it is
    // linked to a payment but actually has zero allocations gets demoted back
    // to 'unmatched' before we read. Mirrors the startup migration so the
    // Confirmed/Matched tabs never display orphaned rows even if an allocation
    // disappeared mid-session. Predicate stays narrow on purpose.
    try {
      const healSchoolFilter = filters.schoolId ? sql`AND bt.school_id = ${filters.schoolId}` : sql``;
      await db.execute(sql`
        UPDATE bank_transactions bt
           SET status = 'unmatched',
               match_confidence = 0,
               updated_at = NOW()
         WHERE bt.status IN ('confirmed','matched','suggested','partially_reconciled')
           ${healSchoolFilter}
           AND NOT EXISTS (
             SELECT 1 FROM payment_allocations pa
              WHERE pa.bank_transaction_id = bt.id
           )
      `);
    } catch (err) {
      console.warn('[getBankTransactionsWithAllocations] Self-heal failed (non-fatal):', err);
    }

    const conditions = [];
    if (filters.schoolId) {
      conditions.push(eq(bankTransactions.schoolId, filters.schoolId));
    }
    if (filters.status === 'matched') {
      conditions.push(inArray(bankTransactions.status, ['suggested', 'partially_reconciled']));
    } else if (filters.status && filters.status !== 'all') {
      conditions.push(eq(bankTransactions.status, filters.status));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await db
      .select({
        tx: bankTransactions,
        bankFormat: bankStatements.bankFormat,
      })
      .from(bankTransactions)
      .leftJoin(bankStatements, eq(bankTransactions.statementId, bankStatements.id))
      .where(whereClause)
      .orderBy(desc(bankTransactions.transactionDate));

    const transactions: BankTransactionWithAllocationSummaries[] = rows.map(r => ({
      ...r.tx,
      bankFormat: r.bankFormat ?? null,
      allocations: [],
    }));

    if (transactions.length === 0) {
      console.log('[getBankTransactionsWithAllocations] Found 0 transactions');
      return transactions;
    }

    // Skip the allocation join when the caller only wants unmatched rows —
    // by definition they have no allocations.
    if (filters.status === 'unmatched') {
      console.log('[getBankTransactionsWithAllocations] Found', transactions.length, 'transactions (no enrichment)');
      return transactions;
    }

    const txIds = transactions.map(t => t.id);
    // Select ONLY the fields needed for the right-column allocation summary.
    // Never select users.password or other credential fields.
    const allocRows = await db
      .select({
        allocationId: paymentAllocations.id,
        bankTransactionId: paymentAllocations.bankTransactionId,
        paymentRecordId: paymentAllocations.paymentRecordId,
        allocatedAmount: paymentAllocations.allocatedAmount,
        allocatedBy: paymentAllocations.allocatedBy,
        allocCreatedAt: paymentAllocations.createdAt,
        paymentAmount: feePaymentRecords.amount,
        paymentDate: feePaymentRecords.paymentDate,
        paymentStatus: feePaymentRecords.status,
        studentId: students.id,
        studentDisplayId: students.studentId,
        userFirstName: users.firstName, userMiddleName: users.middleName,
        userLastName: users.lastName,
      })
      .from(paymentAllocations)
      .innerJoin(feePaymentRecords, eq(paymentAllocations.paymentRecordId, feePaymentRecords.id))
      .leftJoin(students, eq(feePaymentRecords.studentId, students.id))
      .leftJoin(users, eq(students.userId, users.id))
      .where(inArray(paymentAllocations.bankTransactionId, txIds));

    const allocMap = new Map<string, BankTransactionAllocationSummary[]>();
    for (const r of allocRows) {
      const list = allocMap.get(r.bankTransactionId) ?? [];
      const studentSummary: BankTransactionAllocationSummary['paymentRecord']['student'] =
        r.studentId && r.studentDisplayId
          ? {
              id: r.studentId,
              studentId: r.studentDisplayId,
              user: {
                firstName: r.userFirstName ?? '', middleName: r.userMiddleName ?? null,
                lastName: r.userLastName ?? '',
              },
            }
          : null;
      const summary: BankTransactionAllocationSummary = {
        id: r.allocationId,
        paymentRecordId: r.paymentRecordId,
        bankTransactionId: r.bankTransactionId,
        allocatedAmount: r.allocatedAmount,
        allocatedBy: r.allocatedBy,
        createdAt: r.allocCreatedAt,
        paymentRecord: {
          id: r.paymentRecordId,
          amount: r.paymentAmount,
          paymentDate: r.paymentDate,
          status: r.paymentStatus,
          student: studentSummary,
        },
      };
      list.push(summary);
      allocMap.set(r.bankTransactionId, list);
    }

    // For multi-student split allocations (paymentRecord.student is null),
    // pull every child split with its student name + studentId so the UI
    // can render real names instead of "Multi-student / Unassigned".
    const multiPaymentIds = Array.from(
      new Set(
        Array.from(allocMap.values())
          .flat()
          .filter(a => a.paymentRecord.student === null)
          .map(a => a.paymentRecord.id),
      ),
    );
    const splitsByPaymentId = new Map<string, BankTransactionAllocationSummary['splitStudents']>();
    if (multiPaymentIds.length > 0) {
      const splitRows = await db
        .select({
          paymentRecordId: feePaymentStudentSplits.paymentRecordId,
          amount: feePaymentStudentSplits.amount,
          purpose: feePaymentStudentSplits.purpose,
          studentDbId: students.id,
          studentDisplayId: students.studentId,
          firstName: users.firstName, middleName: users.middleName,
          lastName: users.lastName,
        })
        .from(feePaymentStudentSplits)
        .leftJoin(students, eq(feePaymentStudentSplits.studentId, students.id))
        .leftJoin(users, eq(students.userId, users.id))
        .where(inArray(feePaymentStudentSplits.paymentRecordId, multiPaymentIds));
      for (const r of splitRows) {
        if (!r.studentDbId || !r.studentDisplayId) continue;
        const list = splitsByPaymentId.get(r.paymentRecordId) ?? [];
        list.push({
          studentDbId: r.studentDbId,
          studentId: r.studentDisplayId,
          amount: r.amount,
          purpose: r.purpose,
          user: {
            firstName: r.firstName ?? '', middleName: r.middleName ?? null,
            lastName: r.lastName ?? '',
          },
        });
        splitsByPaymentId.set(r.paymentRecordId, list);
      }
    }

    transactions.forEach(t => {
      const list = allocMap.get(t.id) ?? [];
      for (const a of list) {
        if (a.paymentRecord.student === null) {
          const splits = splitsByPaymentId.get(a.paymentRecord.id);
          if (splits && splits.length > 0) a.splitStudents = splits;
        }
      }
      t.allocations = list;
    });

    console.log('[getBankTransactionsWithAllocations] Found', transactions.length, 'transactions');
    return transactions;
  }

  async updateBankTransactionStatus(id: string, status: string, matchConfidence?: number): Promise<BankTransaction> {
    console.log('[updateBankTransactionStatus] Updating transaction:', id, 'to status:', status);
    
    const updateData: any = {
      status,
      updatedAt: new Date(),
    };
    
    if (matchConfidence !== undefined) {
      updateData.matchConfidence = matchConfidence;
    }
    
    const [transaction] = await db
      .update(bankTransactions)
      .set(updateData)
      .where(eq(bankTransactions.id, id))
      .returning();

    if (!transaction) {
      throw new Error('Bank transaction not found');
    }

    console.log('[updateBankTransactionStatus] Transaction updated:', id);
    return transaction;
  }

  async checkTransactionFingerprint(fingerprint: string): Promise<boolean> {
    console.log('[checkTransactionFingerprint] Checking fingerprint:', fingerprint.substring(0, 16) + '...');
    
    const [existing] = await db
      .select({ id: bankTransactions.id })
      .from(bankTransactions)
      .where(eq(bankTransactions.fingerprint, fingerprint))
      .limit(1);

    const exists = !!existing;
    console.log('[checkTransactionFingerprint] Fingerprint exists:', exists);
    return exists;
  }

  // ---- Email Ingest State (durable IMAP UID cursor) ----

  async getEmailIngestCursor(mailbox: string): Promise<EmailIngestState | undefined> {
    const [row] = await db
      .select()
      .from(emailIngestState)
      .where(eq(emailIngestState.mailbox, mailbox))
      .limit(1);
    return row;
  }

  async setEmailIngestCursor(mailbox: string, uidValidity: string, lastProcessedUid: number): Promise<void> {
    await db
      .insert(emailIngestState)
      .values({ mailbox, uidValidity, lastProcessedUid })
      .onConflictDoUpdate({
        target: emailIngestState.mailbox,
        set: { uidValidity, lastProcessedUid, updatedAt: new Date() },
      });
  }

  // ---- Email Review Queue (every ingested email, admin decides what's next) ----

  async upsertEmailReviewItem(data: InsertEmailReviewItem): Promise<EmailReviewItem> {
    const [row] = await db
      .insert(emailReviewQueue)
      .values(data)
      .onConflictDoUpdate({
        target: [emailReviewQueue.mailbox, emailReviewQueue.uid],
        // Never clobber a decision a human already made by reprocessing the
        // same UID (e.g. a later retry pass) — only overwrite the parsed
        // detail/outcome fields, keep whatever reviewStatus/linkedTransactionId
        // is already there if the row was already approved or dismissed.
        set: {
          fromAddress: data.fromAddress,
          subject: data.subject,
          detectedBank: data.detectedBank,
          receivedAt: data.receivedAt,
          verified: data.verified,
          likelyTransaction: data.likelyTransaction,
          parseOk: data.parseOk,
          amount: data.amount,
          maskedAccount: data.maskedAccount,
          schoolId: data.schoolId,
          transactionDate: data.transactionDate,
          rawDescription: data.rawDescription,
          reference: data.reference,
          balanceKey: data.balanceKey,
          fingerprint: data.fingerprint,
          bodySnippet: data.bodySnippet,
          outcome: data.outcome,
          reason: data.reason,
          // Only override reviewStatus on conflict when the caller
          // explicitly passed one (currently: the auto-ingest path, marking
          // a freshly auto-created transaction "approved" so it doesn't sit
          // as a false "needs review"). Every other caller omits this, so a
          // retried UID never clobbers a decision a human already made via
          // Approve/Dismiss — matches this block's own comment above.
          ...(data.reviewStatus !== undefined ? { reviewStatus: data.reviewStatus } : {}),
          processedAt: new Date(),
        },
      })
      .returning();
    return row;
  }

  async getEmailReviewQueue(filters?: { status?: string; schoolId?: string; limit?: number }): Promise<EmailReviewItem[]> {
    const conditions = [];
    if (filters?.status) conditions.push(eq(emailReviewQueue.reviewStatus, filters.status));
    // Unlike getUnmatchedBankTransactions, this can't simply exclude
    // unrouted rows when a school is selected: the admin dashboard's school
    // switcher has no "All Schools" option (verified against
    // admin-dashboard.tsx) — an admin is always locked to exactly one
    // school. An unrouted row (no masked-account mapping yet, or nothing
    // parsed to route by) filtered out here would be invisible to every
    // admin, permanently, with no view anyone could pick to see it — which
    // defeats the entire point of this table (nothing the listener reads
    // should ever become unreachable). So: a routed row is filtered by
    // school as expected, but an unrouted row always shows, regardless of
    // which school is selected, since it doesn't belong to one yet and
    // someone has to be able to notice it to fix the routing.
    if (filters?.schoolId) {
      conditions.push(or(eq(emailReviewQueue.schoolId, filters.schoolId), isNull(emailReviewQueue.schoolId)));
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    let query = db
      .select()
      .from(emailReviewQueue)
      .where(whereClause)
      .orderBy(desc(emailReviewQueue.processedAt)) as any;
    if (filters?.limit) query = query.limit(filters.limit);
    return await query;
  }

  async getEmailReviewItem(id: string): Promise<EmailReviewItem | undefined> {
    const [row] = await db.select().from(emailReviewQueue).where(eq(emailReviewQueue.id, id)).limit(1);
    return row;
  }

  async approveEmailReviewItem(id: string, reviewerId: string): Promise<EmailReviewItem> {
    return await db.transaction(async (tx) => {
      const [item] = await tx.select().from(emailReviewQueue).where(eq(emailReviewQueue.id, id)).limit(1);
      if (!item) throw new Error("Review item not found");
      if (item.reviewStatus !== "open") throw new Error(`Item is already ${item.reviewStatus}`);
      if (!item.parseOk || !item.amount || !item.transactionDate || !item.fingerprint) {
        throw new Error("This item has no parsed transaction detail to approve — dismiss it instead");
      }

      // Defensive re-check: guard against a race with the auto-ingest path or
      // a duplicate email that slipped through since this row was written.
      const [dup] = await tx
        .select({ id: bankTransactions.id })
        .from(bankTransactions)
        .where(eq(bankTransactions.fingerprint, item.fingerprint))
        .limit(1);
      if (dup) {
        const [updated] = await tx
          .update(emailReviewQueue)
          .set({
            outcome: "duplicate",
            reviewStatus: "dismissed",
            reason: "duplicate fingerprint (found at approval time)",
            linkedTransactionId: dup.id,
            reviewedAt: new Date(),
            reviewedBy: reviewerId,
          })
          .where(eq(emailReviewQueue.id, id))
          .returning();
        return updated;
      }

      let schoolId: string | undefined;
      if (item.maskedAccount) {
        const [account] = await tx
          .select()
          .from(schoolBankAccounts)
          .where(eq(schoolBankAccounts.maskedAccountNumber, item.maskedAccount.trim()))
          .limit(1);
        if (account?.isActive) schoolId = account.schoolId;
      }

      const [dd = "01", mm = "01", yyyy = "2000"] = item.transactionDate.split("/");
      const transactionDate = new Date(`${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`);

      const [transaction] = await tx
        .insert(bankTransactions)
        .values({
          statementId: null,
          schoolId: schoolId ?? null,
          transactionDate,
          amount: item.amount,
          transactionType: "credit",
          rawDescription: item.rawDescription ?? "",
          normalizedDescription: (item.rawDescription ?? "").toLowerCase().trim(),
          reference: item.reference ?? null,
          fingerprint: item.fingerprint,
          status: "unmatched",
          classification: (item.rawDescription?.length ?? 0) < 20 ? "code_only" : "named",
          source: "email",
          smsAccount: item.maskedAccount ?? null,
          emailFrom: item.fromAddress ?? null,
          emailSubject: item.subject ?? null,
          emailReceivedAt: item.receivedAt ?? null,
        })
        .returning();

      const [updated] = await tx
        .update(emailReviewQueue)
        .set({
          outcome: "auto_ingested",
          reviewStatus: "approved",
          reason: `Approved by admin — ₦${Number(item.amount).toLocaleString()}`,
          linkedTransactionId: transaction.id,
          reviewedAt: new Date(),
          reviewedBy: reviewerId,
        })
        .where(eq(emailReviewQueue.id, id))
        .returning();
      return updated;
    });
  }

  async dismissEmailReviewItem(id: string, reviewerId: string): Promise<EmailReviewItem> {
    const [existing] = await db.select().from(emailReviewQueue).where(eq(emailReviewQueue.id, id)).limit(1);
    if (!existing) throw new Error("Review item not found");
    if (existing.reviewStatus !== "open") throw new Error(`Item is already ${existing.reviewStatus}`);

    const [updated] = await db
      .update(emailReviewQueue)
      .set({ reviewStatus: "dismissed", reviewedAt: new Date(), reviewedBy: reviewerId })
      .where(eq(emailReviewQueue.id, id))
      .returning();
    return updated;
  }

  // ---- School Bank Accounts (masked account -> school routing for SMS) ----

  async getSchoolBankAccounts(): Promise<SchoolBankAccount[]> {
    return await db
      .select()
      .from(schoolBankAccounts)
      .orderBy(asc(schoolBankAccounts.bankName), asc(schoolBankAccounts.maskedAccountNumber));
  }

  // Matches by trailing digits, not exact string. Different banks mask their
  // account numbers differently in the text of their own alert emails —
  // Fidelity uses "xxxxxx0025" (x's), Zenith uses "238****209" (asterisks) —
  // and an admin entering a mapping has no reliable way to know which
  // convention a given bank's email will actually use. An exact-string match
  // silently fails the moment the stored mapping and the parsed value differ
  // by masking character alone, even though they identify the same account
  // (confirmed live: a Fidelity mapping stored as "**0025" never matched the
  // parser's "xxxxxx0025", despite both meaning the same account). Comparing
  // just the trailing digit run is robust to that without caring how either
  // side chose to mask the rest.
  async getSchoolBankAccountByMasked(maskedAccountNumber: string): Promise<SchoolBankAccount | undefined> {
    const inputDigits = trailingDigits(maskedAccountNumber);
    if (!inputDigits) return undefined; // nothing digit-bearing to match on

    const candidates = await db
      .select()
      .from(schoolBankAccounts)
      .where(eq(schoolBankAccounts.isActive, true));

    const matches = candidates.filter((c) => trailingDigits(c.maskedAccountNumber) === inputDigits);

    if (matches.length > 1) {
      // More than one stored row shares these trailing digits — only truly
      // ambiguous if they disagree on *which school* that resolves to. Two
      // rows for the same account under different masking text (e.g. an old
      // "**0025" entry left alongside a newer "xxxxxx0025" one, both really
      // meaning the same Fidelity account) still agree on the destination
      // school, so there's nothing to guess at — route it. Only refuse and
      // leave unrouted when the matches genuinely point at different
      // schools, where picking one really would be a guess.
      const distinctSchools = new Set(matches.map((m) => m.schoolId));
      if (distinctSchools.size > 1) {
        console.warn(
          `[getSchoolBankAccountByMasked] "${maskedAccountNumber}" matches ${matches.length} stored accounts ` +
            `by trailing digits (${matches.map((m) => m.maskedAccountNumber).join(", ")}) pointing at ${distinctSchools.size} ` +
            `different schools — genuinely ambiguous, leaving unrouted`
        );
        return undefined;
      }
      // All matches agree on the school — any of them is an equally valid
      // representative to return.
    }

    return matches[0];
  }

  async createSchoolBankAccount(data: UpsertSchoolBankAccount): Promise<SchoolBankAccount> {
    const [row] = await db
      .insert(schoolBankAccounts)
      .values({
        schoolId: data.schoolId,
        bankName: data.bankName,
        maskedAccountNumber: data.maskedAccountNumber,
        accountLabel: data.accountLabel,
        isActive: data.isActive ?? true,
      })
      .returning();
    return row;
  }

  async updateSchoolBankAccount(id: string, data: Partial<UpsertSchoolBankAccount>): Promise<SchoolBankAccount> {
    const updates: Record<string, any> = {};
    if (data.schoolId !== undefined) updates.schoolId = data.schoolId;
    if (data.bankName !== undefined) updates.bankName = data.bankName;
    if (data.maskedAccountNumber !== undefined) updates.maskedAccountNumber = data.maskedAccountNumber;
    if (data.accountLabel !== undefined) updates.accountLabel = data.accountLabel;
    if (data.isActive !== undefined) updates.isActive = data.isActive;

    const [row] = await db
      .update(schoolBankAccounts)
      .set(updates)
      .where(eq(schoolBankAccounts.id, id))
      .returning();
    if (!row) throw new Error("Bank account mapping not found");
    return row;
  }

  async deleteSchoolBankAccount(id: string): Promise<void> {
    await db.delete(schoolBankAccounts).where(eq(schoolBankAccounts.id, id));
  }

  // Backfill schoolId on auto-ingested transactions (SMS or email) that arrived
  // before their account was mapped.  Matches on the masked account stored on
  // each transaction (sms_account holds the routing key for both sources).
  async rerouteUnroutedSmsTransactions(): Promise<number> {
    const result = await db.execute(sql`
      UPDATE bank_transactions bt
         SET school_id = sba.school_id,
             updated_at = NOW()
        FROM school_bank_accounts sba
       WHERE bt.source IN ('sms', 'email')
         AND bt.school_id IS NULL
         AND sba.is_active = TRUE
         AND bt.sms_account = sba.masked_account_number
    `);
    return (result as any).rowCount ?? 0;
  }

  // ─── Student Name Change Requests ─────────────────────────────────────────

  async createNameChangeRequest(data: {
    studentId: string;
    schoolId: string | null;
    requestedBy: string;
    oldFirstName: string; oldLastName: string; oldMiddleName: string | null;
    newFirstName: string; newLastName: string; newMiddleName: string | null;
  }): Promise<any> {
    const result = await db.execute(sql`
      INSERT INTO student_name_change_requests
        (student_id, school_id, requested_by,
         old_first_name, old_last_name, old_middle_name,
         new_first_name, new_last_name, new_middle_name,
         status)
      VALUES
        (${data.studentId}, ${data.schoolId ?? null}, ${data.requestedBy},
         ${data.oldFirstName}, ${data.oldLastName}, ${data.oldMiddleName ?? null},
         ${data.newFirstName}, ${data.newLastName}, ${data.newMiddleName ?? null},
         'pending')
      RETURNING *
    `);
    const rows = ((result as any).rows ?? result) as any[];
    return rows[0];
  }

  async getNameChangeRequests(opts: { schoolId?: string; status?: string } = {}): Promise<any[]> {
    const result = await db.execute(sql`
      SELECT
        r.id, r.status, r.created_at AS "createdAt", r.reviewed_at AS "reviewedAt",
        r.old_first_name AS "oldFirstName", r.old_last_name AS "oldLastName",
        r.old_middle_name AS "oldMiddleName",
        r.new_first_name AS "newFirstName", r.new_last_name AS "newLastName",
        r.new_middle_name AS "newMiddleName",
        r.reviewer_notes AS "reviewerNotes",
        -- Student info
        s.id AS "studentDbId", s.student_id AS "sowaId",
        -- Requester (sub-admin) info
        ru.first_name AS "requesterFirstName", ru.last_name AS "requesterLastName",
        ru.email AS "requesterEmail",
        -- Reviewer (main admin) info
        rv.first_name AS "reviewerFirstName", rv.last_name AS "reviewerLastName",
        -- School info
        sc.name AS "schoolName"
      FROM student_name_change_requests r
      JOIN students s ON r.student_id = s.id
      JOIN users ru ON r.requested_by = ru.id
      LEFT JOIN users rv ON r.reviewed_by = rv.id
      LEFT JOIN schools sc ON r.school_id = sc.id
      WHERE TRUE
        ${opts.schoolId ? sql`AND r.school_id = ${opts.schoolId}` : sql``}
        ${opts.status ? sql`AND r.status = ${opts.status}` : sql``}
      ORDER BY r.created_at DESC
    `);
    return ((result as any).rows ?? result) as any[];
  }

  async reviewNameChangeRequest(id: string, data: {
    action: 'approved' | 'rejected';
    reviewedBy: string;
    reviewerNotes?: string;
    newFirstName?: string; newLastName?: string; newMiddleName?: string | null;
    studentUserId?: string;
  }): Promise<any> {
    return db.transaction(async (tx) => {
      // Atomically claim the request only if it is still pending, preventing
      // concurrent reviewers from double-applying or overwriting a decision.
      const updateResult = await tx.execute(sql`
        UPDATE student_name_change_requests
        SET status       = ${data.action},
            reviewed_by  = ${data.reviewedBy},
            reviewer_notes = ${data.reviewerNotes ?? null},
            reviewed_at  = NOW()
        WHERE id = ${id}
          AND status = 'pending'
        RETURNING *
      `);
      const updatedRows = ((updateResult as any).rows ?? updateResult) as any[];
      if (updatedRows.length === 0) {
        throw new Error('Name change request not found or already reviewed');
      }
      if (data.action === 'approved') {
        if (!data.studentUserId || !data.newFirstName || !data.newLastName) throw new Error('Approved name change is missing student details');
        await tx.execute(sql`
          UPDATE users
          SET first_name  = ${data.newFirstName ?? null},
              last_name   = ${data.newLastName ?? null},
              middle_name = ${data.newMiddleName ?? null},
              updated_at  = NOW()
          WHERE id = ${data.studentUserId}
        `);
      }
      return updatedRows[0];
    });
  }
}

export const storage = new DatabaseStorage();

function confirmedDateClause(alias: "fpr" | "fpr2", from?: string, to?: string) {
  const column = sql.raw(alias + ".confirmed_at");
  return sql`${from ? sql`AND ${column} >= (${from}::timestamptz AT TIME ZONE 'UTC')` : sql``}
    ${to ? sql`AND ${column} < (${to}::timestamptz AT TIME ZONE 'UTC')` : sql``}`;
}
