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
  feePaymentRecords,
  feePaymentStudentSplits,
  paymentAuditLogs,
  paymentAllocations,
  bankStatements,
  bankTransactions,
  schoolBankAccounts,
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
  calculateGrade
} from "@shared/schema";
import { db } from "./db";
import { resolveReportCommentClassCode, validateReportCommentId } from "@shared/report-comment-policy";
import { eq, and, or, asc, desc, sql, inArray, ne, isNotNull, gte, lte } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import bcrypt from "bcrypt";
import crypto from "crypto";

export interface IStorage {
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
  createStudent(studentData: InsertStudent): Promise<Student>;
  updateStudent(studentId: string, updateData: Partial<InsertStudent>): Promise<Student>;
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
  createOrUpdateAssessment(assessmentData: InsertAssessment): Promise<Assessment>;
  deleteAssessment(assessmentId: string): Promise<void>;
  getStudentAssessments(studentId: string, term: string, session: string, classId?: string): Promise<(Assessment & { subject: Subject })[]>;
  getAssessmentsByClassTermSession(classId: string, term: string, session: string): Promise<(Assessment & { subject: Subject })[]>;
  getStudentsByClassTermSession(classId: string, term: string, session: string): Promise<StudentWithDetails[]>;
  getStudentsByClassTermSessionForFinance(classId: string, term: string, session: string): Promise<StudentWithDetails[]>;
  getStudentEnrolledClasses(studentId: string): Promise<Class[]>;
  
  // Non-academic rating operations
  createOrUpdateNonAcademicRating(ratingData: InsertNonAcademicRating): Promise<NonAcademicRating>;
  getNonAcademicRatingsByClass(classId: string, term: string, session: string): Promise<NonAcademicRating[]>;
  getNonAcademicRatingByStudent(studentId: string, classId: string, term: string, session: string): Promise<NonAcademicRating | undefined>;
  
  // Calendar operations
  createCalendarEvent(eventData: InsertCalendarEvent): Promise<CalendarEvent>;
  getCalendarEvents(schoolId?: string): Promise<CalendarEvent[]>;
  
  // News operations
  createNews(newsData: InsertNews): Promise<News>;
  getAllNews(): Promise<(News & { author: Omit<User, 'password' | 'passwordUpdatedAt'> })[]>;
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
  upsertTuitionClassAmounts(feeTypeId: string, amounts: { classId: string; amount: string; studentType?: string | null }[], term?: string, session?: string): Promise<TuitionClassAmount[]>;
  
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
    isSplit: boolean;
  }>>;
  
  getStudentPaymentLedger(schoolId: string, classId?: string, term?: string, session?: string): Promise<{
    entries: {
      studentDbId: string;
      studentId: string;
      firstName: string;
      lastName: string;
      className: string;
      classId: string;
      parentWhatsapp: string | null;
      /** 'new' | 'returning' — effective type for the requested term/session */
      studentType: string;
      totalPaid: number;
      totalAssigned: number;
      tuitionAssigned: number;
      balance: number;
      paymentCount: number;
      lastPaymentDate: string | null;
    }[];
    meta: {
      hasTuitionFeeType: boolean;
      hasGlobalTuition: boolean;
      hasScopedTuition: boolean;
    };
  }>;
  getPaymentBroadsheet(schoolId: string, term: string, session: string): Promise<{
    classes: Array<{
      classId: string;
      className: string;
      students: Array<{
        studentId: string;
        firstName: string;
        lastName: string;
        sowaId: string;
        totalAssigned: number;
        totalPaid: number;
        balance: number;
        status: 'paid' | 'partial' | 'unpaid';
      }>;
      classTotals: { totalAssigned: number; totalPaid: number; balance: number };
    }>;
    grandTotal: { totalAssigned: number; totalPaid: number; balance: number };
  }>;
  getStudentTuitionBalances(schoolId: string, term: string, session: string): Promise<{
    studentDbId: string;
    tuitionAssigned: number;
    tuitionPaid: number;
    tuitionPending: number;
    tuitionDue: number;
    effectiveClassId: string | null;
  }[]>;
  getFinancialSummary(schoolId?: string, term?: string, session?: string): Promise<{
    totalFees: number;
    totalPaid: number;
    totalPending: number;
    totalOverdue: number;
    totalRevenue: number;
    actualTuitionCollected: number;
    totalOutstanding: number;
    collectionRate: number;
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
  advanceAcademicTermForSchool(schoolId: string): Promise<{ newTerm: string; newSession: string }>;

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
  moveStudentsToClass(currentClassId: string, nextClassId: string, studentIds: string[]): Promise<{ schoolId: string; movedStudentIds: string[] }>;
  hasBulkPromotionForSession(schoolId: string, session: string): Promise<{ promoted: boolean; promotedAt: Date | null; count: number }>;
  recordPromotions(rows: { schoolId: string; session: string; studentId: string; fromClassId: string; toClassId: string; isBulk: boolean; promotedBy?: string }[]): Promise<void>;
  executeBulkPromotion(args: { schoolId: string; session: string; term?: string; promotedBy?: string; promotions: { currentClassId: string; nextClassId: string; studentIds: string[] }[] }): Promise<{ totalPromoted: number; totalGraduated: number }>;
  markStudentsAsGraduated(studentIds: string[], session?: string, term?: string): Promise<void>;
  markStudentsAsWithdrawn(studentIds: string[], session?: string, term?: string): Promise<void>;
  getStudentSchoolIds(studentIds: string[]): Promise<{ id: string; schoolId: string | null }[]>;
  getGraduatedStudents(schoolId?: string): Promise<StudentWithDetails[]>;
  getWithdrawnStudents(schoolId?: string): Promise<StudentWithDetails[]>;
  getPromotionMismatches(schoolId: string, term: string, session: string): Promise<{
    mismatched: Array<{ id: string; studentId: string; firstName: string | null; middleName: string | null; lastName: string | null; currentClassId: string; currentClassName: string; resolvedClassId: string; resolvedClassName: string; status: string }>;
    noHistory: Array<{ id: string; studentId: string; firstName: string | null; middleName: string | null; lastName: string | null; currentClassId: string; currentClassName: string; status: string }>;
  }>;
  rollbackStudentClasses(moves: { studentId: string; targetClassId: string }[]): Promise<number>;
  reorderClasses(schoolId: string, orderedClassIds: string[]): Promise<void>;
  
  // Attendance tracking
  getStudentAttendance(studentId: string, term?: string, session?: string): Promise<Attendance[]>;
  getClassAttendance(classId: string, term: string, session: string): Promise<(Attendance & { student: StudentWithDetails })[]>;
  upsertAttendance(attendanceData: InsertAttendance): Promise<Attendance>;
  getAttendanceByStudent(studentId: string, term: string, session: string, classId?: string): Promise<Attendance | undefined>;

  // Report Card operations
  getAllGeneratedReportCards(schoolId?: string): Promise<GeneratedReportCard[]>;
  getGeneratedReportCardsByStudent(studentId: string): Promise<GeneratedReportCard[]>;
  getGeneratedReportCardsByClass(classId: string): Promise<GeneratedReportCard[]>;
  hasGeneratedReportCard(studentId: string, classId: string, term: string, session: string): Promise<boolean>;
  createGeneratedReportCard(reportCardData: InsertGeneratedReportCard): Promise<GeneratedReportCard>;
  deleteGeneratedReportCard(reportCardId: string): Promise<void>;
  clearGeneratedReportCards(opts: { schoolId: string; classId?: string; term?: string; session?: string }): Promise<number>;
  validateReportCardData(studentId: string, classId: string, term: string, session: string): Promise<{ hasAllScores: boolean; hasAttendance: boolean; missingSubjects: string[] }>;
  validateReportCardDataBulk(classId: string, term: string, session: string): Promise<{
    results: Record<string, { hasAllScores: boolean; hasAttendance: boolean; missingSubjects: string[] }>;
    summary: { total: number; ready: number; partial: number; incomplete: number };
  }>;
  setSchoolAcademicInfo(schoolId: string, term: string, session: string): Promise<void>;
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
    page: number;
    pageSize: number;
  }): Promise<{ logs: any[]; total: number }>;

  // Bank Statement Upload & Management
  uploadBankStatement(data: { fileName: string; fileType: string; bankFormat?: string; uploadedBy: string; schoolId?: string; dateRangeStart?: Date; dateRangeEnd?: Date; }): Promise<BankStatement>;
  getBankStatements(schoolId?: string): Promise<BankStatement[]>;
  updateBankStatementCounts(id: string, totalTransactions: number, newTransactions: number, duplicatesSkipped: number): Promise<BankStatement>;

  // Bank Transactions
  createBankTransaction(data: InsertBankTransaction): Promise<BankTransaction>;
  getBankTransactions(filters: { schoolId?: string; status?: string; startDate?: Date; endDate?: Date }): Promise<BankTransaction[]>;
  getBankTransactionsWithAllocations(filters: { schoolId?: string; status?: string }): Promise<BankTransactionWithAllocationSummaries[]>;
  getUnmatchedBankTransactions(schoolId?: string): Promise<BankTransaction[]>;
  updateBankTransactionStatus(id: string, status: string, matchConfidence?: number): Promise<BankTransaction>;
  checkTransactionFingerprint(fingerprint: string): Promise<boolean>;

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



  async createStudent(studentData: InsertStudent): Promise<Student> {
    // Auto-generate student ID if not provided
    if (!studentData.studentId) {
      // Get the school through the class to determine the school number
      const classData = await db
        .select({ schoolId: classes.schoolId })
        .from(classes)
        .where(eq(classes.id, studentData.classId!))
        .limit(1);
      
      if (classData.length === 0) {
        throw new Error('Class not found');
      }
      
      const schoolId = classData[0].schoolId;
      
      // Use the authoritative getSchoolNumber function
      const schoolNumber = await this.getSchoolNumber(schoolId);
      
      // Get existing students for this school to determine next number
      const existingStudents = await db
        .select()
        .from(students)
        .leftJoin(classes, eq(students.classId, classes.id))
        .where(eq(classes.schoolId, schoolId));
      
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
    
    const [student] = await db
      .insert(students)
      .values(studentData)
      .returning();
    return student;
  }

  async updateStudent(studentId: string, updateData: Partial<InsertStudent>): Promise<Student> {
    const [updatedStudent] = await db
      .update(students)
      .set(updateData)
      .where(eq(students.id, studentId))
      .returning();
    
    if (!updatedStudent) {
      throw new Error('Student not found');
    }
    
    return updatedStudent;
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
    // Never delete academic records when a subject is removed from a class.
    // Refuse removal until an admin has reconciled its historical scores.
    const [existingScore] = await db.select({ id: assessments.id }).from(assessments).where(and(
      eq(assessments.classId, classId),
      eq(assessments.subjectId, subjectId),
    )).limit(1);
    if (existingScore) {
      throw new Error("Cannot remove a subject with recorded scores. Existing results must be preserved.");
    }
    await db.delete(classSubjects).where(and(
      eq(classSubjects.classId, classId),
      eq(classSubjects.subjectId, subjectId),
    ));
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
        firstName: users.firstName,
        lastName: users.lastName,
        role: users.role,
        schoolId: users.schoolId,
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
    return await db.select().from(subjects);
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



  async getScoreSubjectRegistration(classId: string, subjectId: string, session: string): Promise<{ isOptional: boolean; studentIds: string[] }> {
    const [cls] = await db.select({ name: classes.name }).from(classes)
      .where(eq(classes.id, classId)).limit(1);
    if (!cls) throw new Error("Class not found");
    if (!(/-SS[23]$/i.test(classId) || /S\.?S\.?S?\.?\s*[23]\b/i.test(cls.name))) {
      return { isOptional: false, studentIds: [] };
    }
    const [rule] = await db.select({ isOptional: classSubjectSessionSettings.isOptional })
      .from(classSubjectSessionSettings).where(and(
        eq(classSubjectSessionSettings.classId, classId),
        eq(classSubjectSessionSettings.subjectId, subjectId),
        eq(classSubjectSessionSettings.session, session),
      )).limit(1);
    if (!rule?.isOptional) return { isOptional: false, studentIds: [] };
    const selections = await db.select({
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

  async createOrUpdateAssessment(assessmentData: InsertAssessment): Promise<Assessment> {
    const [assignedSubject] = await db.select({ id: classSubjects.id }).from(classSubjects)
      .where(and(
        eq(classSubjects.classId, assessmentData.classId),
        eq(classSubjects.subjectId, assessmentData.subjectId),
      )).limit(1);
    if (!assignedSubject) {
      throw new Error("This subject is not assigned to the selected class. Scores were not changed.");
    }
    const eligibility = await this.getScoreSubjectRegistration(
      assessmentData.classId, assessmentData.subjectId, assessmentData.session,
    );
    if (eligibility.isOptional && !eligibility.studentIds.includes(assessmentData.studentId)) {
      throw new Error("Student is not registered for this optional SS2/SS3 subject. Register the student before recording or correcting scores.");
    }
    console.log("[DEBUG] Storage createOrUpdateAssessment called with:", assessmentData);
    console.log("[DEBUG] ClassId specifically:", assessmentData.classId);
    
    // Check if assessment already exists
    const [existing] = await db
      .select()
      .from(assessments)
      .where(
        and(
          eq(assessments.studentId, assessmentData.studentId),
          eq(assessments.subjectId, assessmentData.subjectId),
          eq(assessments.term, assessmentData.term),
          eq(assessments.session, assessmentData.session)
        )
      );

    if (existing) {
      // Preserve the class an existing PAST-SESSION score was filed under.
      // The upsert matches on student+subject+term+session (ignoring class), so without
      // this guard, re-saving after a promotion re-files old-session scores under the
      // student's NEW class and past-session rosters look empty.
      let classIdToStore = assessmentData.classId;
      if (existing.classId && existing.classId !== assessmentData.classId) {
        try {
          // 1) Promotion ledger is the source of truth: if a promotion record for this
          //    student+session says they were promoted FROM the stored class, keep it —
          //    even if the school's session hasn't been advanced yet (promotion happens
          //    at end of Third Term, before the session rolls over).
          const [ledger] = await db
            .select({ id: promotionRecords.id })
            .from(promotionRecords)
            .where(
              and(
                eq(promotionRecords.studentId, existing.studentId),
                eq(promotionRecords.session, existing.session),
                eq(promotionRecords.fromClassId, existing.classId)
              )
            )
            .limit(1);
          if (ledger) {
            classIdToStore = existing.classId;
          } else {
            // 2) Otherwise, still never re-file scores from a PAST session.
            const [cls] = await db
              .select({ schoolId: classes.schoolId })
              .from(classes)
              .where(eq(classes.id, existing.classId));
            const info = await this.getCurrentAcademicInfo(cls?.schoolId);
            if (!info.currentSession || existing.session !== info.currentSession) {
              classIdToStore = existing.classId; // past session: keep original class
            }
          }
        } catch {
          classIdToStore = existing.classId; // safest default: don't move the row
        }
      }

      // MERGE new values with existing values - only update fields that have real values
      // This fixes the bug where editing one field (e.g., CA2) would clear others (CA1, Exam)
      // Zero is a legitimate score; only omitted/null fields keep their existing value.
      const mergedFirstCA = assessmentData.firstCA == null ? existing.firstCA : Number(assessmentData.firstCA);
      const mergedSecondCA = assessmentData.secondCA == null ? existing.secondCA : Number(assessmentData.secondCA);
      const mergedExam = assessmentData.exam == null ? existing.exam : Number(assessmentData.exam);
      if ([mergedFirstCA, mergedSecondCA, mergedExam].some(v => v == null || !Number.isInteger(Number(v))) ||
          Number(mergedFirstCA) < 0 || Number(mergedFirstCA) > 20 ||
          Number(mergedSecondCA) < 0 || Number(mergedSecondCA) > 20 ||
          Number(mergedExam) < 0 || Number(mergedExam) > 60) {
        throw new Error('CA1/CA2 must be 0–20 and exam must be 0–60');
      }
      
      const total = Number(mergedFirstCA || 0) + Number(mergedSecondCA || 0) + Number(mergedExam || 0);
      const grade = calculateGrade(total).grade;

      // Update existing assessment with merged values
      const [updated] = await db
        .update(assessments)
        .set({
          classId: classIdToStore,
          firstCA: mergedFirstCA,
          secondCA: mergedSecondCA,
          exam: mergedExam,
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
      const [assessment] = await db
        .insert(assessments)
        .values({
          ...assessmentData,
          total,
          grade
        })
        .returning();
      return assessment;
    }
  }

  async deleteAssessment(assessmentId: string): Promise<void> {
    await db.delete(assessments).where(eq(assessments.id, assessmentId));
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
    // Also match rows for students whose promotion record for this session says they came
    // FROM this class, even when the assessment row was mis-filed under a different (newer)
    // class id. Keeps historical score loading consistent with the promotion-aware roster.
    // No isActive filter: the caller's roster decides who is displayed (inactive students
    // can be shown in historical views), and extra rows are simply ignored by the client.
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

    return assessmentsData.map(({ assessments: assessment, students: student, users: user, classes: classData }) => ({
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
    session?: string
  ): Promise<TuitionClassAmount[]> {
    // Delete all rows matching this exact scope (term/session pair) so that the
    // incoming payload always represents the full picture for that scope.
    //   - global save (no term, no session) -> delete only (term IS NULL AND session IS NULL)
    //   - scoped save (term & session present) -> delete only (term=? AND session=?)
    await db.delete(tuitionClassAmounts).where(
      and(
        eq(tuitionClassAmounts.feeTypeId, feeTypeId),
        term ? eq(tuitionClassAmounts.term, term) : sql`${tuitionClassAmounts.term} IS NULL`,
        session ? eq(tuitionClassAmounts.session, session) : sql`${tuitionClassAmounts.session} IS NULL`,
      )
    );
    if (amounts.length === 0) return [];
    const rows = amounts.map(a => ({
      feeTypeId,
      classId: a.classId,
      amount: a.amount,
      term: term || null,
      session: session || null,
      studentType: a.studentType ?? null,
    }));
    return await db.insert(tuitionClassAmounts).values(rows as any).returning();
  }

  /**
   * Build a fast per-student tuition resolver from a flat list of
   * tuition_class_amounts rows (fetched once per query).
   * Priority: scoped+typed > scoped+universal > global+typed > global+universal
   */
  private buildTuitionResolver(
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
    const finalAmount = amount || (feeType ? Number(feeType.amount) : 0);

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
    const classStudents = await this.getStudentsByClass(classId);
    
    // Get the fee type to determine amount
    const feeType = await this.getFeeTypeById(feeTypeId);
    if (!feeType) {
      throw new Error('Fee type not found');
    }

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
            amount: feeType.amount,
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
          firstName: users.firstName,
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

  async getStudentPaymentLedger(schoolId: string, classId?: string, term?: string, session?: string): Promise<{
    entries: {
      studentDbId: string;
      studentId: string;
      firstName: string;
      lastName: string;
      className: string;
      classId: string;
      parentWhatsapp: string | null;
      studentType: string;
      totalPaid: number;
      totalAssigned: number;
      tuitionAssigned: number;
      discount: number;
      balance: number;
      paymentCount: number;
      lastPaymentDate: string | null;
    }[];
    meta: {
      hasTuitionFeeType: boolean;
      hasGlobalTuition: boolean;
      hasScopedTuition: boolean;
    };
  }> {
    const paymentConditions = [
      sql`fpr.school_id = ${schoolId}`,
      sql`fpr.status = 'confirmed'`,
    ];
    if (term) paymentConditions.push(sql`fpr.term = ${term}`);
    if (session) paymentConditions.push(sql`fpr.session = ${session}`);

    const studentConditions = [
      sql`u.is_active = true`,
      sql`u.school_id = ${schoolId}`,
    ];
    if (classId) studentConditions.push(sql`s.class_id = ${classId}`);

    const paymentJoinClause = paymentConditions.map(c => c).reduce((a, b) => sql`${a} AND ${b}`);
    const studentWhereClause = studentConditions.map(c => c).reduce((a, b) => sql`${a} AND ${b}`);

    const rows = await db.execute(sql`
      SELECT
        s.id AS "studentDbId",
        s.student_id AS "studentId",
        u.first_name AS "firstName",
        u.last_name AS "lastName",
        c.name AS "className",
        s.class_id AS "classId",
        s.parent_whatsapp AS "parentWhatsapp",
        s.discount AS "discount",
        ${term && session
          ? sql`CASE WHEN s.student_type = 'returning' AND s.student_type_flipped_term = ${term} AND s.student_type_flipped_session = ${session} THEN 'new' ELSE COALESCE(s.student_type, 'returning') END AS "studentType"`
          : sql`COALESCE(s.student_type, 'returning') AS "studentType"`},
        (
          COALESCE((
            SELECT SUM(fpr.amount) FROM fee_payment_records fpr
            WHERE fpr.student_id = s.id AND ${paymentJoinClause}
          ), 0)
          +
          COALESCE((
            SELECT SUM(fpss.amount) FROM fee_payment_student_splits fpss
            JOIN fee_payment_records fpr2 ON fpr2.id = fpss.payment_record_id
            WHERE fpss.student_id = s.id
              AND fpr2.school_id = ${schoolId}
              AND fpr2.status = 'confirmed'
              ${term ? sql`AND fpr2.term = ${term}` : sql``}
              ${session ? sql`AND fpr2.session = ${session}` : sql``}
          ), 0)
        )::numeric AS "totalPaid",
        (
          COALESCE((
            SELECT COUNT(fpr.id) FROM fee_payment_records fpr
            WHERE fpr.student_id = s.id AND ${paymentJoinClause}
          ), 0)
          +
          COALESCE((
            SELECT COUNT(fpss.id) FROM fee_payment_student_splits fpss
            JOIN fee_payment_records fpr2 ON fpr2.id = fpss.payment_record_id
            WHERE fpss.student_id = s.id
              AND fpr2.school_id = ${schoolId}
              AND fpr2.status = 'confirmed'
              ${term ? sql`AND fpr2.term = ${term}` : sql``}
              ${session ? sql`AND fpr2.session = ${session}` : sql``}
          ), 0)
        )::int AS "paymentCount",
        COALESCE(
          GREATEST(
            (SELECT MAX(fpr.payment_date) FROM fee_payment_records fpr
             WHERE fpr.student_id = s.id AND ${paymentJoinClause}),
            (SELECT MAX(fpr2.payment_date) FROM fee_payment_student_splits fpss
             JOIN fee_payment_records fpr2 ON fpr2.id = fpss.payment_record_id
             WHERE fpss.student_id = s.id
               AND fpr2.school_id = ${schoolId}
               AND fpr2.status = 'confirmed'
               ${term ? sql`AND fpr2.term = ${term}` : sql``}
               ${session ? sql`AND fpr2.session = ${session}` : sql``})
          ),
          (SELECT MAX(fpr.payment_date) FROM fee_payment_records fpr
           WHERE fpr.student_id = s.id AND ${paymentJoinClause}),
          (SELECT MAX(fpr2.payment_date) FROM fee_payment_student_splits fpss
           JOIN fee_payment_records fpr2 ON fpr2.id = fpss.payment_record_id
           WHERE fpss.student_id = s.id
             AND fpr2.school_id = ${schoolId}
             AND fpr2.status = 'confirmed'
             ${term ? sql`AND fpr2.term = ${term}` : sql``}
             ${session ? sql`AND fpr2.session = ${session}` : sql``})
        ) AS "lastPaymentDate",
        COALESCE((
          SELECT SUM(sf.amount) FROM student_fees sf
          WHERE sf.student_id = s.id
            ${term ? sql`AND sf.term = ${term}` : sql``}
            ${session ? sql`AND sf.session = ${session}` : sql``}
        ), 0)::numeric AS "sfAssigned"
      FROM students s
      JOIN users u ON s.user_id = u.id
      LEFT JOIN classes c ON s.class_id = c.id
      WHERE ${studentWhereClause}
      GROUP BY s.id, s.student_id, u.first_name, u.last_name, c.name, s.class_id, s.parent_whatsapp, s.discount, s.student_type
      ORDER BY c.name ASC, u.last_name ASC, u.first_name ASC
    `);

    const tuitionFeeRows = await db.execute(sql`
      SELECT ft.id FROM fee_types ft
      WHERE ft.school_id = ${schoolId} AND ft.is_tuition = true AND ft.is_active = true
      LIMIT 1
    `);
    const tuitionFee = ((tuitionFeeRows as any).rows || tuitionFeeRows)[0];

    let hasGlobalTuition = false;
    let hasScopedTuition = false;
    let tuitionResolver: (classId: string, studentType: string | null) => number = () => 0;
    if (tuitionFee) {
      // Resolve per-class tuition: term/session-specific rows override
      // global (NULL term/session) rows. This avoids "—" in the ledger when
      // tuition was set up without a scope but the caller passes term/session.
      const allRows = await this.getTuitionClassAmounts(tuitionFee.id);
      hasGlobalTuition = allRows.some(ta => ta.term === null && ta.session === null);
      hasScopedTuition = !!(term && session && allRows.some(ta => ta.term === term && ta.session === session));
      tuitionResolver = this.buildTuitionResolver(allRows, term, session);
    }

    const entries = (rows.rows || rows).map((r: any) => {
      const totalPaid = Number(r.totalPaid) || 0;
      const sfAssigned = Number(r.sfAssigned) || 0;
      const discount = Number(r.discount) || 0;
      const rawTuitionAssigned = tuitionResolver(r.classId, r.studentType ?? null);
      const tuitionAssigned = Math.max(0, rawTuitionAssigned - discount);
      const totalAssigned = sfAssigned + tuitionAssigned;
      return {
        studentDbId: r.studentDbId,
        studentId: r.studentId,
        firstName: r.firstName,
        lastName: r.lastName,
        className: r.className || '',
        classId: r.classId,
        parentWhatsapp: r.parentWhatsapp ?? null,
        studentType: (r.studentType as string) ?? 'returning',
        discount,
        totalPaid,
        totalAssigned,
        tuitionAssigned,
        balance: Math.max(0, totalAssigned - totalPaid),
        paymentCount: Number(r.paymentCount) || 0,
        lastPaymentDate: r.lastPaymentDate ? new Date(r.lastPaymentDate).toISOString() : null,
      };
    });

    return {
      entries,
      meta: {
        hasTuitionFeeType: !!tuitionFee,
        hasGlobalTuition,
        hasScopedTuition,
      },
    };
  }

  async getStudentTuitionBalances(schoolId: string, term: string, session: string): Promise<{
    studentDbId: string;
    tuitionAssigned: number;
    tuitionPaid: number;
    tuitionPending: number;
    tuitionDue: number;
    effectiveClassId: string | null;
  }[]> {
    // Find the active tuition fee type for the school.
    const tuitionFeeRows = await db.execute(sql`
      SELECT ft.id, ft.name FROM fee_types ft
      WHERE ft.school_id = ${schoolId} AND ft.is_tuition = true AND ft.is_active = true
      LIMIT 1
    `);
    const tuitionFee = ((tuitionFeeRows as any).rows || tuitionFeeRows)[0];
    if (!tuitionFee) return [];

    // Load every rate row so the resolver can apply:
    // scoped+typed > scoped+universal > global+typed > global+universal.
    const allTuitionRows = await this.getTuitionClassAmounts(tuitionFee.id);
    const tuitionResolver = this.buildTuitionResolver(allTuitionRows, term, session);

    // Determine each student's class for the requested historical period.
    // Promotion ledger is authoritative after end-of-session promotion; an
    // assessment row is the fallback for older periods with no promotion row.
    // Only then do we fall back to the student's current class.
    //
    // Return both confirmed tuition and still-recorded (pending verification)
    // tuition. Pending records reserve part of the balance so the popup cannot
    // accidentally record the same outstanding amount twice.
    const paidRows = await db.execute(sql`
      SELECT s.id AS "studentDbId",
             COALESCE(
               (
                 SELECT pr.from_class_id
                 FROM promotion_records pr
                 WHERE pr.student_id = s.id
                   AND pr.school_id = ${schoolId}
                   AND pr.session = ${session}
                 ORDER BY pr.created_at DESC
                 LIMIT 1
               ),
               (
                 SELECT a.class_id
                 FROM assessments a
                 WHERE a.student_id = s.id
                   AND a.term = ${term}
                   AND a.session = ${session}
                 ORDER BY a.updated_at DESC NULLS LAST, a.created_at DESC NULLS LAST
                 LIMIT 1
               ),
               s.class_id
             ) AS "effectiveClassId",
             CASE WHEN s.student_type = 'returning'
                   AND s.student_type_flipped_term = ${term}
                   AND s.student_type_flipped_session = ${session}
                  THEN 'new'
                  ELSE COALESCE(s.student_type, 'returning')
             END AS "studentType",
             s.discount AS "discount",
             (
               COALESCE((
                 SELECT SUM(fpr.amount) FROM fee_payment_records fpr
                 WHERE fpr.student_id = s.id
                   AND fpr.school_id = ${schoolId}
                   AND fpr.status = 'confirmed'
                   AND fpr.term = ${term}
                   AND fpr.session = ${session}
                   AND fpr.purpose = ${tuitionFee.name}
               ), 0)
               +
               COALESCE((
                 SELECT SUM(fpss.amount) FROM fee_payment_student_splits fpss
                 JOIN fee_payment_records fpr2 ON fpr2.id = fpss.payment_record_id
                 WHERE fpss.student_id = s.id
                   AND fpr2.school_id = ${schoolId}
                   AND fpr2.status = 'confirmed'
                   AND fpr2.term = ${term}
                   AND fpr2.session = ${session}
                   AND fpr2.purpose = ${tuitionFee.name}
               ), 0)
             )::numeric AS "tuitionPaid",
             (
               COALESCE((
                 SELECT SUM(fpr.amount) FROM fee_payment_records fpr
                 WHERE fpr.student_id = s.id
                   AND fpr.school_id = ${schoolId}
                   AND fpr.status = 'recorded'
                   AND fpr.term = ${term}
                   AND fpr.session = ${session}
                   AND fpr.purpose = ${tuitionFee.name}
               ), 0)
               +
               COALESCE((
                 SELECT SUM(fpss.amount) FROM fee_payment_student_splits fpss
                 JOIN fee_payment_records fpr2 ON fpr2.id = fpss.payment_record_id
                 WHERE fpss.student_id = s.id
                   AND fpr2.school_id = ${schoolId}
                   AND fpr2.status = 'recorded'
                   AND fpr2.term = ${term}
                   AND fpr2.session = ${session}
                   AND fpr2.purpose = ${tuitionFee.name}
               ), 0)
             )::numeric AS "tuitionPending"
      FROM students s
      JOIN users u ON s.user_id = u.id
      WHERE u.is_active = true AND u.school_id = ${schoolId}
    `);

    return (((paidRows as any).rows || paidRows) as any[]).map((r: any) => {
      const effectiveClassId = r.effectiveClassId || null;
      const rawAssigned = effectiveClassId
        ? tuitionResolver(effectiveClassId, r.studentType ?? null)
        : 0;
      const discount = Number(r.discount) || 0;
      const tuitionAssigned = Math.max(0, rawAssigned - discount);
      const tuitionPaid = Number(r.tuitionPaid) || 0;
      const tuitionPending = Number(r.tuitionPending) || 0;
      return {
        studentDbId: r.studentDbId,
        tuitionAssigned,
        tuitionPaid,
        tuitionPending,
        tuitionDue: Math.max(0, tuitionAssigned - tuitionPaid - tuitionPending),
        effectiveClassId,
      };
    });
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
  ): Promise<Map<string, number>> {
    const schoolFpr = schoolId ? sql`AND fpr.school_id = ${schoolId}` : sql``;
    const termFpr = term ? sql`AND fpr.term = ${term}` : sql``;
    const sessFpr = session ? sql`AND fpr.session = ${session}` : sql``;
    const purposeFpr = purpose ? sql`AND fpr.purpose = ${purpose}` : sql``;
    const schoolFpr2 = schoolId ? sql`AND fpr2.school_id = ${schoolId}` : sql``;
    const termFpr2 = term ? sql`AND fpr2.term = ${term}` : sql``;
    const sessFpr2 = session ? sql`AND fpr2.session = ${session}` : sql``;
    const purposeFpr2 = purpose ? sql`AND fpr2.purpose = ${purpose}` : sql``;

    const rows = await db.execute(sql`
      SELECT student_id AS "studentId",
             COALESCE(SUM(amount), 0)::numeric AS "totalPaid"
      FROM (
        SELECT fpr.student_id, fpr.amount
        FROM fee_payment_records fpr
        WHERE fpr.status = 'confirmed'
          AND fpr.student_id IS NOT NULL
          ${schoolFpr} ${termFpr} ${sessFpr} ${purposeFpr}
        UNION ALL
        SELECT fpss.student_id, fpss.amount
        FROM fee_payment_student_splits fpss
        JOIN fee_payment_records fpr2 ON fpr2.id = fpss.payment_record_id
        WHERE fpr2.status = 'confirmed'
          ${schoolFpr2} ${termFpr2} ${sessFpr2} ${purposeFpr2}
      ) combined
      GROUP BY student_id
    `);
    const out = new Map<string, number>();
    for (const r of (((rows as any).rows ?? rows) as any[])) {
      out.set(r.studentId, Number(r.totalPaid || 0));
    }
    return out;
  }

  async getPaymentBroadsheet(schoolId: string, term: string, session: string): Promise<{
    classes: Array<{
      classId: string;
      className: string;
      students: Array<{
        studentId: string;
        firstName: string;
        lastName: string;
        sowaId: string;
        totalAssigned: number;
        totalPaid: number;
        balance: number;
        status: 'paid' | 'partial' | 'unpaid';
      }>;
      classTotals: { totalAssigned: number; totalPaid: number; balance: number };
    }>;
    grandTotal: { totalAssigned: number; totalPaid: number; balance: number };
  }> {
    const studentsRows = await db.execute(sql`
      SELECT s.id, s.student_id AS "sowaId", s.class_id AS "classId",
             u.first_name AS "firstName", u.last_name AS "lastName",
             c.name AS "className", s.discount AS "discount",
             CASE WHEN s.student_type = 'returning'
                   AND s.student_type_flipped_term = ${term}
                   AND s.student_type_flipped_session = ${session}
                  THEN 'new'
                  ELSE COALESCE(s.student_type, 'returning')
             END AS "studentType"
      FROM students s
      JOIN users u ON s.user_id = u.id
      LEFT JOIN classes c ON s.class_id = c.id
      WHERE u.is_active = true AND u.school_id = ${schoolId}
      ORDER BY c.name ASC, u.last_name ASC, u.first_name ASC
    `);

    const feesRows = await db.execute(sql`
      SELECT sf.student_id AS "studentId", COALESCE(SUM(sf.amount), 0)::numeric AS "totalAssigned"
      FROM student_fees sf
      JOIN students s ON sf.student_id = s.id
      JOIN users u ON s.user_id = u.id
      WHERE u.school_id = ${schoolId} AND sf.term = ${term} AND sf.session = ${session}
      GROUP BY sf.student_id
    `);

    // Per-student paid totals — same UNION used everywhere tuition collection
    // is computed (see getConfirmedPaymentTotalsByStudent).
    const paymentsMapShared = await this.getConfirmedPaymentTotalsByStudent(schoolId, term, session);
    const paymentsRows = { rows: Array.from(paymentsMapShared, ([studentId, totalPaid]) => ({ studentId, totalPaid })) };

    const tuitionFeeRows = await db.execute(sql`
      SELECT ft.id, ft.name FROM fee_types ft
      WHERE ft.school_id = ${schoolId} AND ft.is_tuition = true AND ft.is_active = true
      LIMIT 1
    `);
    const tuitionFee = ((tuitionFeeRows as any).rows || tuitionFeeRows)[0];

    let broadsheetTuitionResolver: (classId: string, studentType: string | null) => number = () => 0;
    if (tuitionFee) {
      const allRows = await this.getTuitionClassAmounts(tuitionFee.id);
      broadsheetTuitionResolver = this.buildTuitionResolver(allRows, term, session);
    }

    const allStudents = ((studentsRows as any).rows || studentsRows) as any[];
    const feesMap = new Map(((feesRows as any).rows || feesRows).map((r: any) => [r.studentId, Number(r.totalAssigned)]));
    const paymentsMap = new Map(((paymentsRows as any).rows || paymentsRows).map((r: any) => [r.studentId, Number(r.totalPaid)]));

    const classGroupMap = new Map<string, { classId: string; className: string; students: any[] }>();

    for (const s of allStudents) {
      if (!classGroupMap.has(s.classId)) {
        classGroupMap.set(s.classId, { classId: s.classId, className: s.className || s.classId, students: [] });
      }
      const sfAssigned = feesMap.get(s.id) || 0;
      const discount = Number(s.discount) || 0;
      const tuitionAssigned = Math.max(0, broadsheetTuitionResolver(s.classId, s.studentType ?? null) - discount);
      const totalAssigned = sfAssigned + tuitionAssigned;
      const totalPaid = paymentsMap.get(s.id) || 0;
      const balance = totalAssigned - totalPaid;
      let status: 'paid' | 'partial' | 'unpaid' = 'unpaid';
      if (totalAssigned > 0 && balance <= 0) status = 'paid';
      else if (totalPaid > 0) status = 'partial';

      classGroupMap.get(s.classId)!.students.push({
        studentId: s.id,
        firstName: s.firstName,
        lastName: s.lastName,
        sowaId: s.sowaId,
        totalAssigned,
        totalPaid,
        balance: Math.max(0, balance),
        status,
      });
    }

    const classesArr = Array.from(classGroupMap.values()).map(cls => ({
      ...cls,
      classTotals: {
        totalAssigned: cls.students.reduce((sum: number, st: any) => sum + st.totalAssigned, 0),
        totalPaid: cls.students.reduce((sum: number, st: any) => sum + st.totalPaid, 0),
        balance: cls.students.reduce((sum: number, st: any) => sum + st.balance, 0),
      },
    }));

    const grandTotal = {
      totalAssigned: classesArr.reduce((sum, c) => sum + c.classTotals.totalAssigned, 0),
      totalPaid: classesArr.reduce((sum, c) => sum + c.classTotals.totalPaid, 0),
      balance: classesArr.reduce((sum, c) => sum + c.classTotals.balance, 0),
    };

    return { classes: classesArr, grandTotal };
  }

  async getFinancialSummary(schoolId?: string, term?: string, session?: string): Promise<{
    totalFees: number;
    totalPaid: number;
    totalPending: number;
    totalOverdue: number;
    totalRevenue: number;
    actualTuitionCollected: number;
    totalOutstanding: number;
    collectionRate: number;
    studentsOwing: number;
    totalPosFees: number;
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

    const activeStudentsRows = await db.execute(sql`
      SELECT s.id, s.class_id AS "classId", s.discount AS "discount",
             ${term && session
               ? sql`CASE WHEN s.student_type = 'returning' AND s.student_type_flipped_term = ${term} AND s.student_type_flipped_session = ${session} THEN 'new' ELSE COALESCE(s.student_type, 'returning') END`
               : sql`COALESCE(s.student_type, 'returning')`} AS "studentType"
      FROM students s
      JOIN users u ON s.user_id = u.id
      WHERE u.is_active = true
        ${schoolId ? sql`AND u.school_id = ${schoolId}` : sql``}
    `);
    const allActiveStudents = ((activeStudentsRows as any).rows || activeStudentsRows) as { id: string; classId: string; discount: string | number | null; studentType: string | null }[];

    const tuitionFeeConditions: any[] = [eq(feeTypes.isTuition, true), eq(feeTypes.isActive, true)];
    if (schoolId) tuitionFeeConditions.push(eq(feeTypes.schoolId, schoolId));
    const [tuitionFeeType] = await db.select().from(feeTypes).where(and(...tuitionFeeConditions)).limit(1);

    let totalTuitionOwed = 0;
    let tuitionPaid = 0;
    let studentsOwing = 0;

    let actualTuitionCollected = 0;

    // Per-type breakdown (new vs returning students)
    const typeBreakdown = {
      new:       { totalFees: 0, actualCollected: 0, studentsOwing: 0 },
      returning: { totalFees: 0, actualCollected: 0, studentsOwing: 0 },
    };

    if (tuitionFeeType) {
      // Always load ALL rows (global + every scoped set) so the resolver can
      // apply the correct priority fallback: scoped+typed > scoped+universal >
      // global+typed > global+universal. Fetching only scoped rows would prevent
      // the global fallback from firing for classes/types not in that scope.
      const tuitionAmounts = await this.getTuitionClassAmounts(tuitionFeeType.id);
      const summaryResolver = this.buildTuitionResolver(tuitionAmounts, term, session);

      // Track both owed amount and student type so we can break down by type later.
      const studentOwedMap = new Map<string, number>();
      const studentTypeMap = new Map<string, 'new' | 'returning'>();
      for (const student of allActiveStudents) {
        const classAmount = student.classId ? summaryResolver(student.classId, student.studentType ?? null) : 0;
        if (classAmount > 0) {
          const discount = Number(student.discount) || 0;
          const owed = Math.max(0, classAmount - discount);
          studentOwedMap.set(student.id, owed);
          totalTuitionOwed += owed;
          const typeKey: 'new' | 'returning' = student.studentType === 'new' ? 'new' : 'returning';
          studentTypeMap.set(student.id, typeKey);
          typeBreakdown[typeKey].totalFees += owed;
        }
      }

      // Per-student paid TUITION totals. Same UNION as the Payment Broadsheet
      // (records + multi-student splits) but filtered to the tuition fee
      // purpose. Tuition payments can never exceed what's owed (any excess on
      // the tuition column is recorded as miscellaneous instead), so this
      // gives the exact tuition collected without double-counting other fees.
      const studentPaidMap = await this.getConfirmedPaymentTotalsByStudent(
        schoolId, term, session, tuitionFeeType.name,
      );

      // tuitionPaid: raw sum of all confirmed tuition payments (uncapped).
      tuitionPaid = Array.from(studentPaidMap.values()).reduce((s, v) => s + v, 0);

      // actualTuitionCollected: per-student capped at what they actually owe —
      // overpayments do NOT inflate collection; partial payments DO count
      // toward the rate and outstanding.
      // studentsOwing: every active student whose owed > paid (partial payers
      // included), only counting students who actually have a tuition assigned.
      let owingCount = 0;
      for (const [studentId, owed] of studentOwedMap) {
        const paid = studentPaidMap.get(studentId) || 0;
        const capped = Math.min(paid, owed);
        actualTuitionCollected += capped;
        if (paid < owed) owingCount += 1;
        // Per-type accumulation
        const typeKey = studentTypeMap.get(studentId) ?? 'returning';
        typeBreakdown[typeKey].actualCollected += capped;
        if (paid < owed) typeBreakdown[typeKey].studentsOwing += 1;
      }
      studentsOwing = owingCount;
    } else {
      studentsOwing = 0;
    }

    const totalOutstanding = Math.max(0, totalTuitionOwed - actualTuitionCollected);
    const collectionRate = totalTuitionOwed > 0
      ? Math.round((actualTuitionCollected / totalTuitionOwed) * 100)
      : 0;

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

    return {
      totalFees: totalTuitionOwed,
      totalPaid: tuitionPaid,
      totalPending: 0,
      totalOverdue: 0,
      totalRevenue,
      actualTuitionCollected,
      totalOutstanding,
      collectionRate,
      studentsOwing,
      totalPosFees,
      typeBreakdown,
    };
  }

  async getTuitionCollectionByClass(schoolId: string, term?: string, session?: string): Promise<Array<{
    classId: string;
    className: string;
    activeStudentCount: number;
    expectedTuition: number;
    tuitionCollected: number;
    collectionRate: number | null;
  }>> {
    // All classes for the school (so empty classes still appear).
    const schoolClasses = await db
      .select({ id: classes.id, name: classes.name })
      .from(classes)
      .where(eq(classes.schoolId, schoolId));

    // Active students in the school — include effective student_type and discount so we
    // can resolve the correct per-type tuition rate for each student.
    // Effective type: if the student was flipped to 'returning' during THIS term/session,
    // treat them as 'new' for this term's calculations to avoid retroactive rate changes.
    const activeStudentsRows = await db.execute(sql`
      SELECT s.id, s.class_id AS "classId",
             ${term && session
               ? sql`CASE WHEN s.student_type = 'returning' AND s.student_type_flipped_term = ${term} AND s.student_type_flipped_session = ${session} THEN 'new' ELSE COALESCE(s.student_type, 'returning') END`
               : sql`COALESCE(s.student_type, 'returning')`} AS "studentType",
             s.discount AS "discount"
      FROM students s
      JOIN users u ON s.user_id = u.id
      WHERE u.is_active = true
        AND u.school_id = ${schoolId}
    `);
    const allActiveStudents = ((activeStudentsRows as any).rows || activeStudentsRows) as {
      id: string; classId: string; studentType: string | null; discount: string | number | null;
    }[];

    // Active tuition fee type for this school.
    const tuitionFeeConditions: any[] = [
      eq(feeTypes.isTuition, true),
      eq(feeTypes.isActive, true),
      eq(feeTypes.schoolId, schoolId),
    ];
    const [tuitionFeeType] = await db.select().from(feeTypes).where(and(...tuitionFeeConditions)).limit(1);

    // Build a typed resolver from ALL rows (global + scoped) so the priority
    // fallback (scoped+typed > scoped+universal > global+typed > global+universal)
    // works correctly for every student type / class combination.
    let tuitionResolver: (classId: string, studentType: string | null) => number = () => 0;
    if (tuitionFeeType) {
      const tuitionAmounts = await this.getTuitionClassAmounts(tuitionFeeType.id);
      tuitionResolver = this.buildTuitionResolver(tuitionAmounts, term, session);
    }

    // Per-student paid TUITION totals. Same UNION the Payment Broadsheet uses
    // (records + splits) but scoped to the tuition fee purpose so the popup
    // shows real tuition collected per class — excess on tuition is impossible
    // (it's auto-routed to miscellaneous), so no cap is needed beyond the
    // safety min(paid, owed) below.
    const studentPaidMap = tuitionFeeType
      ? await this.getConfirmedPaymentTotalsByStudent(
          schoolId, term, session, tuitionFeeType.name,
        )
      : new Map<string, number>();

    // Aggregate per class.
    const perClass = new Map<string, { activeStudentCount: number; expectedTuition: number; tuitionCollected: number }>();
    for (const cls of schoolClasses) {
      perClass.set(cls.id, { activeStudentCount: 0, expectedTuition: 0, tuitionCollected: 0 });
    }
    for (const student of allActiveStudents) {
      if (!student.classId) continue;
      const bucket = perClass.get(student.classId);
      if (!bucket) continue;
      bucket.activeStudentCount += 1;
      const rawOwed = tuitionResolver(student.classId, student.studentType ?? null);
      const discount = Number(student.discount) || 0;
      const owed = Math.max(0, rawOwed - discount);
      const paid = studentPaidMap.get(student.id) || 0;
      bucket.expectedTuition += owed;
      bucket.tuitionCollected += Math.min(paid, owed);
    }

    return schoolClasses.map(cls => {
      const b = perClass.get(cls.id)!;
      const rate = b.expectedTuition > 0
        ? Math.round((b.tuitionCollected / b.expectedTuition) * 100)
        : null;
      return {
        classId: cls.id,
        className: cls.name,
        activeStudentCount: b.activeStudentCount,
        expectedTuition: b.expectedTuition,
        tuitionCollected: b.tuitionCollected,
        collectionRate: rate,
      };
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

  // Manual class movement is deliberately separate from end-of-session promotion.
  // It verifies the complete selection before changing anything, so a stale tab or
  // manipulated request cannot move students from another class or school.
  async moveStudentsToClass(currentClassId: string, nextClassId: string, studentIds: string[]): Promise<{ schoolId: string; movedStudentIds: string[] }> {
    const uniqueStudentIds = [...new Set(studentIds.filter((id): id is string => typeof id === 'string' && id.length > 0))];
    if (uniqueStudentIds.length === 0) {
      throw new Error('Select at least one student to move');
    }
    if (!currentClassId || !nextClassId || currentClassId === nextClassId) {
      throw new Error('Choose a different destination class');
    }

    return db.transaction(async (tx) => {
      const [sourceClass] = await tx
        .select({ id: classes.id, schoolId: classes.schoolId })
        .from(classes)
        .where(eq(classes.id, currentClassId));
      const [targetClass] = await tx
        .select({ id: classes.id, schoolId: classes.schoolId })
        .from(classes)
        .where(eq(classes.id, nextClassId));

      if (!sourceClass || !targetClass) {
        throw new Error('The source or destination class no longer exists');
      }
      if (!sourceClass.schoolId || sourceClass.schoolId !== targetClass.schoolId) {
        throw new Error('Students can only be moved within the same school branch');
      }

      const selectedStudents = await tx
        .select({ id: students.id })
        .from(students)
        .where(and(
          inArray(students.id, uniqueStudentIds),
          eq(students.classId, currentClassId)
        ));

      if (selectedStudents.length !== uniqueStudentIds.length) {
        throw new Error('Some selected students are no longer in the source class. Refresh the list and try again.');
      }

      await tx
        .update(students)
        .set({ classId: nextClassId, updatedAt: new Date() })
        .where(inArray(students.id, uniqueStudentIds));

      return { schoolId: sourceClass.schoolId, movedStudentIds: uniqueStudentIds };
    });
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

  async executeBulkPromotion(args: { schoolId: string; session: string; term?: string; promotedBy?: string; promotions: { currentClassId: string; nextClassId: string; studentIds: string[] }[] }): Promise<{ totalPromoted: number; totalGraduated: number }> {
    const { schoolId, session, term, promotedBy, promotions } = args;
    let totalPromoted = 0;
    let totalGraduated = 0;

    await db.transaction(async (tx) => {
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
        .select({ id: students.id, classId: students.classId })
        .from(students)
        .where(inArray(students.id, allStudentIds));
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

  async markStudentsAsWithdrawn(studentIds: string[], session?: string, term?: string): Promise<void> {
    const targetStudents = await db
      .select({ userId: students.userId })
      .from(students)
      .where(inArray(students.id, studentIds));

    await db
      .update(students)
      .set({
        status: 'withdrawn',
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

  async rollbackStudentClasses(moves: { studentId: string; targetClassId: string }[]): Promise<number> {
    if (moves.length === 0) return 0;

    const studentIds = moves.map(m => m.studentId);

    // Fetch user IDs so we can reactivate deactivated (graduated) users
    const studentUsers = await db
      .select({ id: students.id, userId: students.userId })
      .from(students)
      .where(inArray(students.id, studentIds));

    const userIdByStudentId = new Map<string, string>();
    for (const s of studentUsers) {
      if (s.userId) userIdByStudentId.set(s.id, s.userId);
    }

    // Update each student
    for (const move of moves) {
      await db.update(students).set({
        classId: move.targetClassId,
        status: 'active',
        statusSession: null,
        statusTerm: null,
        updatedAt: new Date(),
      }).where(eq(students.id, move.studentId));
    }

    // Reactivate user accounts (graduated students have isActive=false on their user)
    const userIds = [...new Set(moves.map(m => userIdByStudentId.get(m.studentId)).filter(Boolean))] as string[];
    if (userIds.length > 0) {
      await db.update(users).set({ isActive: true }).where(inArray(users.id, userIds));
    }

    return moves.length;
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

  async getCurrentAcademicInfo(schoolId?: string): Promise<{
    currentSession: string | null;
    currentTerm: string | null;
  }> {
    try {
      // If schoolId provided, use that school's own term/session
      if (schoolId) {
        const [school] = await db
          .select({ currentTerm: schools.currentTerm, currentSession: schools.currentSession })
          .from(schools)
          .where(eq(schools.id, schoolId));
        if (school?.currentTerm && school?.currentSession) {
          return { currentSession: school.currentSession, currentTerm: school.currentTerm };
        }
      }

      // Fall back to global active flags
      const [activeSession] = await db
        .select()
        .from(academicSessions)
        .where(eq(academicSessions.isActive, true));

      const [activeTerm] = await db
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

  async advanceAcademicTermForSchool(schoolId: string): Promise<{ newTerm: string; newSession: string }> {
    try {
      const currentInfo = await this.getCurrentAcademicInfo(schoolId);
      const currentTerm = currentInfo.currentTerm;
      const currentSession = currentInfo.currentSession;

      if (!currentTerm || !currentSession) {
        throw new Error("No active term or session found for this school");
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
      const existingSession = await db
        .select()
        .from(academicSessions)
        .where(eq(academicSessions.sessionYear, newSession))
        .limit(1);

      if (existingSession.length === 0) {
        await db.insert(academicSessions).values({
          sessionYear: newSession,
          startDate: new Date(),
          endDate: new Date(new Date().getFullYear() + 1, 7, 31),
          isActive: false
        });
      }

      // Ensure the term record exists in academic_terms for that session
      const [session] = await db
        .select()
        .from(academicSessions)
        .where(eq(academicSessions.sessionYear, newSession));

      const existingTerm = await db
        .select()
        .from(academicTerms)
        .where(and(eq(academicTerms.sessionId, session.id), eq(academicTerms.termName, newTerm)))
        .limit(1);

      if (existingTerm.length === 0) {
        await db.insert(academicTerms).values({
          sessionId: session.id,
          termName: newTerm,
          startDate: new Date(),
          endDate: new Date(new Date().getTime() + 90 * 24 * 60 * 60 * 1000),
          isActive: false
        });
      }

      // Update ONLY this school's current term/session
      await db
        .update(schools)
        .set({ currentTerm: newTerm, currentSession: newSession, updatedAt: new Date() })
        .where(eq(schools.id, schoolId));

      return { newTerm, newSession };
    } catch (error) {
      console.error("Error advancing academic term for school:", error);
      throw error;
    }
  }

  // Directly set a school's current term and session
  async setSchoolAcademicInfo(schoolId: string, term: string, session: string): Promise<void> {
    await db
      .update(schools)
      .set({ currentTerm: term, currentSession: session, updatedAt: new Date() })
      .where(eq(schools.id, schoolId));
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
          firstName: users.firstName,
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

  async upsertAttendance(attendanceData: InsertAttendance): Promise<Attendance> {
    const existing = await db.select().from(attendance)
      .where(and(
        eq(attendance.studentId, attendanceData.studentId),
        eq(attendance.term, attendanceData.term),
        eq(attendance.session, attendanceData.session)
      ))
      .limit(1);

    if (existing.length > 0) {
      const [updated] = await db.update(attendance)
        .set({
          totalDays: attendanceData.totalDays,
          presentDays: attendanceData.presentDays,
          absentDays: attendanceData.absentDays,
          updatedAt: new Date()
        })
        .where(eq(attendance.id, existing[0].id))
        .returning();
      return updated;
    } else {
      const [created] = await db.insert(attendance).values(attendanceData).returning();
      return created;
    }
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

  async createGeneratedReportCard(reportCardData: InsertGeneratedReportCard): Promise<GeneratedReportCard> {
    // Re-generation refreshes the one current report; older legacy duplicates
    // are kept inactive for audit. A partial unique index prevents concurrent
    // requests from inserting two current rows.
    const [existing] = await db.select().from(generatedReportCards).where(and(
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
    const [created] = await db.insert(generatedReportCards).values({
      ...reportCardData, isCurrent: true,
    }).returning();
    return created;
  }

  async deleteGeneratedReportCard(reportCardId: string): Promise<void> {
    const [archived] = await db.select({ id: reportCardVersions.id })
      .from(reportCardVersions).where(eq(reportCardVersions.reportCardId, reportCardId)).limit(1);
    if (archived) throw new Error("An issued report cannot be deleted. Issue a correction instead.");
    await db.delete(generatedReportCards).where(eq(generatedReportCards.id, reportCardId));
  }

  async clearGeneratedReportCards(opts: { schoolId: string; classId?: string; term?: string; session?: string }): Promise<number> {
    const { schoolId, classId, term, session } = opts;

    // Build the set of class IDs that belong to this school
    const schoolClasses = await db.select({ id: classes.id }).from(classes).where(eq(classes.schoolId, schoolId));
    const schoolClassIds = schoolClasses.map((c) => c.id);
    if (schoolClassIds.length === 0) return 0;

    // Scope to a specific class if provided, otherwise all school classes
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
    const deleted = await db.delete(generatedReportCards).where(and(...conditions)).returning({ id: generatedReportCards.id });
    return deleted.length;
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

    const assignedSubjects = classSubjectsQuery.map(cs => cs.subject).filter(Boolean) as Subject[];

    // Get all assessments for this student in this term/session
    const studentAssessments = await db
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
          ...(/^(PG|N[123]|KG[123])$/.test(commentClassCode) &&
            (!selectedComments?.principalCommentId ||
              !validateReportCommentId(selectedComments.principalCommentId, commentClassCode, "principal"))
            ? ["Principal's developmental remark"] : []),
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

    const assignedSubjects = classSubjectsQuery.map(cs => cs.subject).filter(Boolean) as Subject[];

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

    let classStudents: { id: string; firstName: string | null; lastName: string | null }[];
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
            .select({ id: students.id, firstName: users.firstName, lastName: users.lastName })
            .from(students)
            .leftJoin(users, eq(students.userId, users.id))
            .where(inArray(students.id, historicalIds))
        : [];
    } else {
      classStudents = await db
        .select({ id: students.id, firstName: users.firstName, lastName: users.lastName })
        .from(students)
        .leftJoin(users, eq(students.userId, users.id))
        .where(and(eq(students.classId, classId), eq(users.isActive, true)));
    }

    if (classStudents.length === 0) {
      return { results: {}, summary: { total: 0, ready: 0, partial: 0, incomplete: 0 } };
    }

    const studentIds = classStudents.map(s => s.id);

    const allAssessments = await db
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
            ...(/^(PG|N[123]|KG[123])$/.test(commentClassCode) &&
              (!selectedComments?.principalCommentId ||
                !validateReportCommentId(selectedComments.principalCommentId, commentClassCode, "principal"))
              ? ["Principal's developmental remark"] : []),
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
            .select({ id: students.id, firstName: users.firstName, lastName: users.lastName })
            .from(students)
            .leftJoin(users, eq(students.userId, users.id))
            .where(inArray(students.id, validatedIds))
        : [];

      const studentNameMap = new Map(classStudents.map(s => [s.id, `${s.firstName} ${s.lastName}`]));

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
  async getSchoolNumber(schoolId: string): Promise<string> {
    // Get school info and extract number from name or use a default pattern
    const school = await db.select().from(schools).where(eq(schools.id, schoolId)).limit(1);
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
    // Roster for a historical class+term+session. Two sources, merged:
    // 1. Assessment-derived: students with assessment rows filed under this class+term+session.
    // 2. Promotion-ledger-derived: students whose promotion record for this session says they
    //    came FROM this class. This covers rows that were mis-filed under the student's NEW
    //    (post-promotion) class — without it, the true historical class looks empty.
    // Additionally, students whose promotion record for this session shows they belonged to a
    // DIFFERENT class are excluded, so mis-filed rows stop surfacing under the wrong class.
    // No payment fallback — avoids polluting the scores roster with unrelated students.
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
          eq(promotionRecords.fromClassId, classId)
        )
      );

    const includeIds = new Set<string>([
      ...distinctRows.map(r => r.studentId),
      ...promoFromThisClass.map(r => r.studentId),
    ]);
    if (includeIds.size === 0) return [];

    // Exclude students whose promotion record(s) for this session never mention this class
    // as their from-class — they were somewhere else that session (rows mis-filed here).
    const promoForCandidates = await db
      .select({ studentId: promotionRecords.studentId, fromClassId: promotionRecords.fromClassId })
      .from(promotionRecords)
      .where(
        and(
          eq(promotionRecords.session, session),
          inArray(promotionRecords.studentId, Array.from(includeIds))
        )
      );
    const fromClassesByStudent = new Map<string, Set<string>>();
    for (const p of promoForCandidates) {
      if (!fromClassesByStudent.has(p.studentId)) fromClassesByStudent.set(p.studentId, new Set());
      fromClassesByStudent.get(p.studentId)!.add(p.fromClassId);
    }
    for (const [studentId, fromClasses] of Array.from(fromClassesByStudent.entries())) {
      if (!fromClasses.has(classId)) includeIds.delete(studentId);
    }
    if (includeIds.size === 0) return [];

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
    // Finance uses the same promotion-aware historical roster as scores whenever
    // academic history exists. This is important after promotion: returning a
    // student's CURRENT class here makes past-session fee lookups use the wrong rate.
    const historicalRoster = await this.getStudentsByClassTermSession(classId, term, session);
    if (historicalRoster.length > 0) return historicalRoster;

    // Finance-only class fallback: there may be no assessments at all. Include
    // students with either a direct payment record or a multi-student split in
    // the selected period, scoped to students whose current class is this class.
    // (Without academic/promotion history, current class is the only available
    // membership signal.)
    const payerRows = await db.execute(sql`
      SELECT DISTINCT p.student_id AS "studentId"
      FROM (
        SELECT fpr.student_id
        FROM fee_payment_records fpr
        WHERE fpr.student_id IS NOT NULL
          AND fpr.term = ${term}
          AND fpr.session = ${session}
        UNION
        SELECT fpss.student_id
        FROM fee_payment_student_splits fpss
        JOIN fee_payment_records fpr2 ON fpr2.id = fpss.payment_record_id
        WHERE fpr2.term = ${term}
          AND fpr2.session = ${session}
      ) p
      JOIN students s ON s.id = p.student_id
      WHERE s.class_id = ${classId}
    `);
    const ids = (((payerRows as any).rows ?? payerRows) as any[])
      .map((r: any) => r.studentId)
      .filter(Boolean) as string[];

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

  async createOrUpdateNonAcademicRating(ratingData: InsertNonAcademicRating): Promise<NonAcademicRating> {
    // Check if rating already exists
    const existing = await db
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
      const [updated] = await db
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
      const [created] = await db
        .insert(nonAcademicRatings)
        .values(ratingData)
        .returning();
      return created;
    }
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

  async getAllNews(): Promise<(News & { author: Omit<User, 'password' | 'passwordUpdatedAt'> })[]> {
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
          firstName: users.firstName,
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
          firstName: users.firstName,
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
    await db
      .delete(publishedScores)
      .where(
        and(
          eq(publishedScores.classId, classId),
          eq(publishedScores.term, term),
          eq(publishedScores.session, session)
        )
      );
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
        fpr2.purpose AS "purpose",
        fpr2.payment_method AS "paymentMethod",
        fpr2.reference AS "reference",
        fpr2.status AS "status",
        fpr2.payment_date AS "paymentDate",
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
          createdAt: feePaymentStudentSplits.createdAt,
          studentDbId: students.id,
          studentDisplayId: students.studentId,
          firstName: users.firstName,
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
          createdAt: r.createdAt,
          student: r.studentDbId && r.studentDisplayId
            ? {
                id: r.studentDbId,
                studentId: r.studentDisplayId,
                user: { firstName: r.firstName ?? '', lastName: r.lastName ?? '' },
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
        await db.execute(sql`
          UPDATE students
          SET student_type = 'returning',
              student_type_flipped_term    = ${confirmedRecord.term ?? null},
              student_type_flipped_session = ${confirmedRecord.session ?? null},
              updated_at = NOW()
          WHERE id = ANY(${Array.from(studentIds)})
            AND student_type = 'new'
        `);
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
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ count: total }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(paymentAuditLogs)
      .where(where);

    const rows = await db
      .select({
        log: paymentAuditLogs,
        userFirstName: users.firstName,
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
      createdAt: r.log.createdAt,
    }));

    return { logs, total };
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
        userFirstName: users.firstName,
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
                firstName: r.userFirstName ?? '',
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
          studentDbId: students.id,
          studentDisplayId: students.studentId,
          firstName: users.firstName,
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
          user: {
            firstName: r.firstName ?? '',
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

  // ---- School Bank Accounts (masked account -> school routing for SMS) ----

  async getSchoolBankAccounts(): Promise<SchoolBankAccount[]> {
    return await db
      .select()
      .from(schoolBankAccounts)
      .orderBy(asc(schoolBankAccounts.bankName), asc(schoolBankAccounts.maskedAccountNumber));
  }

  async getSchoolBankAccountByMasked(maskedAccountNumber: string): Promise<SchoolBankAccount | undefined> {
    const [row] = await db
      .select()
      .from(schoolBankAccounts)
      .where(eq(schoolBankAccounts.maskedAccountNumber, maskedAccountNumber.trim()))
      .limit(1);
    return row;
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
    // Atomically claim the request only if it is still pending, preventing
    // concurrent reviewers from double-applying or overwriting a decision.
    const updateResult = await db.execute(sql`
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
    if (data.action === 'approved' && data.studentUserId) {
      await db.execute(sql`
        UPDATE users
        SET first_name  = ${data.newFirstName ?? null},
            last_name   = ${data.newLastName ?? null},
            middle_name = ${data.newMiddleName ?? null},
            updated_at  = NOW()
        WHERE id = ${data.studentUserId}
      `);
    }
    return updatedRows[0];
  }
}

export const storage = new DatabaseStorage();
