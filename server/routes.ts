import { AcademicPeriodLocked, assertAcademicWrite, assertRegistrationWrite, schoolPeriod } from "./academic-period-access";
import { availableReports, changeReportAccess, isReportHidden, reportAccessRequest } from "./student-report-access";
import { REPORT_CONTACT_SETTING_KEY, readReportContact, reportContactSchema } from "@shared/report-contact";
import { MAX_SERVER_REPORT_PDF_PAGES } from "@shared/server-report-pdf";
import { loadDraftPdfSnapshots, loadOfficialPdfSnapshots } from "./report-pdf-data";
import { acquireReportPdfSlot, renderServerReportPdf } from "./report-batch-pdf";
import { findReportChromium, reportChromiumIdentity, ServerPdfUnavailable } from "./report-pdf-chromium";
import { UnsupportedReportAssetError } from "./report-pdf-assets";
import { isSectionReportTemplates, readSectionReportTemplates, SECTION_REPORT_TEMPLATE_KEY, reportTemplateId } from "@shared/report-templates";
import { teacherClassIds, selectTeacherClassId, validateTeacherClassAssignment as validateAssignment } from "../shared/teacher-class-assignment";
import { loadPreservedSubjectReport } from "./report-subject-history";
import { registerSubjectManagementRoutes } from "./subject-management-routes";
import { summarizeTuition, summarizeTuitionByClass } from "../shared/tuition-summary";
import { correctPaymentPurpose, previewPurposeCorrection, PurposeCorrectionError } from './payment-purpose-correction';
import { deactivateStudents } from './student-deactivation';
import { parseTuitionRateUpdate } from './tuition-rate-updates';
import { loadFinancePeriods } from './finance-history';
import { historyContextSchema, promoteWithHistory, studentImportKey, StudentHistoryError, type HistoryContext } from './student-history';
import { GeneralSchoolAnalytics } from './general-school-analytics';
import { registerAnalyticsRoutes } from './analytics-routes';
import { studentStatusEvents, studentPopulationSnapshots } from '@shared/schema';
import { formatStudentName } from "../shared/student-name";
import { SCORE_FIELDS, isRecordedScore, completionPercent } from "../shared/score-completion";
import { progressCount, countRecordedStudents, validRecordedAttendance, validRecordedRating, type AssessmentProgressReport } from "../shared/assessment-progress";
import { issueStudentReceipts, ReceiptError } from "./payment-receipts";
import { recordPaymentBatch, PaymentBatchError } from "./payment-batch";
import { toPaymentCents } from "../shared/payment-input";
import { getLedgerPayments } from "./ledger-payments";
import { firstPaymentStudents, inConfirmationRange } from "@shared/ledger-payments";
import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage, AttendanceTotalConflict } from "./storage";
import { attendanceTotalKey, readAttendanceTotal, validAttendancePeriod, validTotalSchoolDays } from "../shared/attendance-total";
import { nextTermDateKey, readNextTermDate, validNextTermDate } from "../shared/next-term-date";
import { emailService } from "./email";
import multer from "multer";
import * as XLSX from "xlsx";
import path from "path";
import express from "express";
import { extractTextFromPDF, parseTransactions, parseExcelTransactions, generateFingerprint, detectBankFormat, ParsedTransaction } from "./pdf-parser";
import { parseBankAlertSms } from "./sms-parser";
import { getLastPollStatus } from "./email-ingest";
import {
  ObjectStorageService,
  ObjectNotFoundError,
} from "./objectStorage";
import { ObjectPermission } from "./objectAcl";
import { 
  loginSchema, 
  insertUserSchema, 
  insertClassSchema, 
  insertSubjectSchema,
  addScoreSchema,
  addAttendanceSchema,
  insertStudentSchema,
  changePasswordSchema,
  insertFeeTypeSchema,
  recordPaymentSchema,
  assignFeeSchema,
  insertNewsSchema,
  insertNotificationSchema,
  insertContactSubmissionSchema,
  insertAdmissionsApplicationSchema,
  insertTeacherApplicationSchema,
  teacherApplications,
  TEACHER_APPLICATION_STATUSES,
  recordFeePaymentSchema,
  recordMultiStudentPaymentSchema,
  multiStudentAllocationSchema,
  ingestSmsSchema,
  upsertSchoolBankAccountSchema,
  users,
  students,
  classes,
  contactSubmissions,
  admissionsApplications,
  bankStatements,
  bankTransactions,
  feePaymentRecords,
  assessments,
  generatedReportCards,
  reportCardVersions,
  studentSubjectRegistrations,
  studentReportComments,
  attendance as attendanceProgressTable,
  nonAcademicRatings as ratingProgressTable,
  updateNonAcademicRatingSchema,
  classSubjects,
  classSubjectSessionSettings,
  calculateGrade,
} from "@shared/schema";
import {
  buildIssuedReport, loadDraftReportClassData, createInitialIssuedReport, findCurrentIssuedVersion, issueReportVersion,
  getIssuedVersionHistory, ReportIssueError,
} from "./report-card-versions";
import { resolveReportCommentClassCode, getReportCommentOptions, validateReportCommentId, getSuggestedPrincipalOption } from "@shared/report-comment-policy";
import { sendContactFormNotification, sendAdmissionsApplicationNotification } from "./resend";
import { db } from "./db";
import { eq, and, desc, sql, inArray } from "drizzle-orm";
import jwt from "jsonwebtoken";
import { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { hasPermission, validatePermissions, validateTeacherPermissions, getEffectivePermissions } from "@shared/permissions";

function studentHistoryContext(req: Request, action: HistoryContext['action'] = 'edit'): HistoryContext {
  const actor = (req as any).user;
  return historyContextSchema.parse({ actorId: actor.id, actorRole: actor.role, schoolId: actor.schoolId,
    requestId: req.body.clientRequestId, reason: req.body.reason, action,
    admissionDate: req.body.admissionDate, admissionTerm: req.body.admissionTerm,
    admissionSession: req.body.admissionSession, admissionClassId: req.body.admissionClassId, admissionCategory: req.body.admissionCategory });
}

const JWT_SECRET = process.env.JWT_SECRET || (process.env.NODE_ENV === 'development' ? 'development-jwt-secret-change-in-production' : null);

if (!JWT_SECRET) {
  console.error("FATAL: JWT_SECRET environment variable is required for production");
  process.exit(1);
}

if (process.env.NODE_ENV !== 'development' && JWT_SECRET === 'development-jwt-secret-change-in-production') {
  console.error("FATAL: Using development JWT secret in production is not allowed");
  process.exit(1);
}

// Store invalidated tokens (in production, use Redis or database)
const invalidatedTokens = new Set<string>();

// Rate limiting storage (in production, use Redis or database)
const rateLimitStore = new Map<string, { count: number; resetTime: number }>();

// Rate limiting helper
function checkRateLimit(key: string, maxAttempts: number, windowMs: number): boolean {
  const now = Date.now();
  const record = rateLimitStore.get(key);
  
  if (!record || now > record.resetTime) {
    rateLimitStore.set(key, { count: 1, resetTime: now + windowMs });
    return true;
  }
  
  if (record.count >= maxAttempts) {
    return false;
  }
  
  record.count++;
  return true;
}

// Configure multer for file uploads
const upload = multer({ 
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    const allowedMimes = [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // .xlsx
      'application/vnd.ms-excel', // .xls
      'text/csv', // .csv
      'application/pdf' // .pdf
    ];
    if (allowedMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF, Excel (.xlsx, .xls) and CSV files are allowed'));
    }
  },
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB limit for PDFs
  }
});

// Middleware for authentication
const authenticate = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) {
      return res.status(401).json({ error: "No token provided" });
    }

    // Check if token has been invalidated
    if (invalidatedTokens.has(token)) {
      return res.status(401).json({ error: "Token has been invalidated" });
    }

    const decoded = jwt.verify(token, JWT_SECRET) as { userId: string; iat?: number };
    const user = await storage.getUserById(decoded.userId);
    
    if (!user) {
      return res.status(401).json({ error: "Invalid token" });
    }

    // Recheck current account status on every request, including existing JWTs.
    if (user.isActive !== true) {
      return res.status(401).json({ error: "Account is disabled" });
    }

    // Check if token was issued before password was last updated (session invalidation)
    if (decoded.iat && user.passwordUpdatedAt) {
      const tokenIssuedAt = decoded.iat * 1000; // Convert JWT iat (seconds) to milliseconds
      const passwordUpdatedAt = new Date(user.passwordUpdatedAt).getTime();
      
      if (tokenIssuedAt < passwordUpdatedAt) {
        return res.status(401).json({ error: "Token expired due to password change" });
      }
    }

    (req as any).user = user;
    (req as any).token = token; // Store token for potential invalidation
    next();
  } catch (error) {
    res.status(401).json({ error: "Invalid token" });
  }
};

// Like authenticate, but continues anonymously when no valid token is present.
// Used for routes serving public-ACL objects (e.g. images embedded in <img> tags
// that cannot send Authorization headers).
const optionalAuthenticate = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (token && !invalidatedTokens.has(token)) {
      const decoded = jwt.verify(token, JWT_SECRET) as { userId: string; iat?: number };
      const user = await storage.getUserById(decoded.userId);
      // Enforce the same session-invalidation rule as `authenticate`:
      // tokens issued before a password change are treated as anonymous.
      const staleAfterPasswordChange =
        !!(decoded.iat && user?.passwordUpdatedAt &&
          decoded.iat * 1000 < new Date(user.passwordUpdatedAt).getTime());
      if (user?.isActive === true && !staleAfterPasswordChange) {
        (req as any).user = user;
        (req as any).token = token;
      }
    }
  } catch {
    // Invalid token — treat as anonymous
  }
  next();
};

// Middleware for admin-only routes (admin or sub-admin)
const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
  const user = (req as any).user;
  if (user.role !== 'admin' && user.role !== 'sub-admin') {
    return res.status(403).json({ error: "Admin access required" });
  }
  next();
};

// Task #215: best-effort activity logging — writes to the unified activity log
// (payment_audit_logs table). Never blocks or fails the mutating action itself.
const logActivity = async (req: Request, entry: {
  action: string;
  entityType: string; // assessment | student | user | term | report_card | payment_record | bank_statement | ...
  entityId?: string | null;
  schoolId?: string | null;
  previousData?: any;
  newData?: any;
}) => {
  // Durability policy: every call site awaits this, so the audit row is
  // written before the HTTP response is sent. A write failure is logged
  // loudly but does not roll back the already-committed business mutation
  // (auditing must not take user-facing features down with it). Routes that
  // need audit-before-mutation ordering (e.g. user deletion) call
  // storage.createActivityLog directly and let failures abort the mutation.
  try {
    const user = (req as any).user;
    if (!user?.id) return;
    await storage.createActivityLog({
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      userId: user.id,
      actorRole: user.role,
      actorName: [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || null,
      schoolId: entry.schoolId ?? user.schoolId ?? null,
      previousData: entry.previousData ?? null,
      newData: entry.newData ?? null,
      ipAddress: req.ip || null,
    });
  } catch (err) {
    console.error(`[activity-log] FAILED to persist audit entry '${entry.action}' (${entry.entityType}):`, err);
  }
};

// Strip credentials from user objects before storing them in audit snapshots.
const sanitizeUserForAudit = (u: any) => {
  if (!u || typeof u !== 'object') return u;
  const { password, passwordUpdatedAt, ...rest } = u;
  return rest;
};

// Middleware for main admin only (access to all schools)
const requireMainAdmin = (req: Request, res: Response, next: NextFunction) => {
  const user = (req as any).user;
  if (user.role !== 'admin') {
    return res.status(403).json({ error: "Main admin access required" });
  }
  next();
};

// Middleware for bursar, sub-admin, or admin (payment access)
const requireBursarOrAdmin = (req: Request, res: Response, next: NextFunction) => {
  const user = (req as any).user;
  if (user.role !== 'admin' && user.role !== 'sub-admin' && user.role !== 'bursar') {
    return res.status(403).json({ error: "Bursar or admin access required" });
  }
  next();
};

// Middleware factory for per-sub-admin tab/feature permission checks (Task #152).
// Main admins always pass. Sub-admins pass only if the permission key is enabled
// for them (or is part of the legacy default set when they have no permissions saved).
// Any other role (bursar, student) is rejected, matching the routes this replaces.
const requirePermission = (permissionKey: string) => (req: Request, res: Response, next: NextFunction) => {
  const user = (req as any).user;
  if (!user || (user.role !== 'admin' && user.role !== 'sub-admin')) {
    return res.status(403).json({ error: "Admin access required" });
  }
  if (!hasPermission(user.role, user.permissions, permissionKey)) {
    return res.status(403).json({ error: "You do not have permission to access this feature" });
  }
  next();
};

const validateTeacherClassAssignment = (schoolId: unknown, input: { assignedClassIds?: unknown; assignedClassId?: unknown }, existing?: Parameters<typeof validateAssignment>[3]) =>
  validateAssignment(schoolId, input, id => storage.getClassById(id), existing);

export async function registerRoutes(app: Express): Promise<Server> {
  registerSubjectManagementRoutes(app, authenticate, requireMainAdmin);
  registerAnalyticsRoutes(app, authenticate, requireMainAdmin,
    new GeneralSchoolAnalytics(db, (rows, term, session) => storage.buildTuitionResolver(rows, term, session)));
  // Serve static assets first (before other routes)
  app.use('/assets', express.static(path.join(process.cwd(), 'client/src/assets')));

  // Firebase config endpoint (public - no auth required)
  // This provides fallback config for production builds where env vars may not be available
  app.get("/api/firebase-config", (req, res) => {
    const apiKey = process.env.VITE_FIREBASE_API_KEY;
    const projectId = process.env.VITE_FIREBASE_PROJECT_ID;
    const appId = process.env.VITE_FIREBASE_APP_ID;

    // Only return config if all required values are present
    if (!apiKey || !projectId || !appId) {
      return res.status(503).json({ 
        error: "Firebase configuration not available on server" 
      });
    }

    res.json({
      apiKey,
      authDomain: `${projectId}.firebaseapp.com`,
      projectId,
      storageBucket: `${projectId}.firebasestorage.app`,
      appId,
    });
  });

  // Sitemap endpoint (public - for Google Search Console)
  app.get("/sitemap.xml", async (req, res) => {
    try {
      const baseUrl = process.env.NODE_ENV === 'production' 
        ? 'https://seatofwisdomacademy.com'
        : `https://${req.get('host')}`;

      // Static public pages
      const staticPages = [
        { url: '/', changefreq: 'daily', priority: '1.0' },
        { url: '/about', changefreq: 'monthly', priority: '0.8' },
        { url: '/programs', changefreq: 'monthly', priority: '0.8' },
        { url: '/admissions', changefreq: 'monthly', priority: '0.8' },
        { url: '/contact', changefreq: 'monthly', priority: '0.7' },
        { url: '/news', changefreq: 'daily', priority: '0.9' },
        { url: '/login', changefreq: 'yearly', priority: '0.3' },
      ];

      // Fetch all published news articles
      const newsArticles = await storage.getAllPublishedNews();
      
      // Build sitemap XML
      let sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n';
      sitemap += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n';

      // Add static pages
      for (const page of staticPages) {
        sitemap += '  <url>\n';
        sitemap += `    <loc>${baseUrl}${page.url}</loc>\n`;
        sitemap += `    <changefreq>${page.changefreq}</changefreq>\n`;
        sitemap += `    <priority>${page.priority}</priority>\n`;
        sitemap += '  </url>\n';
      }

      // Add news articles with images
      for (const article of newsArticles) {
        // Since we filter for published news only, publishedAt is guaranteed to be non-null
        const lastModDate = article.publishedAt ? new Date(article.publishedAt) : new Date(article.createdAt);
        
        sitemap += '  <url>\n';
        sitemap += `    <loc>${baseUrl}/news/${article.id}</loc>\n`;
        sitemap += `    <lastmod>${lastModDate.toISOString()}</lastmod>\n`;
        sitemap += '    <changefreq>weekly</changefreq>\n';
        sitemap += '    <priority>0.7</priority>\n';
        
        // Add image if available
        if (article.imageUrl) {
          sitemap += '    <image:image>\n';
          sitemap += `      <image:loc>${baseUrl}/public-objects/${article.imageUrl}</image:loc>\n`;
          sitemap += `      <image:title>${article.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</image:title>\n`;
          sitemap += '    </image:image>\n';
        }
        
        sitemap += '  </url>\n';
      }

      sitemap += '</urlset>';

      res.header('Content-Type', 'application/xml');
      res.send(sitemap);
    } catch (error) {
      console.error("Error generating sitemap:", error);
      res.status(500).send('Error generating sitemap');
    }
  });

  // Object storage routes
  // Endpoint for serving public assets
  app.get("/public-objects/:filePath(*)", async (req, res) => {
    const filePath = req.params.filePath;
    const objectStorageService = new ObjectStorageService();
    try {
      const file = await objectStorageService.searchPublicObject(filePath);
      if (!file) {
        return res.status(404).json({ error: "File not found" });
      }
      objectStorageService.downloadObject(file, res);
    } catch (error) {
      console.error("Error searching for public object:", error);
      return res.status(500).json({ error: "Internal server error" });
    }
  });

  // Endpoint for serving private objects with ACL check
  app.get("/objects/:objectPath(*)", optionalAuthenticate, async (req, res) => {
    const userId = (req as any).user?.id;
    const objectStorageService = new ObjectStorageService();
    try {
      const objectFile = await objectStorageService.getObjectEntityFile(
        req.path,
      );
      const canAccess = await objectStorageService.canAccessObjectEntity({
        objectFile,
        userId: userId,
        requestedPermission: ObjectPermission.READ,
      });
      if (!canAccess) {
        return res.sendStatus(401);
      }
      objectStorageService.downloadObject(objectFile, res);
    } catch (error) {
      console.error("Error checking object access:", error);
      if (error instanceof ObjectNotFoundError) {
        return res.sendStatus(404);
      }
      return res.sendStatus(500);
    }
  });

  // Endpoint for getting upload URL for object entities
  app.post("/api/objects/upload", authenticate, async (req, res) => {
    const objectStorageService = new ObjectStorageService();
    try {
      const uploadURL = await objectStorageService.getObjectEntityUploadURL();
      res.json({ uploadURL });
    } catch (error) {
      console.error("Error getting upload URL:", error);
      res.status(500).json({ error: "Failed to get upload URL" });
    }
  });

  // Endpoint for updating profile image after upload
  app.put("/api/students/:studentId/profile-image", authenticate, requirePermission('tab_students'), async (req, res) => {
    if (!req.body.profileImageURL) {
      return res.status(400).json({ error: "profileImageURL is required" });
    }

    const userId = (req as any).user.id;
    const studentId = req.params.studentId;

    try {
      const objectStorageService = new ObjectStorageService();
      const objectPath = await objectStorageService.trySetObjectEntityAclPolicy(
        req.body.profileImageURL,
        {
          owner: userId,
          visibility: "public", // Profile images should be publicly accessible
        },
      );

      // Update student profile image in database
      const updatedStudent = await storage.updateStudentProfileImage(studentId, objectPath);
      const imgClass = (updatedStudent as any)?.classId ? await storage.getClassById((updatedStudent as any).classId) : undefined;
      await logActivity(req, { action: 'update_student_photo', entityType: 'student', entityId: studentId, schoolId: imgClass?.schoolId ?? undefined, newData: { profileImage: objectPath } });
      res.status(200).json({
        objectPath: objectPath,
        student: updatedStudent
      });
    } catch (error) {
      console.error("Error setting profile image:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  // Authentication routes
  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password } = loginSchema.parse(req.body);
      
      let user = null;
      
      // Check if it's a student ID format (SOWA/####)
      if (email.includes('/')) {
        user = await storage.authenticateUserByStudentId(email, password);
      } else {
        // It's an email - convert to lowercase for case-insensitive lookup
        const normalizedEmail = email.toLowerCase();
        user = await storage.authenticateUser(normalizedEmail, password);
      }
      
      if (!user) {
        return res.status(401).json({ error: "Invalid credentials" });
      }

      const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: '7d' });
      
      res.json({
        token,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          middleName: user.middleName,
          lastName: user.lastName,
          role: user.role,
          schoolId: user.schoolId,
          permissions: getEffectivePermissions(user.role, user.permissions)
        }
      });
    } catch (error) {
      console.error("Login error:", error);
      res.status(400).json({ error: "Invalid request" });
    }
  });

  


  // Get current user
  app.get('/api/auth/me', authenticate, async (req, res) => {
    const user = (req as any).user;
    res.json({
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      middleName: user.middleName,
      lastName: user.lastName,
      role: user.role,
      schoolId: user.schoolId,
      permissions: getEffectivePermissions(user.role, user.permissions)
    });
  });

  // Logout endpoint
  app.get('/api/auth/logout', (req, res) => {
    // Clear any server-side session or token if applicable
    res.clearCookie('token');
    res.redirect('/portal/login');
  });


  // Update user profile
  app.put("/api/auth/profile", authenticate, async (req, res) => {
    try {
      const { firstName, lastName, email } = req.body;
      
      if (!firstName || !lastName || !email) {
        return res.status(400).json({ error: "All fields are required" });
      }

      const userId = (req as any).user.id;
      const updatedUser = await storage.updateUserProfile(userId, {
        firstName,
        lastName,
        email
      });
      await logActivity(req, { action: 'update_own_profile', entityType: 'user', entityId: userId, newData: { firstName, lastName, email } });
      res.json({
        id: updatedUser.id,
        email: updatedUser.email,
        firstName: updatedUser.firstName,
        middleName: updatedUser.middleName,
        lastName: updatedUser.lastName,
        role: updatedUser.role,
        schoolId: updatedUser.schoolId
      });
    } catch (error) {
      console.error("Profile update error:", error);
      res.status(500).json({ error: "Failed to update profile" });
    }
  });

  // Get all schools (main admin only)
  app.get('/api/admin/schools', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const schools = await storage.getAllSchools();
      res.json(schools);
    } catch (error) {
      console.error("Get schools error:", error);
      res.status(500).json({ error: "Failed to fetch schools" });
    }
  });

  // Update school endpoint
  app.put('/api/admin/schools/:id', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { name, address, phone, email } = req.body;
      const updatedSchool = await storage.updateSchool(id, { name, address, phone, email });
      await logActivity(req, { action: 'update_school', entityType: 'school', entityId: id, schoolId: id, newData: { name, address, phone, email } });
      res.json(updatedSchool);
    } catch (error) {
      console.error('Error updating school:', error);
      res.status(500).json({ error: 'Failed to update school' });
    }
  });

  // Directly set a school's active term and session
  app.put('/api/admin/schools/:id/academic-info', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { term, session } = req.body;
      if (!term || !session) {
        return res.status(400).json({ error: 'term and session are required' });
      }
      if ((req as any).user.role !== 'admin' && (req as any).user.schoolId !== id) return res.status(403).json({ error: 'Cannot change another school academic period' });
      if (!['First Term','Second Term','Third Term'].includes(term) || !/^\d{4}\/\d{4}$/.test(session)) return res.status(400).json({ error: 'Invalid academic period' });
      await storage.setSchoolAcademicInfo(id, term, session, studentHistoryContext(req, 'academic_period'));
      await logActivity(req, {
        action: 'set_school_academic_info',
        entityType: 'term',
        schoolId: id,
        newData: { term, session },
      });
      res.json({ schoolId: id, currentTerm: term, currentSession: session });
    } catch (error) {
      console.error('Error setting school academic info:', error);
      res.status(500).json({ error: 'Failed to update school academic info' });
    }
  });

  // Admin routes - User management (main admin only)
  app.post('/api/admin/users', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const userData = insertUserSchema.parse(req.body);
      if (userData.role === 'teacher') {
        try {
          Object.assign(userData, await validateTeacherClassAssignment(userData.schoolId, userData));
        } catch (error: any) {
          return res.status(400).json({ error: error.message });
        }
      } else if (userData.assignedClassId || userData.assignedClassIds != null) {
        return res.status(400).json({ error: 'Class assignment is only available for teachers' });
      }
      const user = await storage.createUser(userData);
      await logActivity(req, {
        action: 'create_user',
        entityType: 'user',
        entityId: user.id,
        schoolId: user.schoolId,
        newData: sanitizeUserForAudit(user),
      });
      // Never return the password hash or password-change metadata to the browser.
      const { password: _passwordHash, passwordUpdatedAt: _passwordUpdatedAt, ...safeUser } = user;
      res.json(safeUser);
    } catch (error) {
      console.error("Create user error:", error);
      res.status(400).json({ error: "Failed to create user" });
    }
  });

  // Batch create or edit teacher accounts. Each row is validated and saved
  // independently so one bad row does not discard valid teacher changes.
  app.post('/api/admin/teachers/batch', authenticate, requireMainAdmin, async (req, res) => {
    const { mode, rows } = req.body ?? {};
    if (!['create', 'edit'].includes(mode) || !Array.isArray(rows) || rows.length < 1 || rows.length > 100) {
      return res.status(400).json({ error: 'Choose create or edit and provide 1–100 teacher rows' });
    }
    const results: Array<{ index: number; ok: boolean; id?: string; name?: string; error?: string }> = [];
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index] ?? {};
      try {
        if (mode === 'create') {
          const data = insertUserSchema.parse({ ...row, role: 'teacher' });
          Object.assign(data, await validateTeacherClassAssignment(data.schoolId, data));
          const created = await storage.createUser(data);
          await logActivity(req, { action: 'create_user', entityType: 'user', entityId: created.id, schoolId: created.schoolId, newData: sanitizeUserForAudit(created) });
          results.push({ index, ok: true, id: created.id, name: [created.firstName, created.lastName].filter(Boolean).join(' ') });
        } else {
          const existing = typeof row.id === 'string' ? await storage.getUserById(row.id) : undefined;
          if (!existing || existing.role !== 'teacher') throw new Error('Teacher account not found');
          const { id: _id, password, ...fields } = row;
          const update = Object.fromEntries(Object.entries(fields).filter(([key, value]) =>
            ['firstName', 'middleName', 'lastName', 'email', 'schoolId', 'assignedClassId', 'assignedClassIds', 'isActive'].includes(key) && value !== undefined
          ));
          const schoolId = update.schoolId !== undefined ? update.schoolId : existing.schoolId;
          if ('schoolId' in update || 'assignedClassId' in update || 'assignedClassIds' in update) {
            Object.assign(update, await validateTeacherClassAssignment(schoolId, update, existing));
          }
          if (!Object.keys(update).length && !password) throw new Error('No changes provided');
          const updated = Object.keys(update).length ? await storage.updateUserProfile(existing.id, update) : existing;
          if (typeof password === 'string' && password.length) await storage.updateUserPassword(existing.id, password);
          await logActivity(req, {
            action: 'update_user', entityType: 'user', entityId: existing.id, schoolId: updated.schoolId,
            previousData: sanitizeUserForAudit(existing),
            newData: { ...sanitizeUserForAudit(updated), ...(password ? { passwordChanged: true } : {}) },
          });
          results.push({ index, ok: true, id: existing.id, name: [updated.firstName, updated.lastName].filter(Boolean).join(' ') });
        }
      } catch (error: any) {
        results.push({ index, ok: false, error: error?.issues?.[0]?.message || error?.message || 'Unable to save this row' });
      }
    }
    res.json({ results, succeeded: results.filter(row => row.ok).length, failed: results.filter(row => !row.ok).length });
  });

  // Task #215: unified Activity Log viewer (read-only).
  // Main admin can query all schools; sub-admins are always scoped to theirs.
  app.get('/api/admin/activity-logs', authenticate, requirePermission('tab_activity'), async (req, res) => {
    try {
      const user = (req as any).user;
      let schoolId = (req.query.schoolId as string) || undefined;
      if (user.role === 'sub-admin') {
        if (schoolId && schoolId !== user.schoolId) {
          return res.status(403).json({ error: "Access denied to this school's data" });
        }
        schoolId = user.schoolId;
      }

      const actionType = (req.query.actionType as string) || undefined; // scores | students | finance | system
      const userId = (req.query.userId as string) || undefined;
      const dateFrom = req.query.dateFrom ? new Date(req.query.dateFrom as string) : undefined;
      let dateTo = req.query.dateTo ? new Date(req.query.dateTo as string) : undefined;
      if (dateFrom && isNaN(dateFrom.getTime())) return res.status(400).json({ error: 'Invalid dateFrom' });
      if (dateTo && isNaN(dateTo.getTime())) return res.status(400).json({ error: 'Invalid dateTo' });
      // Make dateTo inclusive of the whole day when only a date is supplied
      if (dateTo) { dateTo = new Date(dateTo); dateTo.setHours(23, 59, 59, 999); }

      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize as string) || 25));

      const { logs, total } = await storage.getActivityLogs({
        studentSearch: typeof req.query.studentSearch === 'string' ? req.query.studentSearch : undefined,
        schoolId,
        actionType,
        userId,
        dateFrom,
        dateTo,
        page,
        pageSize,
      });

      res.json({ logs, total, page, pageSize });
    } catch (error) {
      console.error('Get activity logs error:', error);
      res.status(500).json({ error: 'Failed to fetch activity logs' });
    }
  });

  // Academic Sessions and Terms Management
  app.get('/api/admin/academic-sessions', authenticate, requireBursarOrAdmin, async (req, res) => {
    try {
      const sessions = await storage.getAcademicSessions();
      res.json(sessions);
    } catch (error) {
      console.error("Get academic sessions error:", error);
      res.status(500).json({ error: "Failed to fetch academic sessions" });
    }
  });

  app.post('/api/admin/academic-sessions', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const sessionData = req.body;
      const session = await storage.createAcademicSession(sessionData);
      await logActivity(req, { action: 'create_session', entityType: 'term', entityId: (session as any)?.id, schoolId: null, newData: session as any });
      res.json(session);
    } catch (error) {
      console.error("Create academic session error:", error);
      res.status(400).json({ error: "Failed to create academic session" });
    }
  });

  app.get('/api/admin/academic-terms', authenticate, requireAdmin, async (req, res) => {
    try {
      const sessionId = req.query.sessionId as string;
      const terms = await storage.getAcademicTerms(sessionId);
      res.json(terms);
    } catch (error) {
      console.error("Get academic terms error:", error);
      res.status(500).json({ error: "Failed to fetch academic terms" });
    }
  });

  app.post('/api/admin/academic-terms', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const termData = req.body;
      const term = await storage.createAcademicTerm(termData);
      await logActivity(req, { action: 'create_term', entityType: 'term', entityId: (term as any)?.id, schoolId: null, newData: term as any });
      res.json(term);
    } catch (error) {
      console.error("Create academic term error:", error);
      res.status(400).json({ error: "Failed to create academic term" });
    }
  });

  app.put('/api/admin/academic-sessions/:id/activate', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const session = await storage.setActiveAcademicSession(id);
      await logActivity(req, { action: 'activate_session', entityType: 'term', entityId: id, schoolId: null, newData: session as any });
      res.json(session);
    } catch (error) {
      console.error("Activate session error:", error);
      res.status(400).json({ error: "Failed to activate session" });
    }
  });

  app.put('/api/admin/academic-terms/:id/activate', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const term = await storage.setActiveTerm(id);
      await logActivity(req, { action: 'activate_term', entityType: 'term', entityId: id, schoolId: null, newData: term as any });
      res.json(term);
    } catch (error) {
      console.error("Activate term error:", error);
      res.status(400).json({ error: "Failed to activate term" });
    }
  });

  // Advance term automatically: First → Second → Third → First (next session)
  app.post('/api/admin/advance-term', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { schoolId, expectedTerm, expectedSession } = req.body;
      if (schoolId) {
        if (typeof expectedTerm !== 'string' || typeof expectedSession !== 'string' || !['First Term', 'Second Term', 'Third Term'].includes(expectedTerm) || !/^\d{4}\/\d{4}$/.test(expectedSession)) return res.status(400).json({ error: 'The report term and session are required to advance a school.' });
        if ((req as any).user.role !== 'admin' && (req as any).user.schoolId !== schoolId) return res.status(403).json({ error: 'Cannot change another school academic period' });
        const result = await storage.advanceAcademicTermForSchool(schoolId, studentHistoryContext(req, 'academic_period'), { term: expectedTerm, session: expectedSession });
        if (!result.unchanged) await logActivity(req, { action: 'advance_term', entityType: 'term', schoolId, newData: result as any });
        res.json(result);
      } else {
        if ((req as any).user.role !== 'admin') return res.status(403).json({ error: 'Only the main administrator can change global academic information' });
        const result = await storage.advanceAcademicTerm();
        await logActivity(req, { action: 'advance_term', entityType: 'term', schoolId: null, newData: result as any });
        res.json(result);
      }
    } catch (error) {
      console.error("Advance term error:", error);
      res.status(400).json({ error: "Failed to advance academic term" });
    }
  });

  // Initialize academic calendar if none exists
  app.post('/api/admin/initialize-academic-calendar', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const result = await storage.initializeAcademicCalendar();
      await logActivity(req, { action: 'initialize_academic_calendar', entityType: 'term', schoolId: null, newData: result as any });
      res.json(result);
    } catch (error) {
      console.error("Initialize academic calendar error:", error);
      res.status(400).json({ error: "Failed to initialize academic calendar" });
    }
  });

  // Student Promotion System — individual/manual promotions (always allowed).
  // Recorded in the promotion ledger with isBulk=false for audit purposes.
  app.post('/api/admin/promote-students', authenticate, requireAdmin, async (req, res) => {
    try {
      const user = (req as any).user;
      const { currentClassId, nextClassId, studentIds } = req.body;
      if (user.role !== 'admin' && nextClassId === 'graduated') return res.status(403).json({ error: 'Only the Main Admin can graduate students.' });

      const result = await promoteWithHistory(db, req.body, studentHistoryContext(req, 'promotion'));

      const fromClass = currentClassId ? await storage.getClassById(currentClassId) : undefined;
      await logActivity(req, {
        action: nextClassId === 'graduated' ? 'graduate_students' : 'promote_students',
        entityType: 'student',
        schoolId: fromClass?.schoolId ?? undefined,
        newData: { studentIds, fromClassId: currentClassId, toClassId: nextClassId, carryScores: req.body.carryScores === true, ...result },
      });
      res.json({ message: "Students moved successfully", ...result });
    } catch (error) {
      console.error("Promote students error:", error);
      res.status(error instanceof StudentHistoryError ? error.status : 400).json({ error: error instanceof StudentHistoryError ? error.message : "Failed to promote students" });
    }
  });

  // Bulk third-term promotion — one atomic request per school+session, guarded
  // so it can only ever run ONCE per session (Task #198). Regenerating reports
  // never re-triggers this; the client must call it explicitly.
  app.post('/api/admin/promote-students/bulk', authenticate, requireAdmin, async (req, res) => {
    try {
      const user = (req as any).user;
      const { schoolId, promotions, expectedSession } = req.body as {
        expectedSession?: string;
        schoolId?: string;
        promotions?: { currentClassId: string; nextClassId: string; studentIds: string[] }[];
      };
      if (!schoolId) return res.status(400).json({ error: "schoolId is required" });
      if (user.role === 'sub-admin' && schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Cannot promote students outside your school" });
      }
      if (!Array.isArray(promotions) || promotions.length === 0) {
        return res.status(400).json({ error: "promotions array is required" });
      }

      if (user.role !== 'admin' && promotions.some(p => p?.nextClassId === 'graduated')) return res.status(403).json({ error: 'Only the Main Admin can graduate students.' });
      const currentInfo = await storage.getCurrentAcademicInfo(schoolId);
      const session = currentInfo?.currentSession;
      if (!session) return res.status(400).json({ error: "School has no current session set" });
      if (typeof expectedSession !== 'string') return res.status(400).json({ error: 'Expected report session is required' });
      if (expectedSession !== session) {
        const prior = await storage.hasBulkPromotionForSession(schoolId, expectedSession);
        return res.status(409).json({ error: prior.promoted ? 'Students were already promoted for this session' : 'School academic period changed; refresh before promoting', alreadyPromoted: prior.promoted });
      }
      if (currentInfo?.currentTerm !== "Third Term") {
        return res.status(400).json({ error: "Bulk promotion is only allowed during Third Term" });
      }

      const existing = await storage.hasBulkPromotionForSession(schoolId, session);
      if (existing.promoted) {
        return res.status(409).json({
          error: "Students were already promoted for this session",
          alreadyPromoted: true,
          promotedAt: existing.promotedAt,
        });
      }

      const validPromotions = promotions.filter(p =>
        p.currentClassId && p.nextClassId && Array.isArray(p.studentIds) && p.studentIds.length > 0
      );
      if (validPromotions.length === 0) {
        return res.status(400).json({ error: "No valid promotions provided" });
      }

      // Single transaction: ledger insert + all class updates commit or roll back
      // together. The unique index on bulk ledger rows blocks concurrent double-runs.
      const { totalPromoted, totalGraduated } = await storage.executeBulkPromotion({
        schoolId,
        session,
        term: currentInfo?.currentTerm ?? undefined,
        promotedBy: user?.id,
        history: studentHistoryContext(req, 'promotion'),
        promotions: validPromotions,
      });

      await logActivity(req, {
        action: 'bulk_promote_students',
        entityType: 'student',
        schoolId,
        newData: {
          session,
          term: currentInfo?.currentTerm ?? null,
          totalPromoted,
          totalGraduated,
          promotions: validPromotions.map(p => ({ fromClassId: p.currentClassId, toClassId: p.nextClassId, studentCount: p.studentIds.length })),
        },
      });
      res.json({ message: "Bulk promotion complete", totalPromoted, totalGraduated, session });
    } catch (error: any) {
      console.error("Bulk promote students error:", error);
      // Concurrent/duplicate bulk run: in-transaction recheck or unique-index violation
      if (error?.alreadyPromoted || error?.code === '23505' || /duplicate key/i.test(error?.message || '')) {
        return res.status(409).json({ error: "Students were already promoted for this session", alreadyPromoted: true });
      }
      if (error?.invalidPromotion) {
        return res.status(400).json({ error: error.message });
      }
      res.status(error instanceof StudentHistoryError ? error.status : 400).json({ error: error instanceof StudentHistoryError ? error.message : "Failed to promote students" });
    }
  });

  // Whether the one-time bulk promotion already ran for a school's session
  app.get('/api/admin/promotion-status', authenticate, requireAdmin, async (req, res) => {
    try {
      const actor = (req as any).user;
      const schoolId = req.query.schoolId as string;
      let session = req.query.session as string | undefined;
      if (!schoolId) return res.status(400).json({ error: "schoolId is required" });
      if (actor.role === 'sub-admin' && schoolId !== actor.schoolId) {
        return res.status(403).json({ error: "Access denied to this school's data" });
      }
      if (!session) {
        const info = await storage.getCurrentAcademicInfo(schoolId);
        session = info?.currentSession ?? undefined;
      }
      if (!session) return res.json({ promoted: false, promotedAt: null, session: null });
      const status = await storage.hasBulkPromotionForSession(schoolId, session);
      res.json({ ...status, session });
    } catch (error) {
      console.error("Promotion status error:", error);
      res.status(500).json({ error: "Failed to fetch promotion status" });
    }
  });

  // Get promotion mismatches (students whose current class differs from their assessment class for a term)
  app.get('/api/admin/students/promotion-mismatches', authenticate, requireAdmin, async (req, res) => {
    try {
      const { schoolId, term, session } = req.query as { schoolId?: string; term?: string; session?: string };
      if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
      if (!term || !session) return res.status(400).json({ error: 'term and session are required' });
      const result = await storage.getPromotionMismatches(schoolId, term, session);
      res.json(result);
    } catch (error) {
      console.error('Get promotion mismatches error:', error);
      res.status(500).json({ error: 'Failed to get promotion mismatches' });
    }
  });

  // Rollback student class assignments (undo accidental promotions)
  app.post('/api/admin/students/rollback-class', authenticate, requireAdmin, async (req, res) => {
    try {
      const { moves } = req.body as { moves: { studentId: string; targetClassId: string }[] };
      if (!Array.isArray(moves) || moves.length === 0) return res.status(400).json({ error: 'moves array is required' });
      const count = await storage.rollbackStudentClasses(moves, studentHistoryContext(req, 'rollback'));
      const moveSchools = await storage.getStudentSchoolIds(moves.map(m => m.studentId));
      await logActivity(req, {
        action: 'rollback_student_classes',
        entityType: 'student',
        schoolId: moveSchools.find(s => !!s.schoolId)?.schoolId ?? undefined,
        newData: { moves, count },
      });
      res.json({ success: true, count, message: `${count} student(s) moved back successfully` });
    } catch (error) {
      console.error('Rollback student classes error:', error);
      res.status(500).json({ error: 'Failed to rollback student classes' });
    }
  });

  app.post('/api/admin/students/deactivate-batch', authenticate, requireMainAdmin, async (req, res) => {
    try {
      res.json(await deactivateStudents(db, (req as any).user, req.body));
    } catch (error) {
      res.status(error instanceof StudentHistoryError ? error.status : 400).json({ error: error instanceof Error ? error.message : 'Could not deactivate students' });
    }
  });

  // Withdraw students (stopped/withdrew) — main admin only
  app.post('/api/admin/withdraw-students', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const actor = (req as any).user;
      const { studentIds } = req.body;
      if (!Array.isArray(studentIds) || studentIds.length === 0) {
        return res.status(400).json({ error: "studentIds is required" });
      }
      if (actor.role === 'sub-admin') {
        const targetSchools = await storage.getStudentSchoolIds(studentIds);
        const outOfScope = targetSchools.some(s => s.schoolId !== actor.schoolId);
        if (outOfScope || targetSchools.length !== studentIds.length) {
          return res.status(403).json({ error: "Cannot manage students outside your school" });
        }
      }
      await storage.markStudentsAsWithdrawn(studentIds, studentHistoryContext(req, 'withdrawal'));
      const withdrawnSchools = await storage.getStudentSchoolIds(studentIds);
      await logActivity(req, {
        action: 'withdraw_students',
        entityType: 'student',
        schoolId: withdrawnSchools.find(s => !!s.schoolId)?.schoolId ?? undefined,
        previousData: { status: 'active' },
        newData: { status: 'withdrawn', studentIds, reason: req.body.reason ?? null, periodSource: 'student_school' },
      });
      res.json({ message: "Students marked as withdrawn" });
    } catch (error) {
      console.error("Withdraw students error:", error);
      res.status(error instanceof StudentHistoryError ? error.status : 400).json({ error: error instanceof StudentHistoryError ? error.message : "Failed to withdraw students" });
    }
  });

  // Graduated students — main admin, or sub-admin with permission
  app.get('/api/admin/students/graduated', authenticate, requirePermission('students_view_graduated'), async (req, res) => {
    try {
      const actor = (req as any).user;
      let schoolId = req.query.schoolId as string | undefined;
      if (actor.role === 'sub-admin') {
        if (schoolId && schoolId !== actor.schoolId) {
          return res.status(403).json({ error: "Access denied to this school's data" });
        }
        schoolId = actor.schoolId;
      }
      const graduatedStudents = await storage.getGraduatedStudents(schoolId);
      res.json(graduatedStudents);
    } catch (error) {
      console.error("Get graduated students error:", error);
      res.status(500).json({ error: "Failed to fetch graduated students" });
    }
  });

  // Withdrawn students — main admin, or sub-admin with permission
  app.get('/api/admin/students/withdrawn', authenticate, requirePermission('students_view_withdrawn'), async (req, res) => {
    try {
      const actor = (req as any).user;
      let schoolId = req.query.schoolId as string | undefined;
      if (actor.role === 'sub-admin') {
        if (schoolId && schoolId !== actor.schoolId) {
          return res.status(403).json({ error: "Access denied to this school's data" });
        }
        schoolId = actor.schoolId;
      }
      const withdrawnStudents = await storage.getWithdrawnStudents(schoolId);
      res.json(withdrawnStudents);
    } catch (error) {
      console.error("Get withdrawn students error:", error);
      res.status(500).json({ error: "Failed to fetch withdrawn students" });
    }
  });

  // Admin routes - Class management
  app.get('/api/admin/classes', authenticate, requireAdmin, async (req, res) => {
    try {
      const user = (req as any).user;
      const schoolId = req.query.schoolId as string || user.schoolId;
      
      console.log(`[DEBUG] Classes request - User role: ${user.role}, User schoolId: ${user.schoolId}, Query schoolId: ${req.query.schoolId}, Final schoolId: ${schoolId}`);
      
      // Sub-admin can only see their school's classes
      if (user.role === 'sub-admin' && schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Access denied to this school's data" });
      }
      
      const classes = await storage.getAllClasses(schoolId);
      console.log(`[DEBUG] Found ${classes.length} classes for schoolId: ${schoolId}`);
      
      res.json(classes);
    } catch (error) {
      console.error("Get classes error:", error);
      res.status(500).json({ error: "Failed to fetch classes" });
    }
  });

  app.post('/api/admin/classes', authenticate, requireAdmin, async (req, res) => {
    try {
      const classData = insertClassSchema.parse(req.body);
      const newClass = await storage.createClass(classData);
      await logActivity(req, { action: 'create_class', entityType: 'class', entityId: undefined, schoolId: (newClass as any)?.schoolId, newData: newClass as any });
      
      // Sync to Firebase after successful creation
      try {
        const firebaseSync = await import('../client/src/lib/firebase-sync.js');
        if (firebaseSync && typeof firebaseSync.syncClassToFirebase === 'function') {
          await firebaseSync.syncClassToFirebase(newClass);
        }
      } catch (syncError) {
        console.warn("Firebase sync failed:", syncError);
      }
      
      res.json(newClass);
    } catch (error) {
      console.error("Create class error:", error);
      res.status(400).json({ error: "Failed to create class" });
    }
  });

  // Rename the display name only; class IDs, registrations and issued snapshots stay intact.
  app.patch('/api/admin/classes/:classId/name', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { classId } = req.params;
      const input = z.object({ name: z.string().trim().min(1).max(100) }).strict().safeParse(req.body);
      if (!input.success) return res.status(400).json({ error: "Enter a class name between 1 and 100 characters" });
      const before = await storage.getClassById(classId);
      if (!before) return res.status(404).json({ error: "Class not found" });
      const name = input.data.name;
      const existingLevel = resolveReportCommentClassCode(before.id, before.name);
      const newLevel = resolveReportCommentClassCode(before.id, name);
      const explicitLevel = resolveReportCommentClassCode("", name);
      if (existingLevel && (newLevel !== existingLevel || (explicitLevel && explicitLevel !== existingLevel))) {
        return res.status(400).json({ error: "Rename the class without changing its academic level" });
      }
      const siblings = await storage.getAllClasses(before.schoolId ?? undefined);
      if (siblings.some(cls => cls.id !== classId && cls.schoolId === before.schoolId && cls.name.trim().toLowerCase() === name.toLowerCase())) {
        return res.status(409).json({ error: "A class with this name already exists in this school" });
      }
      if (before.name === name) return res.json(before);
      const [updated] = await db.update(classes).set({ name, updatedAt: new Date() }).where(eq(classes.id, classId)).returning();
      if (!updated) return res.status(404).json({ error: "Class not found" });
      await logActivity(req, { action: 'rename_class', entityType: 'class', schoolId: before.schoolId ?? null, previousData: { classId, name: before.name }, newData: { classId, name: updated.name } });
      res.json(updated);
    } catch (error) {
      console.error("Rename class error:", error);
      res.status(500).json({ error: "Failed to rename class" });
    }
  });

  app.delete('/api/admin/classes/:classId', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { classId } = req.params;
      const classBefore = await storage.getClassById(classId);
      await storage.deleteClass(classId);
      await logActivity(req, { action: 'delete_class', entityType: 'class', schoolId: classBefore?.schoolId ?? null, previousData: classBefore ?? { classId } });
      res.json({ message: "Class deleted successfully" });
    } catch (error) {
      console.error("Delete class error:", error);
      res.status(400).json({ error: "Failed to delete class" });
    }
  });

  // Resolve the next class in school progression for a given class (server-side, DB-authoritative)
  app.get('/api/admin/classes/:classId/next-class', authenticate, requireAdmin, async (req, res) => {
    try {
      const { classId } = req.params;
      const allClasses = await storage.getAllClasses(); // no filter → all schools
      const currentClass = allClasses.find(c => c.id === classId);
      if (!currentClass) {
        return res.json({ nextClass: null, nextClassId: null, isGraduation: false });
      }
      // Same school only, sorted by sortOrder then name
      const sameSchoolClasses = allClasses
        .filter(c => c.schoolId === currentClass.schoolId)
        .sort((a, b) => {
          const aOrder = a.sortOrder ?? 0;
          const bOrder = b.sortOrder ?? 0;
          if (aOrder !== bOrder) return aOrder - bOrder;
          return (a.name || '').localeCompare(b.name || '');
        });
      const index = sameSchoolClasses.findIndex(c => c.id === classId);
      if (index === -1) {
        return res.json({ nextClass: null, nextClassId: null, isGraduation: false });
      }
      const isGraduation = index === sameSchoolClasses.length - 1;
      if (isGraduation) {
        return res.json({ nextClass: 'Graduated', nextClassId: null, isGraduation: true });
      }
      const next = sameSchoolClasses[index + 1];
      return res.json({ nextClass: next.name, nextClassId: next.id, isGraduation: false });
    } catch (error) {
      console.error('Get next class error:', error);
      res.status(500).json({ error: 'Failed to get next class' });
    }
  });

  // Reorder classes within a school
  app.post('/api/admin/classes/reorder', authenticate, requireAdmin, async (req, res) => {
    try {
      const user = (req as any).user;
      const { schoolId, orderedClassIds } = req.body;

      if (!schoolId || !Array.isArray(orderedClassIds) || orderedClassIds.length === 0) {
        return res.status(400).json({ error: "schoolId and orderedClassIds are required" });
      }
      if (user.role === 'sub-admin' && schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Access denied to this school's data" });
      }

      await storage.reorderClasses(schoolId, orderedClassIds);
      await logActivity(req, { action: 'reorder_classes', entityType: 'class', schoolId, newData: { orderedClassIds } });
      res.json({ message: "Class order updated" });
    } catch (error) {
      console.error("Reorder classes error:", error);
      res.status(400).json({ error: "Failed to reorder classes" });
    }
  });

  // Admin routes - Subject management
  app.get('/api/admin/subjects', authenticate, requireAdmin, async (req, res) => {
    try {
      const subjects = await storage.getAllSubjects();
      res.json(subjects);
    } catch (error) {
      console.error("Get subjects error:", error);
      res.status(500).json({ error: "Failed to fetch subjects" });
    }
  });

  app.post('/api/admin/subjects', authenticate, requireAdmin, async (req, res) => {
    try {
      const subjectData = insertSubjectSchema.parse(req.body);
      const subject = await storage.createSubject(subjectData);
      await logActivity(req, { action: 'create_subject', entityType: 'subject', entityId: (subject as any)?.id, schoolId: null, newData: subject as any });
      res.json(subject);
    } catch (error) {
      console.error("Create subject error:", error);
      res.status(400).json({ error: "Failed to create subject" });
    }
  });

  app.patch('/api/admin/subjects/:id', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { name } = req.body;
      if (!name || typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ error: "Subject name is required" });
      }
      const updated = await storage.updateSubject(id, name.trim());
      await logActivity(req, { action: 'update_subject', entityType: 'subject', entityId: id, schoolId: null, newData: { name: name.trim() } });
      res.json(updated);
    } catch (error) {
      console.error("Update subject error:", error);
      res.status(500).json({ error: "Failed to update subject" });
    }
  });

  // Get subjects for a specific class
  app.get('/api/admin/classes/:classId/subjects', authenticate, requireAdmin, async (req, res) => {
    try {
      const { classId } = req.params;
      const actor = (req as any).user;
      if (actor.role === 'sub-admin') {
        const cls = await storage.getClassById(classId);
        if (!cls) return res.status(404).json({ error: 'Class not found' });
        if (!actor.schoolId || cls.schoolId !== actor.schoolId) {
          return res.status(403).json({ error: "Access denied to this school's data" });
        }
      }
      const session = typeof req.query.session === 'string' ? req.query.session : undefined;
      const subjects = await storage.getClassSubjects(classId, session);
      res.json(subjects);
    } catch (error) {
      console.error("Get class subjects error:", error);
      res.status(500).json({ error: "Failed to fetch class subjects" });
    }
  });

  // Admin routes - Assign subject to class
  app.post('/api/admin/classes/:classId/subjects/:subjectId', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { classId, subjectId } = req.params;
      await storage.assignSubjectToClass(classId, subjectId);
      const cls = await storage.getClassById(classId);
      await logActivity(req, { action: 'assign_subject_to_class', entityType: 'subject', entityId: subjectId, schoolId: cls?.schoolId ?? null, newData: { classId, subjectId } });
      res.json({ message: "Subject assigned to class successfully" });
    } catch (error) {
      console.error("Assign subject error:", error);
      res.status(400).json({ error: "Failed to assign subject to class" });
    }
  });

  // Alternative endpoint for subject assignment (used by overview tab)
  app.post('/api/admin/classes/assign-subject', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { classId, subjectId } = req.body;
      await storage.assignSubjectToClass(classId, subjectId);
      const cls = await storage.getClassById(classId);
      await logActivity(req, { action: 'assign_subject_to_class', entityType: 'subject', entityId: subjectId, schoolId: cls?.schoolId ?? null, newData: { classId, subjectId } });
      res.json({ message: "Subject assigned to class successfully" });
    } catch (error) {
      console.error("Assign subject error:", error);
      res.status(400).json({ error: "Failed to assign subject to class" });
    }
  });

  // Bulk subject assignments: optimistic concurrency prevents overwriting another admin's changes.
  app.post('/api/admin/classes/bulk-subjects', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { classIds, subjectIds, mode, expected } = req.body ?? {};
      if (!Array.isArray(classIds) || !Array.isArray(subjectIds) ||
          !classIds.length || classIds.length > 100 ||
          new Set(classIds).size !== classIds.length ||
          new Set(subjectIds).size !== subjectIds.length ||
          !classIds.every((id: unknown) => typeof id === 'string') ||
          !subjectIds.every((id: unknown) => typeof id === 'string') ||
          !['add', 'replace'].includes(mode) || !expected || typeof expected !== 'object') {
        return res.status(400).json({ error: 'Invalid assignment request' });
      }
      const knownSubjects = new Set((await storage.getAllSubjects()).map(s => s.id));
      if (subjectIds.some((id: string) => !knownSubjects.has(id))) {
        return res.status(400).json({ error: 'Unknown subject' });
      }
      const actor = (req as any).user;
      const snapshots: Array<{ classId: string; current: string[]; target: string[]; schoolId: string | null }> = [];
      for (const classId of classIds as string[]) {
        const cls = await storage.getClassById(classId);
        if (!cls) return res.status(404).json({ error: 'Class not found' });
        if (actor.role === 'sub-admin' && (!actor.schoolId || cls.schoolId !== actor.schoolId)) {
          return res.status(403).json({ error: "Access denied to this school's data" });
        }
        const current = (await storage.getClassSubjects(classId)).map(s => s.id).sort();
        const supplied = expected[classId];
        if (!Array.isArray(supplied) || supplied.some((x: unknown) => typeof x !== 'string') ||
            JSON.stringify([...supplied].sort()) !== JSON.stringify(current)) {
          return res.status(409).json({ error: 'Subject assignments changed. Refresh and review before saving.', classId });
        }
        const target = [...new Set(mode === 'add' ? [...current, ...subjectIds] : subjectIds)] as string[];
        snapshots.push({ classId, current, target, schoolId: cls.schoolId });
      }
      for (const item of snapshots) {
        for (const id of item.target.filter(id => !item.current.includes(id))) {
          await storage.assignSubjectToClass(item.classId, id);
        }
        for (const id of item.current.filter(id => !item.target.includes(id))) {
          await storage.removeSubjectFromClass(item.classId, id);
        }
        await logActivity(req, { action: 'bulk_assign_class_subjects', entityType: 'class', entityId: item.classId,
          schoolId: item.schoolId, previousData: { subjectIds: item.current }, newData: { subjectIds: item.target, mode } });
      }
      res.json({ updated: snapshots.length });
    } catch (error) {
      console.error('Bulk subject assignment error:', error);
      res.status(500).json({ error: 'Failed to update subject assignments' });
    }
  });

  // Remove subject from class without deleting scores or historical reports.
  app.delete('/api/admin/classes/:classId/subjects/:subjectId', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { classId, subjectId } = req.params;
      if (!z.string().uuid().safeParse(subjectId).success) {
        return res.status(400).json({ error: "Invalid subject ID" });
      }
      const actor = (req as any).user;
      const cls = await storage.getClassById(classId);
      if (!cls) return res.status(404).json({ error: "Class not found" });
      if (actor.role === 'sub-admin' && (!actor.schoolId || cls.schoolId !== actor.schoolId)) {
        return res.status(403).json({ error: "Access denied to this school's data" });
      }
      await storage.removeSubjectFromClass(classId, subjectId);
      await logActivity(req, { action: 'remove_subject_from_class', entityType: 'subject', entityId: subjectId, schoolId: cls.schoolId, previousData: { classId, subjectId } });
      res.json({ message: "Subject removed from class. Recorded scores and historical reports are preserved." });
    } catch (error) {
      console.error("Remove subject error:", error);
      if ((error as { code?: string })?.code === '55P03') {
        return res.status(409).json({ error: "Subject records are being updated. Refresh and retry." });
      }
      res.status(500).json({ error: "Unable to safely remove the subject. Refresh the class assignments before retrying." });
    }
  });

  // Update class ignore-attendance flag
  app.patch('/api/admin/classes/:classId/settings', authenticate, requireAdmin, async (req, res) => {
    try {
      const { classId } = req.params;
      const actor = (req as any).user;

      // Sub-admins may only modify classes that belong to their own school
      if (actor.role === 'sub-admin') {
        const cls = await storage.getClassById(classId);
        if (!cls || cls.schoolId !== actor.schoolId) {
          return res.status(403).json({ error: "Access denied" });
        }
      }

      const { ignoreAttendance } = req.body;
      if (typeof ignoreAttendance === 'boolean') {
        await storage.updateClassIgnoreAttendance(classId, ignoreAttendance);
        const cls = await storage.getClassById(classId);
        await logActivity(req, { action: 'update_class_settings', entityType: 'class', schoolId: cls?.schoolId ?? null, newData: { classId, ignoreAttendance } });
      }
      res.json({ message: "Class settings updated successfully" });
    } catch (error) {
      console.error("Update class settings error:", error);
      res.status(500).json({ error: "Failed to update class settings" });
    }
  });

  // Update per-class subject name override
  app.patch('/api/admin/classes/:classId/subjects/:subjectId/name', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { classId, subjectId } = req.params;
      const { customName } = req.body;
      await storage.updateClassSubjectCustomName(classId, subjectId, customName ?? null);
      const cls = await storage.getClassById(classId);
      await logActivity(req, { action: 'rename_class_subject', entityType: 'subject', entityId: subjectId, schoolId: cls?.schoolId ?? null, newData: { classId, subjectId, customName: customName ?? null } });
      res.json({ message: "Class subject name updated successfully" });
    } catch (error) {
      console.error("Update class subject name error:", error);
      res.status(500).json({ error: "Failed to update class subject name" });
    }
  });

  // Users routes (main admin only - sub-admins cannot access user management)
  app.get('/api/admin/users', authenticate, requirePermission('tab_users'), async (req, res) => {
    try {
      const actor = (req as any).user;
      const adminOnly = req.query.adminOnly === 'true';
      const users = await storage.getAllUsers(adminOnly);
      // The account-management screen must include teachers even when adminOnly is requested.
      const teacherAccounts = adminOnly && actor.role === 'admin'
        ? (await storage.getAllUsers(false)).filter(u => u.role === 'teacher')
        : [];
      const accounts = [...users, ...teacherAccounts.filter(t => !users.some(u => u.id === t.id))];
      // Sub-admins with the Users permission can manage other sub-admins/students
      // within their own school only — never main admin accounts or other schools' users.
      const visibleUsers = actor.role === 'sub-admin'
        ? accounts.filter(u => u.role !== 'admin' && u.schoolId === actor.schoolId)
        : accounts;
      const sanitizedUsers = visibleUsers.map(({ password, passwordUpdatedAt, ...user }) => user);
      res.json(sanitizedUsers);
    } catch (error) {
      console.error("Error fetching users:", error);
      res.status(500).json({ error: "Failed to fetch users" });
    }
  });

  // Update user (main admin, or sub-admin with Users permission managing non-admin accounts)
  app.put('/api/admin/users/:id', authenticate, requirePermission('tab_users'), async (req, res) => {
    try {
      const actor = (req as any).user;
      const { id } = req.params;
      const { firstName, lastName, email, schoolId, isActive, password } = req.body;
      
      // Check if user exists
      const existingUser = await storage.getUserById(id);
      if (!existingUser) {
        return res.status(404).json({ error: 'User not found' });
      }

      if (actor.role !== 'admin' && existingUser.role === 'student' && req.body.isActive !== undefined && req.body.isActive !== existingUser.isActive) {
        return res.status(403).json({ error: 'Only the Main Admin can change student account status.' });
      }

      if (actor.role === 'sub-admin' && existingUser.role === 'admin') {
        return res.status(403).json({ error: 'Access denied' });
      }
      if (actor.role === 'sub-admin' && existingUser.schoolId !== actor.schoolId) {
        return res.status(403).json({ error: 'Cannot manage users outside your school' });
      }
      if (actor.role === 'sub-admin' && schoolId !== undefined && schoolId !== existingUser.schoolId) {
        return res.status(403).json({ error: 'Sub-admins cannot change a user\'s school' });
      }
      
      // Prepare update data
      const updateData: any = {
        firstName,
        lastName,
        email,
        isActive
      };
      
      // Only main admin can reassign a sub-admin's schoolId
      if (actor.role === 'admin' && existingUser.role === 'sub-admin' && schoolId !== undefined) {
        updateData.schoolId = schoolId;
      }
      
      // Teacher assignments may only be changed by the main admin.
      if ('assignedClassId' in req.body || 'assignedClassIds' in req.body || (existingUser.role === 'teacher' && schoolId !== undefined && schoolId !== existingUser.schoolId)) {
        if (actor.role !== 'admin' || existingUser.role !== 'teacher') return res.status(403).json({ error: 'Only main admins can assign teacher classes' });
        const nextSchoolId = schoolId !== undefined ? schoolId : existingUser.schoolId;
        try {
          Object.assign(updateData, await validateTeacherClassAssignment(nextSchoolId, req.body, existingUser), { schoolId: nextSchoolId });
        } catch (error: any) {
          return res.status(400).json({ error: error.message });
        }
      }

      // Update user profile
      const updatedUser = await storage.updateUserProfile(id, updateData);
      
      // Update password if provided
      if (password) {
        await storage.updateUserPassword(id, password);
      }

      await logActivity(req, {
        action: 'update_user',
        entityType: 'user',
        entityId: id,
        schoolId: existingUser.schoolId,
        previousData: sanitizeUserForAudit(existingUser),
        newData: { ...sanitizeUserForAudit(updatedUser), ...(password ? { passwordChanged: true } : {}) },
      });

      res.json(updatedUser);
    } catch (error) {
      console.error("Error updating user:", error);
      res.status(500).json({ error: "Failed to update user" });
    }
  });

  // PATCH user (main admin, or sub-admin with Users permission managing non-admin accounts) - for partial updates like password changes
  app.patch('/api/admin/users/:id', authenticate, requirePermission('tab_users'), async (req, res) => {
    try {
      const actor = (req as any).user;
      const { id } = req.params;
      const { password, ...otherData } = req.body;
      
      // Check if user exists
      const existingUser = await storage.getUserById(id);
      if (!existingUser) {
        return res.status(404).json({ error: 'User not found' });
      }

      if (actor.role !== 'admin' && existingUser.role === 'student' && req.body.isActive !== undefined && req.body.isActive !== existingUser.isActive) {
        return res.status(403).json({ error: 'Only the Main Admin can change student account status.' });
      }

      if (actor.role === 'sub-admin' && existingUser.role === 'admin') {
        return res.status(403).json({ error: 'Access denied' });
      }
      if (actor.role === 'sub-admin' && existingUser.schoolId !== actor.schoolId) {
        return res.status(403).json({ error: 'Cannot manage users outside your school' });
      }
      if (actor.role === 'sub-admin' && 'role' in otherData && otherData.role !== existingUser.role) {
        return res.status(403).json({ error: 'You cannot change a user\'s role' });
      }
      if (actor.role === 'sub-admin' && 'permissions' in otherData) {
        return res.status(403).json({ error: 'Only main admins can change permissions' });
      }
      if (actor.role === 'sub-admin' && 'schoolId' in otherData && otherData.schoolId !== existingUser.schoolId) {
        return res.status(403).json({ error: 'Sub-admins cannot change a user\'s school' });
      }

      // Sub-admins may only edit a limited, safe field set — everything else
      // (schoolId, role, permissions, id, etc.) is stripped from the payload
      // even if it matches the existing value, preventing any smuggled fields.
      let updatePayload = otherData;
      if (actor.role === 'sub-admin') {
        const allowedFields = ['firstName', 'lastName', 'email', 'isActive'];
        updatePayload = Object.fromEntries(
          Object.entries(otherData).filter(([key]) => allowedFields.includes(key))
        );
      }
      
      if (actor.role === 'admin' && existingUser.role === 'teacher' && ('assignedClassId' in updatePayload || 'assignedClassIds' in updatePayload || 'schoolId' in updatePayload)) {
        const nextSchoolId = updatePayload.schoolId !== undefined ? updatePayload.schoolId : existingUser.schoolId;
        try {
          Object.assign(updatePayload, await validateTeacherClassAssignment(nextSchoolId, updatePayload, existingUser));
        } catch (error: any) {
          return res.status(400).json({ error: error.message });
        }
      }
      if (actor.role === 'admin' && existingUser.role !== 'teacher' && (updatePayload.assignedClassId != null || updatePayload.assignedClassIds != null)) return res.status(400).json({ error: 'Class assignment is only for teachers' });

      if (actor.role === 'admin' && existingUser.role === 'teacher' && 'permissions' in updatePayload) {
        try { updatePayload.permissions = validateTeacherPermissions(updatePayload.permissions); }
        catch (error: any) { return res.status(400).json({ error: error.message }); }
      }

      // Apply profile and assignment changes even when a new password is supplied.
      if (Object.keys(updatePayload).length > 0) {
        const updatedUser = await storage.updateUserProfile(id, updatePayload);
        if (password) await storage.updateUserPassword(id, password);
        await logActivity(req, {
          action: 'update_user',
          entityType: 'user',
          entityId: id,
          schoolId: updatedUser.schoolId,
          previousData: sanitizeUserForAudit(existingUser),
          newData: { ...sanitizeUserForAudit(updatedUser), ...(password ? { passwordChanged: true } : {}) },
        });
        res.json(sanitizeUserForAudit(updatedUser));
      } else if (password) {
        await storage.updateUserPassword(id, password);
        await logActivity(req, {
          action: 'change_user_password',
          entityType: 'user',
          entityId: id,
          schoolId: existingUser.schoolId,
          newData: { passwordChanged: true },
        });
        res.json({ message: 'Password updated successfully' });
      } else {
        res.status(400).json({ error: 'No data provided for update' });
      }
    } catch (error) {
      console.error("Error updating user:", error);
      res.status(500).json({ error: "Failed to update user" });
    }
  });

  // Delete user (main admin, or sub-admin with Users/Students-delete permission for non-admin accounts)
  app.delete('/api/admin/users/:id', authenticate, async (req, res) => {
    try {
      const actor = (req as any).user;
      const { id } = req.params;
      
      // Prevent deletion of admin users
      const user = await storage.getUserById(id);
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }
      
      if (user.role === 'admin') {
        return res.status(403).json({ error: 'Cannot delete admin users' });
      }
      if (actor.role === 'sub-admin' && user.schoolId !== actor.schoolId) {
        return res.status(403).json({ error: 'Cannot manage users outside your school' });
      }

      if (user.role === 'student' && actor.role !== 'admin') {
        return res.status(403).json({ error: 'Only the Main Admin can delete students.' });
      }
      const requiredPermission = user.role === 'student' ? 'students_delete' : 'tab_users';
      if (!hasPermission(actor.role, actor.permissions, requiredPermission)) {
        return res.status(403).json({ error: 'You do not have permission to delete this user' });
      }
      
      // Write the audit entry BEFORE deleting: if the audit trail cannot be
      // persisted, the deletion is aborted (audit-before-mutation ordering).
      await storage.createActivityLog({
        action: 'delete_user',
        entityType: 'user',
        entityId: id,
        userId: actor.id,
        actorRole: actor.role,
        actorName: [actor.firstName, actor.lastName].filter(Boolean).join(' ') || actor.email || null,
        schoolId: user.schoolId ?? null,
        previousData: sanitizeUserForAudit(user),
        newData: null,
        ipAddress: req.ip || null,
      });
      await storage.deleteUser(id);
      res.json({ message: 'User deleted successfully' });
    } catch (error) {
      console.error('Error deleting user:', error);
      res.status(500).json({ error: 'Failed to delete user' });
    }
  });

  app.post('/api/admin/users', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const userData = insertUserSchema.parse(req.body);
      const newUser = await storage.createUser(userData);
      await logActivity(req, {
        action: 'create_user',
        entityType: 'user',
        entityId: newUser.id,
        schoolId: newUser.schoolId,
        newData: sanitizeUserForAudit(newUser),
      });
      res.json(newUser);
    } catch (error) {
      console.error("Create user error:", error);
      res.status(400).json({ error: "Failed to create user" });
    }
  });

  // Set a sub-admin's tab/feature permissions (Task #152) - main admin only.
  // Sub-admins can never edit permissions, including their own, to prevent self-escalation.
  app.patch('/api/admin/users/:id/permissions', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const targetUser = await storage.getUserById(id);
      if (!targetUser) {
        return res.status(404).json({ error: 'User not found' });
      }
      if (!['sub-admin', 'teacher'].includes(targetUser.role)) {
        return res.status(400).json({ error: 'Permissions can only be set for sub-admin or teacher accounts' });
      }

      const permissions = targetUser.role === 'teacher'
        ? validateTeacherPermissions(req.body.permissions)
        : validatePermissions(req.body.permissions);
      const updated = await storage.updateUserPermissions(id, permissions);
      await logActivity(req, {
        action: 'update_user_permissions',
        entityType: 'user',
        entityId: id,
        schoolId: targetUser.schoolId,
        previousData: { permissions: targetUser.permissions },
        newData: { permissions },
      });
      const { password, passwordUpdatedAt, ...sanitized } = updated as any;
      res.json(sanitized);
    } catch (error: any) {
      console.error('Error updating user permissions:', error);
      res.status(400).json({ error: error.message || 'Failed to update permissions' });
    }
  });

  // One explicit main-admin action grants the two existing reporting permissions
  // to every teacher, regardless of school or client-side account filters.
  app.post('/api/admin/teachers/enable-report-access', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const permissions = validateTeacherPermissions(["report_comments_teacher_access", "teacher_attendance_access"]);
      // One atomic SQL update. Preserve all other account fields and roles.
      const affected = await db.update(users)
        .set({ permissions })
        .where(eq(users.role, 'teacher'))
        .returning({ id: users.id });
      await logActivity(req, {
        action: 'update_user_permissions',
        entityType: 'user',
        newData: { operation: 'enable_report_access_all_teachers', permissions, count: affected.length, teacherIds: affected.map(row => row.id) },
      });
      res.json({ count: affected.length });
    } catch (error) {
      console.error("Error enabling report access for teachers:", error);
      res.status(500).json({ error: "Could not confirm the bulk permission update. Refresh and retry." });
    }
  });

  // Create sub-admin (with school assignment) - main admin only
  app.post('/api/admin/create-sub-admin', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { firstName, lastName, email, password, schoolId } = req.body;
      
      if (!firstName || !lastName || !email || !password || !schoolId) {
        return res.status(400).json({ error: "All fields are required" });
      }

      // Check if user already exists
      const existingUser = await storage.getUserByEmail(email);
      if (existingUser) {
        return res.status(409).json({ error: "User with this email already exists" });
      }

      const userData = {
        firstName,
        lastName,
        email,
        password,
        role: 'sub-admin' as const,
        schoolId,
        isActive: true
      };

      const newUser = await storage.createUser(userData);
      await logActivity(req, {
        action: 'create_sub_admin',
        entityType: 'user',
        entityId: newUser.id,
        schoolId: newUser.schoolId,
        newData: sanitizeUserForAudit(newUser),
      });
      res.json(newUser);
    } catch (error) {
      console.error("Create sub-admin error:", error);
      res.status(400).json({ error: "Failed to create sub-admin" });
    }
  });

  // Create main admin (no school assignment) - main admin only
  app.post('/api/admin/create-main-admin', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { firstName, lastName, email, password } = req.body;
      
      if (!firstName || !lastName || !email || !password) {
        return res.status(400).json({ error: "All fields are required" });
      }

      // Check if user already exists
      const existingUser = await storage.getUserByEmail(email);
      if (existingUser) {
        return res.status(409).json({ error: "User with this email already exists" });
      }

      const userData = {
        firstName,
        lastName,
        email,
        password,
        role: 'admin' as const,
        schoolId: null, // Main admins have access to all schools
        isActive: true
      };

      const newUser = await storage.createUser(userData);
      await logActivity(req, {
        action: 'create_main_admin',
        entityType: 'user',
        entityId: newUser.id,
        schoolId: null,
        newData: sanitizeUserForAudit(newUser),
      });
      res.json(newUser);
    } catch (error) {
      console.error("Create main admin error:", error);
      res.status(400).json({ error: "Failed to create main admin" });
    }
  });

  // === PASSWORD MANAGEMENT ROUTES ===
  
  // Change user password (main admin only)
  app.patch('/api/admin/users/:id/password', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { newPassword } = req.body;
      
      if (!newPassword || newPassword.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long' });
      }
      
      // Check if user exists
      const user = await storage.getUserById(id);
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }
      
      // Update password
      await storage.updateUserPassword(id, newPassword);
      
      // Log the password change for audit
      console.log(`Password changed for user ${user.email} by admin ${req.user?.email}`);
      await logActivity(req, {
        action: 'change_user_password',
        entityType: 'user',
        entityId: id,
        schoolId: user.schoolId,
        newData: { passwordChanged: true },
      });
      
      res.json({ message: 'Password updated successfully' });
    } catch (error) {
      console.error('Error changing password:', error);
      res.status(500).json({ error: 'Failed to update password' });
    }
  });

  // Request password reset
  app.post('/api/auth/request-password-reset', async (req, res) => {
    try {
      const { email } = req.body;
      
      if (!email) {
        return res.status(400).json({ error: 'Email is required' });
      }
      
      // Always return success to avoid user enumeration
      res.json({ message: 'If an account with that email exists, you will receive a password reset link.' });
      
      // Check if user exists (but don't reveal this to the client)
      const user = await storage.getUserByEmail(email);
      if (!user) {
        console.log(`Password reset requested for non-existent email: ${email}`);
        return; // Silent fail to prevent user enumeration
      }
      
      // Generate reset token
      const resetToken = await storage.createPasswordResetToken(user.id);
      
      // Send password reset email
      await emailService.sendPasswordResetEmail(email, resetToken);
      
      console.log(`Password reset email sent to ${email}`);
      
    } catch (error) {
      console.error('Error requesting password reset:', error);
      // Still return success to avoid revealing errors
      res.json({ message: 'If an account with that email exists, you will receive a password reset link.' });
    }
  });

  // Reset password with token
  app.post('/api/auth/reset-password', async (req, res) => {
    try {
      const { token, newPassword } = req.body;
      
      if (!token || !newPassword) {
        return res.status(400).json({ error: 'Token and new password are required' });
      }
      
      if (newPassword.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters long' });
      }
      
      // Verify and use the reset token
      const userId = await storage.verifyAndUsePasswordResetToken(token);
      if (!userId) {
        return res.status(400).json({ error: 'Invalid or expired reset token' });
      }
      
      // Update the password
      await storage.updateUserPassword(userId, newPassword);
      
      console.log(`Password reset completed for user ID: ${userId}`);
      
      res.json({ message: 'Password reset successful' });
    } catch (error) {
      console.error('Error resetting password:', error);
      res.status(500).json({ error: 'Failed to reset password' });
    }
  });

  // School logo upload route
  app.post('/api/admin/schools/logo', authenticate, requireAdmin, async (req, res) => {
    try {
      const { schoolId, logoUrl } = req.body;
      
      if (!schoolId || !logoUrl) {
        return res.status(400).json({ error: "School ID and logo URL are required" });
      }

      const updatedSchool = await storage.updateSchoolLogo(schoolId, logoUrl);
      await logActivity(req, { action: 'update_school_logo', entityType: 'school', entityId: schoolId, schoolId, newData: { logoUrl } });
      res.json(updatedSchool);
    } catch (error) {
      console.error("Logo upload error:", error);
      res.status(400).json({ error: "Failed to upload logo" });
    }
  });

  // Principal signature upload route
  app.post('/api/admin/schools/signature', authenticate, requireAdmin, async (req, res) => {
    try {
      const { schoolId, signatureUrl } = req.body;
      
      if (!schoolId || !signatureUrl) {
        return res.status(400).json({ error: "School ID and signature URL are required" });
      }

      // Normalize the raw upload URL to a served /objects/... path and mark it
      // publicly readable so report-card <img> tags (no auth headers) can load it.
      const objectStorageService = new ObjectStorageService();
      const objectPath = await objectStorageService.trySetObjectEntityAclPolicy(
        signatureUrl,
        {
          owner: (req as any).user.id,
          visibility: "public",
        },
      );

      const updatedSchool = await storage.updateSchoolPrincipalSignature(schoolId, objectPath);
      await logActivity(req, { action: 'update_school_signature', entityType: 'school', entityId: schoolId, schoolId, newData: { signaturePath: objectPath } });
      res.json(updatedSchool);
    } catch (error) {
      console.error("Signature upload error:", error);
      res.status(400).json({ error: "Failed to upload signature" });
    }
  });

  // Admin routes - Student management
  app.post('/api/admin/students', authenticate, requirePermission('tab_students'), async (req, res) => {
    try {
      const { 
        firstName, 
        lastName, 
        middleName,
        email, 
        password, 
        classId,
        dateOfBirth,
        age,
        gender,
        profileImage,
        parentWhatsApp,
        address,
        schoolId: requestSchoolId,
        clientRequestId,
      } = req.body;

      // Idempotency: if a student already exists for this clientRequestId, return it
      // instead of inserting a duplicate. Protects against offline-queue replays of a
      // request that actually succeeded server-side but timed out client-side.
      // Authorization: re-assert school ownership on the existing record so a
      // leaked/guessed clientRequestId can never expose another school's student.
      if (clientRequestId && typeof clientRequestId === 'string') {
        const existing = await storage.getStudentByClientRequestId(clientRequestId);
        if (existing) {
          const callerSchoolId = (req as any).user?.schoolId;
          const callerRole = (req as any).user?.role;
          const existingClass = await storage.getClassById(existing.classId);
          if ((callerRole === 'sub-admin' || callerRole === 'bursar') && callerSchoolId && existingClass?.schoolId !== callerSchoolId) {
            return res.status(403).json({ error: "Not allowed" });
          }
          const existingUser = await storage.getUserById(existing.userId);
          return res.json({
            message: "Student already created (idempotent replay)",
            user: existingUser,
            student: existing,
            studentId: existing.studentId,
            idempotent: true,
          });
        }
      }
      
      // Required fields validation (email is now optional)
      if (!firstName || !lastName || !password || !classId || !parentWhatsApp) {
        return res.status(400).json({ error: "Required fields: firstName, lastName, password, classId, parentWhatsApp" });
      }

      // Get the school ID - for sub-admins use their schoolId, for main admin get it from request or class
      const user = (req as any).user;
      let schoolId: string;
      
      if (user.role === 'admin') {
        // Main admin: use provided schoolId or get from class
        if (requestSchoolId) {
          schoolId = requestSchoolId;
        } else {
          const classData = await storage.getClassById(classId);
          if (!classData) {
            return res.status(400).json({ error: "Invalid class selected" });
          }
          schoolId = classData.schoolId!;
        }
      } else {
        // Sub-admin: use their assigned school
        schoolId = user.schoolId;
      }

      const registrationClass = await storage.getClassById(classId);
      if (!registrationClass || registrationClass.schoolId !== schoolId) return res.status(403).json({ error: 'Class does not belong to the selected school' });
      const registrationHistory = studentHistoryContext(req, 'registration');
      if (registrationHistory.admissionCategory && registrationHistory.admissionCategory !== (req.body.studentType === 'returning' ? 'returning' : 'new')) return res.status(400).json({ error: 'Admission category must match the registration category' });
      // Validate single words only (no spaces allowed for names)
      if (firstName.includes(' ') || lastName.includes(' ') || (middleName && middleName.includes(' '))) {
        return res.status(400).json({ error: "Names must be single words without spaces" });
      }

      // Student ID will be auto-generated by createStudent with gap-filling logic
      // Generate placeholder email (will update after student ID is generated)
      const tempEmail = email || `temp${Date.now()}@student.local`;

      // First create the user account with temp email
      const userData = insertUserSchema.parse({
        firstName,
        lastName,
        middleName,
        email: tempEmail,
        password,
        role: 'student',
        schoolId: schoolId
      });
      
      const newUser = await storage.createUser(userData);
      
      // Sub-admins may only register new students. Returning-student registration
      // is a higher-stakes action reserved for the Main Admin.
      if (req.body.studentType === 'returning' && user.role !== 'admin') {
        // Clean up the orphan user we already created before rejecting.
        await storage.deleteUser(newUser.id).catch(() => {});
        return res.status(403).json({ error: "Sub-admins cannot register returning students. Only the Main Admin can register a student as Returning." });
      }

      // Then create the student record - studentId will be auto-generated with gap-filling
      const studentData = insertStudentSchema.parse({
        userId: newUser.id,
        classId,
        // Don't pass studentId - let createStudent auto-generate it with gap-filling logic
        dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
        age: age ? parseInt(age) : null,
        profileImage: profileImage || null,
        gender: gender || null,
        parentWhatsapp: parentWhatsApp,
        address: address || '',
        clientRequestId: clientRequestId || null,
        studentType: req.body.studentType === 'returning' ? 'returning' : 'new',
      });

      let student;
      try {
        student = await storage.createStudent(studentData, registrationHistory);
        if (student.userId !== newUser.id) {
          await storage.deleteUser(newUser.id);
          const existingUser = await storage.getUserById(student.userId);
          return res.json({ message: 'Student already created (idempotent replay)', user: existingUser, student, studentId: student.studentId, idempotent: true });
        }
      } catch (err: any) {
        // Always clean up the just-created orphan user — there is no scenario where
        // we want a user row without a matching student row from this endpoint.
        // This covers (a) parallel replay racing on the unique index and (b) any
        // other student-insert failure mid-request.
        try { await storage.deleteUser(newUser.id); } catch { /* noop */ }

        // If the failure was the idempotency unique-index race, the parallel request
        // already created the canonical student — return it as the idempotent result.
        const isUniqueViolation = err?.code === '23505' || /uniq_students_client_request_id/i.test(err?.message || '');
        if (clientRequestId && isUniqueViolation) {
          const existing = await storage.getStudentByClientRequestId(clientRequestId);
          if (existing) {
            const callerSchoolId = (req as any).user?.schoolId;
            const callerRole = (req as any).user?.role;
            const existingClass = await storage.getClassById(existing.classId);
            if ((callerRole === 'sub-admin' || callerRole === 'bursar') && callerSchoolId && existingClass?.schoolId !== callerSchoolId) {
              return res.status(403).json({ error: "Not allowed" });
            }
            const existingUser = await storage.getUserById(existing.userId);
            return res.json({
              message: "Student already created (idempotent replay)",
              user: existingUser,
              student: existing,
              studentId: existing.studentId,
              idempotent: true,
            });
          }
        }
        throw err;
      }
      
      // Update email if it was a placeholder
      if (!email) {
        const finalEmail = `${student.studentId.replace('/', '')}@student.local`;
        await storage.updateUserProfile(newUser.id, { email: finalEmail });
        newUser.email = finalEmail;
      }
      
      await logActivity(req, {
        action: 'create_student',
        entityType: 'student',
        entityId: student.id,
        schoolId,
        newData: { studentId: student.studentId, firstName, lastName, middleName, classId, gender },
      });

      res.json({ 
        message: "Student created successfully",
        user: newUser, 
        student,
        studentId: student.studentId
      });
    } catch (error: any) {
      console.error("Create student error:", error);
      res.status(error instanceof StudentHistoryError ? error.status : error instanceof z.ZodError ? 400 : 500).json({ error: error.message || "Failed to create student" });
    }
  });

  // Update student details (admin only)
  app.get('/api/admin/students/:id/history', authenticate, requirePermission('tab_students'), async (req, res) => {
    try {
      const id = z.string().uuid().parse(req.params.id);
      const actor = (req as any).user;
      if (actor.role !== 'admin' && !actor.schoolId) return res.status(403).json({ error: 'A school assignment is required' });
      const events = await db.select().from(studentStatusEvents).where(and(
        eq(studentStatusEvents.studentId, id),
        actor.role === 'admin' ? undefined : eq(studentStatusEvents.schoolId, actor.schoolId),
      )).orderBy(studentStatusEvents.sequence);
      res.json({ studentId: id, events, admissionVerified: events.some(e => e.eventType === 'admission' && e.periodVerified && e.dateVerified) });
    } catch (error) {
      res.status(error instanceof z.ZodError ? 400 : 500).json({ error: 'Failed to fetch student history' });
    }
  });

  app.get('/api/admin/student-population-snapshots', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const filters = z.object({ schoolId: z.string().uuid().optional(), session: z.string().regex(/^\d{4}\/\d{4}$/).optional(), term: z.enum(['First Term','Second Term','Third Term']).optional() }).parse(req.query);
      const snapshots = await db.select().from(studentPopulationSnapshots).where(and(
        filters.schoolId ? eq(studentPopulationSnapshots.schoolId, filters.schoolId) : undefined,
        filters.session ? eq(studentPopulationSnapshots.session, filters.session) : undefined,
        filters.term ? eq(studentPopulationSnapshots.term, filters.term) : undefined,
      )).orderBy(desc(studentPopulationSnapshots.capturedAt));
      res.json({ snapshots, missingPeriodsAreUnknown: true });
    } catch (error) {
      res.status(error instanceof z.ZodError ? 400 : 500).json({ error: 'Failed to fetch population snapshots' });
    }
  });

  app.patch('/api/admin/students/:id', authenticate, requirePermission('tab_students'), async (req, res) => {
    try {
      const { id } = req.params;
      const updateData = req.body;
      if ((req as any).user.role !== 'admin' && (updateData.isActive !== undefined || updateData.status !== undefined)) {
        return res.status(403).json({ error: 'Only the Main Admin can change student account or enrolment status.' });
      }
      const mutationHistory = studentHistoryContext(req);
      if (Object.prototype.hasOwnProperty.call(updateData, 'studentType')) {
        if ((req as any).user.role !== 'admin') return res.status(403).json({ error: 'Only the Main Admin can change student type.' });
        if (updateData.studentType !== 'returning') return res.status(400).json({ error: 'This action only changes a student to Returning (Old Student).' });
      }

      if (updateData.isActive !== undefined && typeof updateData.isActive !== 'boolean') return res.status(400).json({ error: 'isActive must be a boolean' });
      if (updateData.status !== undefined && !['active','withdrawn','graduated'].includes(updateData.status)) return res.status(400).json({ error: 'Invalid student status' });
      const user = (req as any).user;

      // Snapshot for the activity log (before state)
      const studentBefore = await storage.getStudent(id);

      // For sub-admins, verify the student belongs to their school
      if (user.role === 'sub-admin') {
        // Get student with class information to access schoolId
        const studentResult = await db
          .select()
          .from(students)
          .leftJoin(classes, eq(students.classId, classes.id))
          .where(eq(students.id, id))
          .limit(1);
        
        const studentWithClass = studentResult[0];
        if (!studentWithClass || !studentWithClass.classes || studentWithClass.classes.schoolId !== user.schoolId) {
          return res.status(403).json({ error: 'Cannot update student from different school' });
        }
      }
      
      if (updateData.classId) {
        const destination = await storage.getClassById(updateData.classId);
        if (!destination?.schoolId) return res.status(400).json({ error: 'Class must belong to a school' });
        if (user.role !== 'admin' && destination.schoolId !== user.schoolId) return res.status(403).json({ error: 'Cannot transfer students outside your school' });
      }

      // Handle date conversion properly and filter out non-student fields
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { firstName, lastName, middleName, email, isActive, id: _bodyId, userId: _userId, studentId: _studentNumber, statusSession: _statusSession, statusTerm: _statusTerm, clientRequestId: _requestId, reason: _reason, admissionDate: _admissionDate, admissionTerm: _admissionTerm, admissionSession: _admissionSession, admissionCategory: _admissionCategory, admissionClassId: _admissionClassId, ...studentOnlyData } = updateData;
      
      const allowedStudentFields = new Set(['classId','dateOfBirth','age','gender','profileImage','parentWhatsapp','address','status','discount','studentType']);
      Object.keys(studentOnlyData).forEach(key => { if (!allowedStudentFields.has(key)) delete studentOnlyData[key]; });
      // Convert date string to Date object if provided
      if (studentOnlyData.dateOfBirth && typeof studentOnlyData.dateOfBirth === 'string') {
        studentOnlyData.dateOfBirth = new Date(studentOnlyData.dateOfBirth);
      }

      // Validate discount: must be a non-negative number when provided.
      if (studentOnlyData.discount !== undefined && studentOnlyData.discount !== null && studentOnlyData.discount !== '') {
        const discountResult = z.coerce.number().min(0, "Discount cannot be negative").safeParse(studentOnlyData.discount);
        if (!discountResult.success) {
          return res.status(400).json({ error: "Discount must be a non-negative number" });
        }
        studentOnlyData.discount = discountResult.data;
      }
      
      // Handle integer fields - convert empty strings to null/undefined
      if (studentOnlyData.age === '' || studentOnlyData.age === null) {
        studentOnlyData.age = undefined;
      } else if (typeof studentOnlyData.age === 'string' && studentOnlyData.age.trim() !== '') {
        studentOnlyData.age = parseInt(studentOnlyData.age, 10);
      }
      
      // Clean up other empty string fields
      Object.keys(studentOnlyData).forEach(key => {
        if (studentOnlyData[key] === '') {
          studentOnlyData[key] = undefined;
        }
      });
      
      // ── Sub-admin name-change interception ──────────────────────────────────
      // Sub-admins cannot apply name edits directly — queue a pending request for
      // the Main Admin to review. Non-name fields (email, class, etc.) are still
      // applied immediately; the pending flag is returned in the response so the
      // client can show the appropriate confirmation message.
      let nameChangePending = false;
      if (user.role === 'sub-admin' &&
          (firstName !== undefined || lastName !== undefined || middleName !== undefined)) {
        const studentForName = await storage.getStudent(id);
        const currentUserRec = studentForName?.userId
          ? await storage.getUserById(studentForName.userId)
          : null;
        const actuallyChanged = !!(currentUserRec && (
          (firstName  !== undefined && firstName  !== currentUserRec.firstName) ||
          (lastName   !== undefined && lastName   !== currentUserRec.lastName) ||
          (middleName !== undefined && (middleName || null) !== (currentUserRec.middleName ?? null))
        ));
        if (actuallyChanged && currentUserRec && studentForName) {
          const classForSchool = await storage.getClassById(studentForName.classId);
          await storage.createNameChangeRequest({
            studentId: id,
            schoolId: classForSchool?.schoolId ?? null,
            requestedBy: user.id,
            oldFirstName:  currentUserRec.firstName,
            oldLastName:   currentUserRec.lastName,
            oldMiddleName: currentUserRec.middleName ?? null,
            newFirstName:  firstName  ?? currentUserRec.firstName,
            newLastName:   lastName   ?? currentUserRec.lastName,
            newMiddleName: middleName !== undefined
              ? (middleName || null)
              : (currentUserRec.middleName ?? null),
          });
          await logActivity(req, {
            action: 'name_change_request_submitted',
            entityType: 'student',
            entityId: id,
            schoolId: classForSchool?.schoolId ?? undefined,
            newData: {
              requestedFirstName:  firstName,
              requestedLastName:   lastName,
              requestedMiddleName: middleName,
            },
          });
          nameChangePending = true;
        }
      }

      // Update user fields if provided (name fields skipped for sub-admins — handled above)
      const applyFirst  = nameChangePending ? undefined : firstName;
      const applyLast   = nameChangePending ? undefined : lastName;
      const applyMiddle = nameChangePending ? undefined : middleName;
      if (applyFirst !== undefined || applyLast !== undefined || applyMiddle !== undefined || email !== undefined) {
        const student = await storage.getStudent(id);
        if (student && student.userId) {
          const userUpdateData: any = {};
          if (applyFirst  !== undefined) userUpdateData.firstName  = applyFirst;
          if (applyLast   !== undefined) userUpdateData.lastName   = applyLast;
          if (applyMiddle !== undefined) userUpdateData.middleName = applyMiddle;
          if (email    !== undefined) userUpdateData.email    = email;
          
          // Update the user record directly in database
          await db.update(users)
            .set(userUpdateData)
            .where(eq(users.id, student.userId));
        }
      }
      
      // Update student fields (only when there are actual student-table columns to change)
      let updatedStudent;
      const studentOnlyKeys = Object.keys(studentOnlyData).filter(k => studentOnlyData[k] !== undefined);
      if (studentOnlyKeys.length > 0 || isActive !== undefined) {
        updatedStudent = await storage.updateStudent(id, studentOnlyData, mutationHistory, isActive);
      } else {
        updatedStudent = await storage.getStudent(id);
      }

      // Distinguish status changes (activate/deactivate/withdraw) from plain edits
      const newStatus = (updateData as any).status;
      const statusChanged = newStatus && studentBefore && newStatus !== (studentBefore as any).status;
      const studentClass = (studentBefore as any)?.classId ? await storage.getClassById((studentBefore as any).classId) : undefined;
      await logActivity(req, {
        action: statusChanged ? `student_status_${newStatus}` : 'update_student',
        entityType: 'student',
        entityId: id,
        schoolId: studentClass?.schoolId ?? undefined,
        previousData: studentBefore ?? null,
        newData: { ...updateData, ...(updateData.password ? { password: '[redacted]' } : {}) },
      });

      if (nameChangePending) {
        // 202 Accepted: other fields were applied but the name change is pending approval.
        return res.status(202).json({
          ...updatedStudent,
          pending: true,
          pendingMessage: "Name change submitted for approval by the Main Admin.",
        });
      }
      res.json(updatedStudent);
    } catch (error: any) {
      console.error('Error updating student:', error);
      res.status(error instanceof StudentHistoryError ? error.status : error instanceof z.ZodError ? 400 : 500).json({ error: error instanceof StudentHistoryError ? error.message : 'Failed to update student' });
    }
  });

  // ── Name-change request endpoints (Task #234) ────────────────────────────

  // List name-change requests. Main Admin sees all (optionally filtered by school);
  // sub-admins see only their own school's requests.
  app.get('/api/admin/name-change-requests', authenticate, requirePermission('tab_students'), async (req, res) => {
    try {
      const user = (req as any).user;
      const status  = req.query.status  as string | undefined;
      const schoolId = user.role === 'admin'
        ? (req.query.schoolId as string | undefined)
        : user.schoolId;
      const requests = await storage.getNameChangeRequests({ schoolId, status });
      res.json(requests);
    } catch (error) {
      console.error('Error fetching name change requests:', error);
      res.status(500).json({ error: 'Failed to fetch name change requests' });
    }
  });

  // Approve or reject a name-change request (Main Admin only).
  app.patch('/api/admin/name-change-requests/:id', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const { action, reviewerNotes } = req.body;
      const user = (req as any).user;

      if (action !== 'approved' && action !== 'rejected') {
        return res.status(400).json({ error: 'action must be "approved" or "rejected"' });
      }

      // Fetch the specific request (with student userId) so we can apply the name on approval.
      const reqResult = await db.execute(sql`
        SELECT r.id, r.status, r.school_id, r.student_id,
               r.new_first_name  AS "newFirstName",
               r.new_last_name   AS "newLastName",
               r.new_middle_name AS "newMiddleName",
               s.user_id AS "studentUserId"
        FROM student_name_change_requests r
        JOIN students s ON r.student_id = s.id
        WHERE r.id = ${id}
          AND r.status = 'pending'
      `);
      const reqRows = ((reqResult as any).rows ?? reqResult) as any[];

      if (reqRows.length === 0) {
        return res.status(404).json({ error: 'Name change request not found or already reviewed' });
      }

      const row = reqRows[0];
      const reviewed = await storage.reviewNameChangeRequest(id, {
        action,
        reviewedBy: user.id,
        reviewerNotes,
        newFirstName:  row.newFirstName,
        newLastName:   row.newLastName,
        newMiddleName: row.newMiddleName,
        studentUserId: row.studentUserId,
      });

      await logActivity(req, {
        action: `name_change_request_${action}`,
        entityType: 'student',
        entityId: row.student_id,
        schoolId: row.school_id,
        newData: {
          action,
          reviewerNotes,
          ...(action === 'approved' ? {
            appliedFirstName:  row.newFirstName,
            appliedLastName:   row.newLastName,
            appliedMiddleName: row.newMiddleName,
          } : {}),
        },
      });

      // Invalidate caches that include student names.
      res.json(reviewed);
    } catch (error) {
      console.error('Error reviewing name change request:', error);
      res.status(500).json({ error: 'Failed to review name change request' });
    }
  });

  // ─────────────────────────────────────────────────────────────────────────

  app.get('/api/admin/classes/:classId/students', authenticate, requirePermission('tab_students'), async (req, res) => {
    try {
      const { classId } = req.params;
      const actor = (req as any).user;
      const requestedClass = await storage.getClassById(classId);
      if (!requestedClass) return res.status(404).json({ error: 'Class not found' });
      if (actor.role === 'sub-admin' && requestedClass.schoolId !== actor.schoolId) return res.status(403).json({ error: 'Access denied to this school' });
      const students = await storage.getStudentsByClass(classId);
      res.json(students);
    } catch (error) {
      console.error("Get students error:", error);
      res.status(500).json({ error: "Failed to fetch students" });
    }
  });

  // Get all students (admin only, school-aware)
  app.get('/api/admin/students/inactive', authenticate, requirePermission('students_view_withdrawn'), async (req, res) => {
    try {
      const user = (req as any).user;
      const schoolId = req.query.schoolId as string || user.schoolId;
      if (user.role === 'sub-admin' && schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Access denied to this school's data" });
      }
      const inactiveStudents = await storage.getInactiveStudentsWithDetails(schoolId);
      res.json(inactiveStudents);
    } catch (error) {
      console.error("Get inactive students error:", error);
      res.status(500).json({ error: "Failed to fetch inactive students" });
    }
  });

  app.get('/api/admin/students', authenticate, requirePermission('tab_students'), async (req, res) => {
    try {
      const user = (req as any).user;
      const schoolId = req.query.schoolId as string || user.schoolId;
      
      // Sub-admin can only see their school's students
      if (user.role === 'sub-admin' && schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Access denied to this school's data" });
      }
      
      const students = await storage.getAllStudentsWithDetails(schoolId);
      res.json(students);
    } catch (error) {
      console.error("Get all students error:", error);
      res.status(500).json({ error: "Failed to fetch students" });
    }
  });

  // Download Excel template for batch student upload
  app.get('/api/admin/students/batch-template/:classId', authenticate, requirePermission('tab_students'), async (req, res) => {
    try {
      const { classId } = req.params;
      
      // Get class info
      const classInfo = await storage.getClassById(classId);
      if (!classInfo) {
        return res.status(404).json({ error: "Class not found" });
      }

      // Create Excel template with columns
      const templateData = [
        {
          'First Name': 'John',
          'Last Name': 'Doe',
          'Middle Name': 'Michael',
          'Email (Optional)': 'john.doe@example.com',
          'Date of Birth (DD/MM/YYYY)': '15/01/2010',
          'Gender (M/F)': 'M',
          'Parent WhatsApp': '08012345678',
          'Address': '123 Main Street, City'
        }
      ];

      // Create workbook
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(templateData);
      
      // Set column widths
      ws['!cols'] = [
        { wch: 15 }, // First Name
        { wch: 15 }, // Last Name
        { wch: 15 }, // Middle Name
        { wch: 25 }, // Email
        { wch: 25 }, // Date of Birth
        { wch: 15 }, // Gender
        { wch: 20 }, // Parent WhatsApp
        { wch: 30 }  // Address
      ];

      XLSX.utils.book_append_sheet(wb, ws, 'Students');

      // Generate buffer
      const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

      // Set headers for download
      res.set({
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="batch_students_template_${classInfo.name.replace(/\s+/g, '_')}.xlsx"`,
        'Content-Length': buffer.length
      });

      res.send(buffer);

    } catch (error) {
      console.error("Batch template download error:", error);
      res.status(500).json({ error: "Failed to generate template" });
    }
  });

  // Bulk student upload from Excel
  app.post('/api/admin/students/batch-upload', authenticate, requirePermission('tab_students'), upload.single('file'), async (req, res) => {
    try {
      const { classId } = req.body;

      if (!classId) {
        return res.status(400).json({ error: "Class ID is required" });
      }

      if (!req.file) {
        return res.status(400).json({ error: "Excel file is required" });
      }

      // Every batch-imported student shares this initial password so
      // students/parents can recall it easily. Configurable via
      // DEFAULT_STUDENT_PASSWORD, falling back to the standing default.
      const defaultStudentPassword = process.env.DEFAULT_STUDENT_PASSWORD || 'password@123';

      const user = (req as any).user;
      
      // Get class info to determine school
      const classInfo = await storage.getClassById(classId);
      if (!classInfo) {
        return res.status(404).json({ error: "Class not found" });
      }

      // Sub-admin can only upload to their school
      if (user.role === 'sub-admin' && classInfo.schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Access denied to this school's data" });
      }

      const schoolId = classInfo.schoolId!;

      const targetClass = await storage.getClassById(classId);
      if (!targetClass) return res.status(404).json({ error: 'Class not found' });
      if (user.role === 'sub-admin' && targetClass.schoolId !== user.schoolId) return res.status(403).json({ error: 'Access denied to this school' });
      if (!hasPermission(user.role, user.permissions, 'tab_scores')) return res.status(403).json({ error: 'Scores permission required' });

      // Parse Excel file
      const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      const data = XLSX.utils.sheet_to_json(worksheet);

      if (!data || data.length === 0) {
        return res.status(400).json({ error: "Excel file is empty" });
      }

      const results = {
        successful: [] as any[],
        failed: [] as any[]
      };

      const batchKey = studentImportKey(classId, data as Record<string, unknown>[]);
      const batchHistory = studentHistoryContext(req, 'registration');
      // Stable file content + school class + row index, never names as identities.
      for (const [rowIndex, row] of Array.from((data as any[]).entries())) {
        const rowKey = `student-import:${batchKey}:${rowIndex}`;
        const existing = await storage.getStudentByClientRequestId(rowKey);
        if (existing) {
          const existingClass = await storage.getClassById(existing.classId);
          if (user.role !== 'admin' && existingClass?.schoolId !== user.schoolId) {
            results.failed.push({ row, error: 'This previously imported student now belongs to another school' });
            continue;
          }
          results.successful.push({ studentId: existing.studentId, idempotent: true });
          continue;
        }
        try {
          const firstName = row['First Name']?.toString().trim();
          const lastName = row['Last Name']?.toString().trim();
          const middleName = row['Middle Name']?.toString().trim() || '';
          const emailInput = row['Email (Optional)']?.toString().trim() || row['Email']?.toString().trim(); // Support both column names
          const dateOfBirthStr = row['Date of Birth (DD/MM/YYYY)']?.toString().trim();
          const gender = row['Gender (M/F)']?.toString().trim();
          const parentWhatsApp = row['Parent WhatsApp']?.toString().trim();
          const address = row['Address']?.toString().trim() || '';

          // Validate required fields (email is now optional)
          if (!firstName || !lastName || !parentWhatsApp) {
            results.failed.push({
              row,
              error: "Missing required fields (First Name, Last Name, Parent WhatsApp)"
            });
            continue;
          }

          // Validate names (single words only)
          if (firstName.includes(' ') || lastName.includes(' ') || (middleName && middleName.includes(' '))) {
            results.failed.push({
              row,
              error: "Names must be single words without spaces"
            });
            continue;
          }

          // Parse date of birth (DD/MM/YYYY)
          let dateOfBirth: Date | null = null;
          if (dateOfBirthStr) {
            const parts = dateOfBirthStr.split('/');
            if (parts.length === 3) {
              const day = parseInt(parts[0]);
              const month = parseInt(parts[1]) - 1; // Month is 0-indexed
              const year = parseInt(parts[2]);
              dateOfBirth = new Date(year, month, day);
            }
          }

          // Calculate age if date of birth is provided
          let age: number | null = null;
          if (dateOfBirth && !isNaN(dateOfBirth.getTime())) {
            const today = new Date();
            age = today.getFullYear() - dateOfBirth.getFullYear();
            const monthDiff = today.getMonth() - dateOfBirth.getMonth();
            if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dateOfBirth.getDate())) {
              age--;
            }
          }

          // Create user with default password (using temp email for now)
          const tempEmail = emailInput || `temp_${Date.now()}_${Math.random()}@student.local`;
          const userData = insertUserSchema.parse({
            firstName,
            lastName,
            middleName,
            email: tempEmail,
            password: defaultStudentPassword,
            role: 'student',
            schoolId: schoolId
          });

          const newUser = await storage.createUser(userData);

          // Create student record (studentId will be auto-generated with gap-filling logic)
          const studentData = insertStudentSchema.parse({
            userId: newUser.id,
            classId,
            // studentId is NOT provided - let createStudent auto-generate with gap-filling
            dateOfBirth: dateOfBirth,
            age: age,
            profileImage: null,
            gender: gender || null,
            parentWhatsapp: parentWhatsApp,
            address: address,
            clientRequestId: rowKey,
            studentType: 'new', // bulk-imported students are new by default
          });

          let student;
          try {
            student = await storage.createStudent(studentData, { ...batchHistory, requestId: rowKey, admissionCategory: 'new' });
            if (student.userId !== newUser.id) await storage.deleteUser(newUser.id);
          } catch (error) {
            await storage.deleteUser(newUser.id);
            throw error;
          }

          // Update user email with actual student ID if no email was provided
          if (!emailInput) {
            const actualEmail = `${student.studentId.replace('/', '')}@student.local`;
            await storage.updateUserProfile(student.userId, { email: actualEmail });
          }

          results.successful.push({
            studentId: student.studentId,
            name: formatStudentName({ firstName, middleName, lastName }),
            email: emailInput || `${student.studentId.replace('/', '')}@student.local`
          });

        } catch (error: any) {
          results.failed.push({
            row,
            error: error.message || "Failed to create student"
          });
        }
      }

      await logActivity(req, {
        action: 'batch_upload_students',
        entityType: 'student',
        schoolId,
        newData: {
          classId,
          className: classInfo.name,
          successful: results.successful.length,
          failed: results.failed.length,
        },
      });
      res.json({
        message: `Batch upload complete. ${results.successful.length} successful, ${results.failed.length} failed.`,
        results
      });

    } catch (error: any) {
      console.error("Batch upload error:", error);
      res.status(500).json({ error: error.message || "Failed to process batch upload" });
    }
  });

  // Get class subjects (admin only)
  app.get('/api/admin/classes/:classId/subjects', authenticate, requireAdmin, async (req, res) => {
    try {
      const { classId } = req.params;
      const session = typeof req.query.session === 'string' ? req.query.session : undefined;
      const subjects = await storage.getClassSubjects(classId, session);
      res.json(subjects);
    } catch (error) {
      console.error("Get class subjects error:", error);
      res.status(500).json({ error: "Failed to fetch class subjects" });
    }
  });

  // Overall score-entry progress for ONE class and academic period.
  // One unit = one confirmed assessment component (CA1, CA2 or exam).
  // Legacy zero placeholders require confirmation; genuine recorded zeros count.
  // Both the selected-class bar and the class picker call one calculation,
  // so their percentages cannot disagree.
  const calculateClassScoreEntryProgress = async (
    classId: string,
    term: string,
    session: string,
    schoolId: string | null,
    academicOverride?: { currentSession: string | null; currentTerm: string | null },
    rosterOverride?: Awaited<ReturnType<typeof storage.getStudentsByClass>>,
  ) => {
      const academicInfo = academicOverride ?? await storage.getCurrentAcademicInfo(schoolId || undefined);
      const historical = !!academicInfo.currentSession &&
        (academicInfo.currentSession !== session || academicInfo.currentTerm !== term);
      const [assignedSubjects, roster, storedScores, registrations] = await Promise.all([
        storage.getClassSubjects(classId, session),
        rosterOverride ?? (historical
          ? storage.getStudentsByClassTermSession(classId, term, session)
          : storage.getStudentsByClass(classId)),
        db.select({
          studentId: assessments.studentId,
          subjectId: assessments.subjectId,
          firstCA: assessments.firstCA,
          secondCA: assessments.secondCA,
          exam: assessments.exam,
          confirmedZeroMask: assessments.confirmedZeroMask,
        }).from(assessments).where(and(
          eq(assessments.classId, classId),
          eq(assessments.term, term),
          eq(assessments.session, session),
        )),
        db.select({
          studentId: studentSubjectRegistrations.studentId,
          subjectIds: studentSubjectRegistrations.subjectIds,
        }).from(studentSubjectRegistrations).where(and(
          eq(studentSubjectRegistrations.classId, classId),
          eq(studentSubjectRegistrations.session, session),
        )),
      ]);

      const studentIds = new Set(roster.map(student => student.id));
      const optionalEnrolment = new Map<string, Set<string>>();
      for (const registration of registrations) {
        if (!studentIds.has(registration.studentId)) continue;
        for (const subjectId of registration.subjectIds) {
          if (!optionalEnrolment.has(subjectId)) optionalEnrolment.set(subjectId, new Set());
          optionalEnrolment.get(subjectId)!.add(registration.studentId);
        }
      }
      const scoredComponents = new Map<string, Set<string>>();
      for (const row of storedScores) {
        if (!studentIds.has(row.studentId)) continue;
        const key = row.studentId + ':' + row.subjectId;
        const fields = scoredComponents.get(key) || new Set<string>();
        for (const field of SCORE_FIELDS) if (isRecordedScore(row, field)) fields.add(field);
        scoredComponents.set(key, fields);
      }
      let expectedRecords = 0;
      let savedRecords = 0;
      const subjectsProgress = assignedSubjects.map(subject => {
        const eligibleIds = subject.isOptional
          ? optionalEnrolment.get(subject.id) || new Set<string>()
          : studentIds;
        const expected = eligibleIds.size * SCORE_FIELDS.length;
        let saved = 0;
        for (const id of eligibleIds) {
          saved += scoredComponents.get(id + ':' + subject.id)?.size ?? 0;
        }
        expectedRecords += expected;
        savedRecords += saved;
        return {
          subjectId: subject.id,
          subjectName: subject.name,
          isOptional: subject.isOptional,
          expectedRecords: expected,
          savedRecords: saved,
          percent: completionPercent(saved, expected),
        };
      });
      return {
        classId, term, session, historical,
        studentCount: studentIds.size,
        subjectCount: assignedSubjects.length,
        expectedRecords, savedRecords,
        percent: completionPercent(savedRecords, expectedRecords),
        subjects: subjectsProgress,
      };
  };

  // Main-admin-only, read-only completion report for all branches.
  app.get('/api/admin/assessment-progress', authenticate, requireMainAdmin, async (req, res) => {
    const { term, session } = req.query;
    if (typeof term !== 'string' || typeof session !== 'string' || !validAttendancePeriod(term, session)) {
      return res.status(400).json({ error: 'Select a valid term and session' });
    }
    try {
      const [schoolRows, classRows, setting, attendanceRows, commentRows, ratingRows] = await Promise.all([
        storage.getAllSchools(),
        db.select({ id: classes.id, name: classes.name, schoolId: classes.schoolId, sortOrder: classes.sortOrder, ignoreAttendance: classes.ignoreAttendance }).from(classes),
        storage.getSetting(attendanceTotalKey(term, session)),
        db.select({ classId: attendanceProgressTable.classId, studentId: attendanceProgressTable.studentId, totalDays: attendanceProgressTable.totalDays, presentDays: attendanceProgressTable.presentDays, absentDays: attendanceProgressTable.absentDays }).from(attendanceProgressTable).where(and(eq(attendanceProgressTable.term, term), eq(attendanceProgressTable.session, session))),
        db.select({ classId: studentReportComments.classId, studentId: studentReportComments.studentId, teacherCommentId: studentReportComments.teacherCommentId }).from(studentReportComments).where(and(eq(studentReportComments.term, term), eq(studentReportComments.session, session))),
        db.select({ classId: ratingProgressTable.classId, studentId: ratingProgressTable.studentId, attendancePunctuality: ratingProgressTable.attendancePunctuality, neatnessOrganization: ratingProgressTable.neatnessOrganization, respectPoliteness: ratingProgressTable.respectPoliteness, participationTeamwork: ratingProgressTable.participationTeamwork, responsibility: ratingProgressTable.responsibility }).from(ratingProgressTable).where(and(eq(ratingProgressTable.term, term), eq(ratingProgressTable.session, session))),
      ]);
      const totalSchoolDays = readAttendanceTotal(setting?.value);
      const report: AssessmentProgressReport = { term, session, totalSchoolDays, generatedAt: '', schools: [] };
      for (const school of schoolRows) {
        const academic = await storage.getCurrentAcademicInfo(school.id);
        const historical = !!academic.currentSession && (academic.currentSession !== session || academic.currentTerm !== term);
        const schoolClasses = classRows.filter(cls => cls.schoolId === school.id)
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));
        const branch: AssessmentProgressReport['schools'][number] = { schoolId: school.id, schoolName: school.name, classes: [] };
        // Keep DB load bounded and reuse exactly the same roster for all four metrics.
        for (let i = 0; i < schoolClasses.length; i += 3) {
          const batch = await Promise.all(schoolClasses.slice(i, i + 3).map(async cls => {
            const roster = historical ? await storage.getStudentsByClassTermSession(cls.id, term, session) : await storage.getStudentsByClass(cls.id);
            const ids = new Set(roster.map(student => student.id));
            const score = await calculateClassScoreEntryProgress(cls.id, term, session, school.id, academic, roster);
            const classCode = resolveReportCommentClassCode(cls.id, cls.name);
            return { classId: cls.id, className: cls.name, studentCount: ids.size, historical,
              scores: progressCount(score.savedRecords, score.expectedRecords),
              attendance: cls.ignoreAttendance ? null : countRecordedStudents(ids, attendanceRows.filter(row => row.classId === cls.id), row => validRecordedAttendance(row, totalSchoolDays)),
              comments: countRecordedStudents(ids, commentRows.filter(row => row.classId === cls.id), row => !!row.teacherCommentId && !!validateReportCommentId(row.teacherCommentId, classCode, 'teacher')),
              ratings: countRecordedStudents(ids, ratingRows.filter(row => row.classId === cls.id), validRecordedRating),
              commentLibraryAvailable: getReportCommentOptions(classCode, 'teacher').length > 0,
            };
          }));
          branch.classes.push(...batch);
        }
        report.schools.push(branch);
      }
      report.generatedAt = new Date().toISOString();
      res.set('Cache-Control', 'no-store');
      res.json(report);
    } catch (error) {
      console.error('Assessment completion report failed:', error);
      res.status(500).json({ error: 'Unable to load assessment progress' });
    }
  });

  // One request for the class picker, rather than a browser request per class.
  // School isolation is checked before any progress data is queried.
  app.get('/api/admin/score-entry/classes-progress', authenticate, requirePermission('tab_scores'), async (req, res) => {
    try {
      const actor = (req as any).user;
      const { term, session, schoolId: requestedSchoolId } = req.query as Record<string, string>;
      if (!term || !session) return res.status(400).json({ error: "Term and session are required" });
      if (actor.role !== "admin" && actor.role !== "sub-admin") {
        return res.status(403).json({ error: "Admin access required" });
      }
      if (actor.role === "sub-admin" && requestedSchoolId && requestedSchoolId !== actor.schoolId) {
        return res.status(403).json({ error: "School is outside your access" });
      }
      const schoolId: string | undefined = actor.role === "sub-admin"
        ? actor.schoolId : requestedSchoolId;
      if (!schoolId) return res.status(400).json({ error: "Select a school first" });
      const classRows = await db.select({ id: classes.id, schoolId: classes.schoolId })
        .from(classes).where(eq(classes.schoolId, schoolId));
      const academicInfo = await storage.getCurrentAcademicInfo(schoolId);
      const results: Array<{ classId: string; percent: number; expectedRecords: number }> = [];
      // Cap concurrent query groups to avoid flooding PostgreSQL on busy schools.
      for (let i = 0; i < classRows.length; i += 5) {
        const batch = await Promise.all(classRows.slice(i, i + 5).map(async cls => {
          const value = await calculateClassScoreEntryProgress(cls.id, term, session, cls.schoolId, academicInfo);
          return { classId: value.classId, percent: value.percent, expectedRecords: value.expectedRecords };
        }));
        results.push(...batch);
      }
      res.json({ term, session, classes: results });
    } catch (error) {
      console.error("Failed to load class picker progress:", error);
      res.status(500).json({ error: "Unable to load score entry percentages" });
    }
  });

  app.get('/api/admin/score-entry/class-progress', authenticate, requirePermission('tab_scores'), async (req, res) => {
    try {
      const { classId, term, session } = req.query as Record<string, string>;
      if (!classId || !term || !session) {
        return res.status(400).json({ error: "Class, term and academic session are required" });
      }
      const actor = (req as any).user;
      const cls = await storage.getClassById(classId);
      if (!cls || (actor.role === 'sub-admin' && actor.schoolId !== cls.schoolId)) {
        return res.status(403).json({ error: "Class is outside your school" });
      }
      const progress = await calculateClassScoreEntryProgress(classId, term, session, cls.schoolId);
      res.json(progress);
    } catch (error) {
      console.error("Class score-entry progress error:", error);
      res.status(500).json({ error: "Unable to calculate class score-entry progress" });
    }
  });

  // Subject-scoped score-entry roster. Mandatory subjects include all students,
  // optional SS2/SS3 subjects include registered students only. Old scored rows
  // are surfaced separately for reconciliation, never silently erased.
  app.get('/api/admin/score-entry/roster', authenticate, requirePermission('tab_scores'), async (req, res) => {
    try {
      const { classId, subjectId, session } = req.query as Record<string, string>;
      if (!classId || !subjectId || !session) return res.status(400).json({ error: "classId, subjectId and session are required" });
      const actor = (req as any).user;
      const cls = await storage.getClassById(classId);
      if (!cls || (actor.role === 'sub-admin' && actor.schoolId !== cls.schoolId)) {
        return res.status(403).json({ error: "Class is outside your school" });
      }
      const [classStudents, eligibility, subjectList] = await Promise.all([
        storage.getStudentsByClass(classId),
        storage.getScoreSubjectRegistration(classId, subjectId, session),
        storage.getClassSubjects(classId, session),
      ]);
      if (!subjectList.some(subject => subject.id === subjectId)) {
        return res.status(404).json({ error: "Subject is not assigned to this class" });
      }
      const allowed = new Set(eligibility.studentIds);
      const eligibleStudents = classStudents.filter(st => !eligibility.isOptional || allowed.has(st.id));
      const missing = classStudents.filter(st => eligibility.isOptional && !allowed.has(st.id));
      const existingRows = missing.length ? await db.select({
        studentId: assessments.studentId,
        firstCA: assessments.firstCA,
        secondCA: assessments.secondCA,
        exam: assessments.exam,
      }).from(assessments).where(and(
        eq(assessments.classId, classId),
        eq(assessments.subjectId, subjectId),
        eq(assessments.session, session),
        inArray(assessments.studentId, missing.map(st => st.id)),
      )) : [];
      const marked = new Set(existingRows.filter(row =>
        [row.firstCA, row.secondCA, row.exam].some(v => Number(v ?? 0) > 0)
      ).map(row => row.studentId));
      const brief = (st: typeof classStudents[number]) => ({
        id: st.id, studentId: st.studentId,
        name: [st.user.firstName, st.user.middleName, st.user.lastName].filter(Boolean).join(' '),
      });
      res.json({
        isOptional: eligibility.isOptional,
        classId, subjectId, session,
        students: eligibleStudents.map(brief),
        registeredStudentIds: eligibility.isOptional ? eligibility.studentIds : classStudents.map(st => st.id),
        needsRegistration: missing.filter(st => marked.has(st.id)).map(brief),
        needsRegistrationIds: [...marked],
      });
    } catch (error) {
      console.error("Score-entry roster error:", error);
      res.status(500).json({ error: "Failed to fetch score-entry roster" });
    }
  });

  app.get('/api/admin/report-subject-data', authenticate, requireAdmin, async (req, res) => {
    try {
      const {classId, session, term} = req.query;
      if (typeof classId !== 'string' || typeof session !== 'string' || typeof term !== 'string') {
        return res.status(400).json({error: 'Class, session and term are required'});
      }
      const actor = (req as any).user;
      if (!['tab_reports', 'tab_scores'].some(key => hasPermission(actor.role, actor.permissions, key))) {
        return res.status(403).json({error: 'Report or score access required'});
      }
      const cls = await storage.getClassById(classId);
      if (!cls) return res.status(404).json({error: 'Class not found'});
      if (actor.role === 'sub-admin' && actor.schoolId !== cls.schoolId) {
        return res.status(403).json({error: 'Access denied to this school'});
      }
      const preserved = await loadPreservedSubjectReport(classId, session, term);
      if (preserved) return res.json(preserved);
      const [subjects, scores] = await Promise.all([
        storage.getClassSubjects(classId, session),
        storage.getAssessmentsByClassTermSession(classId, term, session),
      ]);
      res.json({subjects, scores});
    } catch (error) {
      console.error('Report subject data error:', error);
      res.status(500).json({error: 'Failed to fetch report subject data'});
    }
  });

  // Get assessments for class and subject
  app.get('/api/admin/assessments', authenticate, requirePermission('tab_scores'), async (req, res) => {
    try {
      const { classId, subjectId, term, session } = req.query;
      if (typeof classId !== 'string' || !classId) return res.status(400).json({ error: 'classId is required' });
      const actor = (req as any).user;
      const requestedClass = await storage.getClassById(classId);
      if (!requestedClass) return res.status(404).json({ error: 'Class not found' });
      if (actor.role === 'sub-admin' && requestedClass.schoolId !== actor.schoolId) return res.status(403).json({ error: 'Access denied to this school' });
      const assessments = await storage.getClassAssessments(
        classId as string,
        subjectId as string,
        term as string,
        session as string
      );
      res.json(assessments);
    } catch (error) {
      console.error("Get class assessments error:", error);
      res.status(500).json({ error: "Failed to fetch assessments" });
    }
  });

  // Bulk score update endpoint
  app.post('/api/admin/scores/bulk-update', authenticate, requirePermission('tab_scores'), async (req, res) => {
    try {
      const { scores } = req.body;
      
      if (!scores || !Array.isArray(scores)) {
        console.error("Invalid scores data:", req.body);
        return res.status(400).json({ error: "Invalid scores data - expected array" });
      }
      
      // Authorize the entire batch before writing any scores. A single unauthorized
      // row must not cause partial updates to students in another school.
      const actor = (req as any).user;
      // Check every row before the first write, including offline replays.
      await assertAcademicWrite(db, actor, scores);
      const classCache = new Map<string, any>();
      for (const score of scores) {
        if (!score || typeof score.classId !== 'string' || typeof score.studentId !== 'string') {
          return res.status(400).json({ error: 'Each score requires a classId and studentId' });
        }
        let targetClass = classCache.get(score.classId);
        if (!targetClass) {
          targetClass = await storage.getClassById(score.classId);
          if (!targetClass) return res.status(400).json({ error: 'Invalid classId in score batch' });
          classCache.set(score.classId, targetClass);
        }
        if (actor.role === 'sub-admin' && targetClass.schoolId !== actor.schoolId) {
          return res.status(403).json({ error: 'Score batch contains a class outside your school' });
        }
        const [targetStudent] = await db.select({ classId: students.classId })
          .from(students).where(eq(students.id, score.studentId)).limit(1);
        if (!targetStudent || targetStudent.classId !== score.classId) {
          return res.status(400).json({ error: 'Score batch contains a student outside the specified class' });
        }
      }

      console.log(`Processing bulk score update for ${scores.length} students`);
      const results = [];
      const errors = [];
      
      for (let i = 0; i < scores.length; i++) {
        const scoreData = scores[i];
        try {
          // Validate required fields including term and session (critical for finding existing records)
          if (!scoreData.studentId || !scoreData.subjectId || !scoreData.classId) {
            throw new Error(`Missing required fields for score ${i}: studentId, subjectId, or classId`);
          }
          
          // Class restrictions apply to score-entry APIs, not only the UI.
          const scopedClass = await storage.getClassById(scoreData.classId);
          const actor = (req as any).user;
          if (!scopedClass || (actor.role === 'sub-admin' && scopedClass.schoolId !== actor.schoolId)) {
            throw new Error('Class is outside your school');
          }

          // CRITICAL: Validate term and session are not empty to prevent data loss
          if (!scoreData.term || !scoreData.session || scoreData.term === '' || scoreData.session === '') {
            throw new Error(`Missing term or session for score ${i} - cannot save without term/session to prevent data loss`);
          }
          
          const ca1 = Number(scoreData.firstCA ?? 0);
          const ca2 = Number(scoreData.secondCA ?? 0);
          const exam = Number(scoreData.exam ?? 0);
          if (![ca1, ca2, exam].every(Number.isInteger) ||
              ca1 < 0 || ca1 > 20 || ca2 < 0 || ca2 > 20 || exam < 0 || exam > 60) {
            throw new Error('CA1/CA2 must be 0–20 and exam must be 0–60');
          }
          const total = ca1 + ca2 + exam;
          const grade = calculateGrade(total).grade;
          
          const assessment = await storage.createOrUpdateAssessment({
            studentId: scoreData.studentId,
            subjectId: scoreData.subjectId,
            classId: scoreData.classId,
            term: scoreData.term,
            session: scoreData.session,
            firstCA: scoreData.firstCA == null ? undefined : ca1,
            secondCA: scoreData.secondCA == null ? undefined : ca2,
            exam: scoreData.exam == null ? undefined : exam,
            total,
            grade
          }, actor, scoreData.scoreEntryVersion === 2);
          results.push(assessment);
          console.log(`Successfully updated score for student ${scoreData.studentId}`);
        } catch (scoreError) {
          if (scoreError instanceof AcademicPeriodLocked) throw scoreError;
          console.error(`Error updating score for student ${scoreData.studentId}:`, scoreError);
          errors.push({
            studentId: scoreData.studentId,
            error: scoreError.message
          });
        }
      }
      
      if (errors.length > 0) {
        console.warn(`Bulk update completed with ${errors.length} errors:`, errors);
        return res.status(207).json({ 
          message: `${results.length} scores updated successfully, ${errors.length} failed`, 
          results, 
          errors 
        });
      }
      
      console.log(`Bulk score update completed successfully for ${results.length} students`);
      const scoresClass = scores[0]?.classId ? await storage.getClassById(scores[0].classId) : undefined;
      await logActivity(req, {
        action: 'update_scores',
        entityType: 'assessment',
        schoolId: scoresClass?.schoolId ?? undefined,
        newData: {
          count: results.length,
          classId: scores[0]?.classId,
          subjectId: scores[0]?.subjectId,
          term: scores[0]?.term,
          session: scores[0]?.session,
          studentIds: scores.map((s: any) => s.studentId),
        },
      });
      res.json({ message: "Scores updated successfully", results });
    } catch (error) {
      if (error instanceof AcademicPeriodLocked) return res.status(403).json({ code: "ACADEMIC_PERIOD_LOCKED", error: error.message });
      console.error("Bulk score update error:", error);
      res.status(500).json({ error: "Failed to update scores: " + error.message });
    }
  });

  // Student routes
  app.get('/api/student/school', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      if (user.role !== 'student') {
        return res.status(403).json({ error: "Student access required" });
      }
      const student = await storage.getStudentByUserId(user.id);
      if (!student || !student.class?.schoolId) {
        return res.status(404).json({ error: "Student school not found" });
      }
      const schools = await storage.getAllSchools();
      const school = schools.find(s => s.id === student.class.schoolId);
      if (!school) {
        return res.status(404).json({ error: "School not found" });
      }
      res.json({
        id: school.id,
        name: school.name,
        address: school.address,
        phone: school.phone,
        email: school.email,
        logoUrl: school.logoUrl,
        principalSignature: school.principalSignature,
      });
    } catch (error) {
      console.error("Get student school error:", error);
      res.status(500).json({ error: "Failed to fetch student school" });
    }
  });

  app.get('/api/student/profile', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      if (user.role !== 'student') {
        return res.status(403).json({ error: "Student access required" });
      }

      const student = await storage.getStudentByUserId(user.id);
      if (!student) {
        return res.status(404).json({ error: "Student profile not found" });
      }

      res.json(student);
    } catch (error) {
      console.error("Get student profile error:", error);
      res.status(500).json({ error: "Failed to fetch student profile" });
    }
  });

  app.get('/api/student/assessments', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      if (user.role !== 'student') {
        return res.status(403).json({ error: "Student access required" });
      }

      const { term = "First Term", session = "2024/2025", classId } = req.query;
      const student = await storage.getStudentByUserId(user.id);
      
      if (!student) {
        return res.status(404).json({ error: "Student profile not found" });
      }

      // Check if scores are published for this class/term/session
      const useClassId = classId as string || student.classId;
      res.setHeader("Cache-Control", "private, no-store");
      if (await isReportHidden(db, student.id, useClassId, term, session)) {
        return res.status(403).json({ error: "This report is not available" });
      }
      const isPublished = await storage.checkIfScoresPublished(
        useClassId,
        term as string,
        session as string
      );

      if (!isPublished) {
        return res.status(403).json({ 
          error: "Scores not yet published",
          message: "Your scores for this term have not been published yet. Please check back later."
        });
      }

      const preserved = await loadPreservedSubjectReport(useClassId, session as string, term as string);
      if (preserved) {
        const assigned = new Set(preserved.subjects.map(subject => subject.id));
        return res.json(preserved.scores.filter(score => score.studentId === student.id && assigned.has(score.subjectId)));
      }
      const assessments = await storage.getStudentAssessments(
        student.id, 
        term as string, 
        session as string,
        useClassId
      );
      
      res.json(assessments);
    } catch (error) {
      console.error("Get student assessments error:", error);
      res.status(500).json({ error: "Failed to fetch assessments" });
    }
  });

  // Academic sessions come from this student's results, independently of fees.
  app.get('/api/student/academic-sessions', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      if (user.role !== 'student') {
        return res.status(403).json({ error: "Student access required" });
      }
      const student = await storage.getStudentByUserId(user.id);
      if (!student) {
        return res.status(404).json({ error: "Student profile not found" });
      }
      const [assessmentSessions, reportSessions] = await Promise.all([
        db.selectDistinct({ session: assessments.session })
          .from(assessments).where(eq(assessments.studentId, student.id)),
        db.selectDistinct({ session: generatedReportCards.session })
          .from(generatedReportCards).where(eq(generatedReportCards.studentId, student.id)),
      ]);
      const sessions = Array.from(new Set(
        [...assessmentSessions, ...reportSessions].map(row => row.session).filter(Boolean)
      )).sort().reverse();
      res.json(sessions);
    } catch (error) {
      console.error("Get student academic sessions error:", error);
      res.status(500).json({ error: "Failed to fetch academic sessions" });
    }
  });

  // Report access is bound to the login, never to a student ID from the browser.
  app.get("/api/student/available-reports", authenticate, async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const actor = (req as any).user;
    if (actor.role !== "student") return res.status(403).json({ error: "Student access required" });
    try {
      const student = await storage.getStudentByUserId(actor.id);
      if (!student) return res.status(404).json({ error: "Student not found" });
      const rows = await availableReports(db, student.id);
      res.json(rows.map(({classId, className, term, session}) => ({classId, className, term, session})));
    } catch (error) {
      console.error("Student report list error:", error);
      res.status(500).json({ error: "Could not check report access" });
    }
  });

  app.get('/api/student/report-status', authenticate, async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const actor = (req as any).user;
    if (actor.role !== "student") return res.status(403).json({ error: "Student access required" });
    try {
      const {term, session, classId} = req.query;
      if (!term || !session) return res.status(400).json({error:"term and session are required"});
      const student = await storage.getStudentByUserId(actor.id);
      if (!student) return res.status(404).json({ error: "Student not found" });
      const match = (await availableReports(db, student.id)).find(r =>
        r.term === term && r.session === session && r.classId === (classId || student.classId));
      res.json({generated: !!match?.reportId, available: !!match});
    } catch (error) {
      console.error("Student report status error:", error);
      res.status(500).json({error:"Could not check report access"});
    }
  });

  app.get("/api/student/issued-report", authenticate, async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const actor = (req as any).user;
    if (actor.role !== "student") return res.status(403).json({ error: "Student access required" });
    try {
      const { classId, term, session } = req.query as Record<string, string>;
      if (!classId || !term || !session) return res.status(400).json({ error: "Class, term and session required" });
      const student = await storage.getStudentByUserId(actor.id);
      if (!student) return res.status(404).json({ error: "Student not found" });
      const match = (await availableReports(db, student.id)).find(r =>
        r.classId === classId && r.term === term && r.session === session);
      if (!match) return res.status(403).json({ error: "This report is not available" });
      const period = { studentId: student.id, classId, term, session };
      if (!match.reportId) {
        // Only a main-admin release for this exact student and period reaches this branch.
        // No saved report is created on a student's GET request.
        const { params, averageScore, totalScore } = await buildIssuedReport(period, { studentAccess: true });
        return res.json({ current: null, legacy: false, onlinePayload: { params, averageScore, totalScore } });
      }
      const version = await findCurrentIssuedVersion(match.reportId);
      const legacyPayload = !version ? await buildIssuedReport(period, { preview: true, legacy: true }) : null;
      res.json({ current: version, legacy: !version, legacyPayload });
    } catch (error) {
      if (error instanceof ReportIssueError) return res.status(409).json({error:"Your school is still completing this report."});
      console.error("Student issued report error:", error);
      res.status(500).json({ error: "Unable to retrieve issued report" });
    }
  });

  // Get student behavioral ratings
  app.get('/api/student/behavioral-ratings', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      if (user.role !== 'student') {
        return res.status(403).json({ error: "Student access required" });
      }

      const { term = "First Term", session = "2024/2025", classId } = req.query;
      const student = await storage.getStudentByUserId(user.id);
      
      if (!student) {
        return res.status(404).json({ error: "Student profile not found" });
      }

      const useClassId = classId as string || student.classId;
      res.setHeader("Cache-Control", "private, no-store");
      if (await isReportHidden(db, student.id, useClassId, term, session)) {
        return res.status(403).json({ error: "This report is not available" });
      }

      // Check if scores are published for this class/term/session
      const isPublished = await storage.checkIfScoresPublished(
        useClassId,
        term as string,
        session as string
      );

      if (!isPublished) {
        return res.status(403).json({ 
          error: "Scores not yet published",
          message: "Your scores for this term have not been published yet. Please check back later."
        });
      }

      const ratings = await storage.getNonAcademicRatingByStudent(
        student.id, 
        useClassId,
        term as string, 
        session as string
      );
      
      res.json(ratings);
    } catch (error) {
      console.error("Get student behavioral ratings error:", error);
      res.status(500).json({ error: "Failed to fetch behavioral ratings" });
    }
  });

  // Get student attendance (for student portal)
  app.get('/api/student/attendance', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      if (user.role !== 'student') {
        return res.status(403).json({ error: "Student access required" });
      }

      const { term, session, classId } = req.query;
      const student = await storage.getStudentByUserId(user.id);
      
      if (!student) {
        return res.status(404).json({ error: "Student profile not found" });
      }

      const useClassId = classId as string || student.classId;
      res.setHeader("Cache-Control", "private, no-store");
      if (await isReportHidden(db, student.id, useClassId, term, session)) {
        return res.status(403).json({ error: "This report is not available" });
      }

      const attendanceData = await storage.getAttendanceByStudent(
        student.id,
        term as string,
        session as string,
        useClassId
      );
      
      res.json(attendanceData || { presentDays: 0, absentDays: 0, totalDays: 0 });
    } catch (error) {
      console.error("Get student attendance error:", error);
      res.status(500).json({ error: "Failed to fetch attendance" });
    }
  });

  // Get class statistics (class average and position for each subject)
  app.get('/api/student/class-stats', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      if (user.role !== 'student') {
        return res.status(403).json({ error: "Student access required" });
      }

      const { term, session, classId } = req.query;
      const student = await storage.getStudentByUserId(user.id);
      
      if (!student) {
        return res.status(404).json({ error: "Student profile not found" });
      }

      const useClassId = classId as string || student.classId;
      res.setHeader("Cache-Control", "private, no-store");
      if (await isReportHidden(db, student.id, useClassId, term, session)) {
        return res.status(403).json({ error: "This report is not available" });
      }
      const enrolled = await storage.getStudentEnrolledClasses(student.id);
      if (!enrolled.some(c => c.id === useClassId)) {
        return res.status(403).json({ error: "Class is not in student's academic history" });
      }

      // Get all assessments for this class/term/session
      const allAssessments = (await loadPreservedSubjectReport(useClassId, session as string, term as string))?.scores ?? await storage.getAssessmentsByClassTermSession(
        useClassId,
        term as string,
        session as string
      );

      // Calculate class averages and positions for each subject
      const subjectStats: Record<string, { classAverage: number; position: number; totalStudents: number }> = {};
      
      // Group assessments by subject
      const subjectGroups: Record<string, { studentId: string; total: number }[]> = {};
      for (const assessment of allAssessments) {
        if (!subjectGroups[assessment.subjectId]) {
          subjectGroups[assessment.subjectId] = [];
        }
        subjectGroups[assessment.subjectId].push({
          studentId: assessment.studentId,
          total: Number(assessment.total) || 0
        });
      }

      // Calculate stats for each subject
      for (const [subjectId, scores] of Object.entries(subjectGroups)) {
        const totalStudents = scores.length;
        const sum = scores.reduce((acc, s) => acc + s.total, 0);
        const classAverage = totalStudents > 0 ? Math.round(sum / totalStudents) : 0;
        
        // Sort by total descending to find position
        const sorted = [...scores].sort((a, b) => b.total - a.total);
        const studentScore = scores.find(s => s.studentId === student.id);
        const position = studentScore
          ? 1 + scores.filter(s => s.total > studentScore.total).length
          : 0;
        
        subjectStats[subjectId] = { classAverage, position, totalStudents };
      }
      
      res.json(subjectStats);
    } catch (error) {
      console.error("Get class stats error:", error);
      res.status(500).json({ error: "Failed to fetch class statistics" });
    }
  });

  // Get class statistics (averages and per-student positions) for admin/sub-admin report card generation
  app.get('/api/admin/class-stats', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      if (user.role !== 'admin' && user.role !== 'sub-admin') {
        return res.status(403).json({ error: "Admin access required" });
      }

      const { term, session, classId, studentId } = req.query;
      if (!classId || !term || !session) {
        return res.status(400).json({ error: "classId, term, and session are required" });
      }

      const allAssessments = (await loadPreservedSubjectReport(classId as string, session as string, term as string))?.scores ?? await storage.getAssessmentsByClassTermSession(
        classId as string,
        term as string,
        session as string
      );

      const subjectStats: Record<string, { classAverage: number; position: number; totalStudents: number }> = {};
      const subjectGroups: Record<string, { studentId: string; total: number }[]> = {};

      for (const assessment of allAssessments) {
        if (!subjectGroups[assessment.subjectId]) {
          subjectGroups[assessment.subjectId] = [];
        }
        subjectGroups[assessment.subjectId].push({
          studentId: assessment.studentId,
          total: Number(assessment.total) || 0,
        });
      }

      for (const [subjectId, scores] of Object.entries(subjectGroups)) {
        const totalStudents = scores.length;
        const sum = scores.reduce((acc, s) => acc + s.total, 0);
        const classAverage = totalStudents > 0 ? Math.round(sum / totalStudents) : 0;
        const sorted = [...scores].sort((a, b) => b.total - a.total);
        const targetStudentId = studentId as string | undefined;
        const studentScore = scores.find(s => s.studentId === targetStudentId);
        const position = studentScore
          ? 1 + scores.filter(s => s.total > studentScore.total).length
          : 0;
        subjectStats[subjectId] = { classAverage, position, totalStudents };
      }

      res.json(subjectStats);
    } catch (error) {
      console.error("Get admin class stats error:", error);
      res.status(500).json({ error: "Failed to fetch class statistics" });
    }
  });

  // Teacher-only, class-scoped read endpoints. Do not grant teachers general
  // admin permissions: these endpoints independently validate school and class.
  const requireAssignedTeacherClass = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = (req as any).user;
      if (!actor || actor.role !== 'teacher' || !actor.schoolId) {
        return res.status(403).json({ error: 'Assigned teacher access required' });
      }
      const allowed = teacherClassIds(actor);
      const requestedClassId = selectTeacherClassId(actor, req.method === 'POST' ? req.body?.classId : (req.query.classId ?? allowed[0]));
      if (!requestedClassId) {
        return res.status(403).json({ error: 'You are not assigned to this class' });
      }
      const assignedClass = await storage.getClassById(requestedClassId);
      if (!assignedClass || assignedClass.schoolId !== actor.schoolId) {
        return res.status(403).json({ error: 'Invalid teacher class assignment' });
      }
      (req as any).assignedTeacherClass = assignedClass;
      next();
    } catch (error) {
      console.error('Teacher assignment check failed:', error);
      res.status(500).json({ error: 'Failed to validate teacher assignment' });
    }
  };

  // Teachers may read only published, generated reports for their assigned class.
  app.get('/api/teacher/issued-report', authenticate, requireAssignedTeacherClass, async (req, res) => {
    try {
      const cls = (req as any).assignedTeacherClass;
      const { studentId, term, session } = req.query;
      if (typeof studentId !== 'string' || typeof term !== 'string' || typeof session !== 'string' ||
        !['First Term','Second Term','Third Term'].includes(term) || !/^\d{4}\/\d{4}$/.test(session)) {
        return res.status(400).json({ error: 'Select a student, term and session' });
      }
      const roster = await storage.getStudentsByClass(cls.id);
      if (!roster.some(s => s.id === studentId)) return res.status(403).json({ error: 'Student is outside your assigned class' });
      if (!(await storage.checkIfScoresPublished(cls.id, term, session))) return res.status(404).json({ error: 'Report has not been published' });
      const [report] = await db.select().from(generatedReportCards).where(and(
        eq(generatedReportCards.studentId, studentId), eq(generatedReportCards.classId, cls.id),
        eq(generatedReportCards.term, term), eq(generatedReportCards.session, session), eq(generatedReportCards.isCurrent, true)
      )).limit(1);
      if (!report) return res.status(404).json({ error: 'Report has not been generated' });
      const current = await findCurrentIssuedVersion(report.id);
      const payload = current?.snapshot || await buildIssuedReport({ studentId, classId: cls.id, term, session }, { preview: true, legacy: true });
      res.setHeader('Cache-Control', 'no-store');
      res.json({ payload, legacy: !current });
    } catch (error) {
      console.error('Teacher report view:', error);
      res.status(500).json({ error: 'Unable to load report' });
    }
  });

  app.get('/api/teacher/classes', authenticate, async (req, res) => {
    try {
      const actor = (req as any).user;
      if (actor?.role !== 'teacher' || !actor.schoolId) return res.status(403).json({ error: 'Assigned teacher access required' });
      const assigned = await Promise.all(teacherClassIds(actor).map(id => storage.getClassById(id)));
      res.json(assigned.filter(cls => cls && cls.schoolId === actor.schoolId));
    } catch (error) {
      console.error('Teacher classes error:', error);
      res.status(500).json({ error: 'Failed to fetch assigned classes' });
    }
  });

  app.get('/api/teacher/class', authenticate, requireAssignedTeacherClass, (req, res) => {
    res.json((req as any).assignedTeacherClass);
  });

  app.get('/api/teacher/students', authenticate, requireAssignedTeacherClass, async (req, res) => {
    try {
      const assignedClass = (req as any).assignedTeacherClass;
      const classStudents = await storage.getStudentsByClass(assignedClass.id);
      // Teachers only need roster identity for score entry. Do not expose
      // student contact information, credentials, finances, or editable profiles.
      res.json(classStudents.map(student => ({
        id: student.id,
        studentId: student.studentId,
        firstName: student.user?.firstName,
        lastName: student.user?.lastName,
        user: {
          firstName: student.user?.firstName,
          lastName: student.user?.lastName,
        },
      })));
    } catch (error) {
      console.error('Teacher students error:', error);
      res.status(500).json({ error: 'Failed to fetch assigned students' });
    }
  });

  app.get('/api/teacher/subjects', authenticate, requireAssignedTeacherClass, async (req, res) => {
    try {
      const assignedClass = (req as any).assignedTeacherClass;
      const classSubjects = await storage.getClassSubjects(assignedClass.id);
      res.json(classSubjects);
    } catch (error) {
      console.error('Teacher subjects error:', error);
      res.status(500).json({ error: 'Failed to fetch assigned class subjects' });
    }
  });

  app.get('/api/teacher/assessments', authenticate, requireAssignedTeacherClass, async (req, res) => {
    try {
      const assignedClass = (req as any).assignedTeacherClass;
      const { subjectId, term, session } = req.query;
      if (typeof subjectId !== 'string' || !subjectId || typeof term !== 'string' || !term || typeof session !== 'string' || !session) {
        return res.status(400).json({ error: 'subjectId, term, and session are required' });
      }
      const classSubjects = await storage.getClassSubjects(assignedClass.id);
      if (!classSubjects.some(subject => subject.id === subjectId)) {
        return res.status(403).json({ error: 'Subject is not assigned to your class' });
      }
      const classAssessments = await storage.getClassAssessments(assignedClass.id, subjectId, term, session);
      // Score entry only needs score fields; do not expose nested student profiles.
      res.json(classAssessments.map(score => ({
        studentId: score.studentId,
        firstCA: score.firstCA,
        secondCA: score.secondCA,
        exam: score.exam,
        confirmedZeroMask: score.confirmedZeroMask,
      })));
    } catch (error) {
      console.error('Teacher assessments error:', error);
      res.status(500).json({ error: 'Failed to fetch assigned class assessments' });
    }
  });

  // Validate the requested class against the current authenticated teacher's assignments.
  // Student membership and subject membership are checked again before writing.
  app.post('/api/teacher/assessments', authenticate, requireAssignedTeacherClass, async (req, res) => {
    try {
      const actor = (req as any).user;
      const assignedClass = (req as any).assignedTeacherClass;
      const score = addScoreSchema.parse(req.body);
      if (score.classId !== assignedClass.id) {
        return res.status(403).json({ error: 'Scores can only be entered for your assigned class' });
      }
      const [student] = await db.select({ classId: students.classId })
        .from(students).where(eq(students.id, score.studentId)).limit(1);
      if (!student || student.classId !== assignedClass.id) {
        return res.status(403).json({ error: 'Student is not in your assigned class' });
      }
      const classSubjects = await storage.getClassSubjects(assignedClass.id);
      if (!classSubjects.some(subject => subject.id === score.subjectId)) {
        return res.status(400).json({ error: 'Subject is not assigned to this class' });
      }
      const assessment = await storage.createOrUpdateAssessment({
        studentId: score.studentId,
        subjectId: score.subjectId,
        classId: assignedClass.id,
        term: score.term,
        session: score.session,
        firstCA: score.firstCA,
        secondCA: score.secondCA,
        exam: score.exam,
      }, actor, score.scoreEntryVersion === 2);
      await logActivity(req, {
        action: 'teacher_save_score',
        entityType: 'assessment',
        entityId: (assessment as any)?.id,
        schoolId: actor.schoolId,
        newData: assessment as any,
      });
      res.json(assessment);
    } catch (error: any) {
      if (error instanceof AcademicPeriodLocked) return res.status(403).json({ code: "ACADEMIC_PERIOD_LOCKED", error: error.message });
      console.error('Teacher score save error:', error);
      res.status(400).json({ error: 'Failed to save teacher score' });
    }
  });

  // Get students by class (for teacher interface)
  app.get('/api/admin/students/by-class/:classId', authenticate, (req: Request, res: Response, next: NextFunction) => {
    const actor = (req as any).user;
    if (!actor || !['admin', 'sub-admin'].includes(actor.role) || !['tab_scores', 'tab_grading'].some(permission => hasPermission(actor.role, actor.permissions, permission))) return res.status(403).json({ error: 'Assessment access required' });
    next();
  }, async (req, res) => {
    try {
      const { classId } = req.params;
      const actor = (req as any).user;
      const requestedClass = await storage.getClassById(classId);
      if (!requestedClass) return res.status(404).json({ error: 'Class not found' });
      if (actor.role === 'sub-admin' && requestedClass.schoolId !== actor.schoolId) return res.status(403).json({ error: 'Access denied to this school' });
      const students = await storage.getStudentsByClass(classId);
      res.json(students);
    } catch (error) {
      console.error("Get students by class error:", error);
      res.status(500).json({ error: "Failed to fetch students" });
    }
  });

  // Historical student roster: returns students who had assessments in a given class+term+session
  // Used to show correct students in scores/finance tabs after promotion.
  // Requires tab_scores OR tab_finance (finance bursars need this for historical class lookups).
  app.get('/api/admin/students/historical-by-class', authenticate, (req: Request, res: Response, next: NextFunction) => {
    const user = (req as any).user;
    if (user?.role === 'bursar' && req.query.context === 'finance') return next();
    if (!user || (user.role !== 'admin' && user.role !== 'sub-admin')) {
      return res.status(403).json({ error: "Admin access required" });
    }
    if (!hasPermission(user.role, user.permissions, 'tab_scores') &&
        !hasPermission(user.role, user.permissions, 'tab_finance') &&
        !hasPermission(user.role, user.permissions, 'tab_reports')) {
      return res.status(403).json({ error: "You do not have permission to access this feature" });
    }
    next();
  }, async (req: Request, res: Response) => {
    try {
      const { classId, term, session, context } = req.query as {
        classId: string; term: string; session: string; context?: string;
      };
      if (!classId || !term || !session) {
        return res.status(400).json({ error: "classId, term, and session are required" });
      }
      const actor = (req as any).user;
      const cls = await storage.getClassById(classId);
      if (!cls || (actor.role !== "admin" && cls.schoolId !== actor.schoolId)) {
        return res.status(403).json({ error: "Class is outside your school" });
      }
      // Use finance-aware method (with class-scoped fallback for finance-only classes)
      // when called from the finance tab; otherwise strict assessment-only for scores.
      const students = context === 'finance'
        ? await storage.getStudentsByClassTermSessionForFinance(classId, term, session)
        : await storage.getStudentsByClassTermSession(classId, term, session);
      // Finance recording only needs historical membership IDs, not student
      // credentials or full profile objects. Preserve the existing admin
      // response shape for non-finance workflows.
      if (actor.role === "bursar") return res.json(students.map(student => ({ id: student.id })));
      res.json(students);
    } catch (error) {
      console.error("Get historical students by class error:", error);
      res.status(500).json({ error: "Failed to fetch historical students" });
    }
  });

  // Get assessments with filtering (for teacher interface)
  app.get('/api/admin/assessments/:classId/:term/:session', authenticate, requirePermission('tab_scores'), async (req, res) => {
    try {
      const { classId, term, session } = req.params;
      const actor = (req as any).user;
      const requestedClass = await storage.getClassById(classId);
      if (!requestedClass) return res.status(404).json({ error: 'Class not found' });
      if (actor.role === 'sub-admin' && requestedClass.schoolId !== actor.schoolId) return res.status(403).json({ error: 'Access denied to this school' });
      const assessments = await storage.getAssessmentsByClassTermSession(classId, term, session);
      res.json(assessments);
    } catch (error) {
      console.error("Get assessments error:", error);
      res.status(500).json({ error: "Failed to fetch assessments" });
    }
  });

  // Teachers use the existing comments grant for ratings as well; admin grading grants are unchanged.
  const requireRatingsAccess = (req: Request, res: Response, next: NextFunction) => {
    const actor = (req as any).user;
    if (actor?.role === 'teacher') {
      if (!hasPermission(actor.role, actor.permissions, 'report_comments_teacher_access')) return res.status(403).json({ error: 'Ratings and comments access is disabled' });
      return next();
    }
    return requirePermission('tab_grading')(req, res, next);
  };
  // Non-academic ratings endpoints
  app.get('/api/admin/non-academic-ratings/:classId/:term/:session', authenticate, requireRatingsAccess, async (req, res) => {
    try {
      const { classId, term, session } = req.params;
      const actor = (req as any).user;
      const cls = await storage.getClassById(classId);
      if (!cls || (actor.role === 'sub-admin' && cls.schoolId !== actor.schoolId)) return res.status(403).json({ error: 'Class is outside your school' });
      if (actor.role === 'teacher' && !(await canTeacherAccessClassPeriod(actor, classId, term, session, 'report_comments_teacher_access'))) return res.status(403).json({ error: 'Ratings are limited to your assigned classes and current term' });
      const ratings = await storage.getNonAcademicRatingsByClass(classId, term, session);
      res.setHeader('Cache-Control', 'no-store');
      res.json(ratings);
    } catch (error) {
      console.error("Get non-academic ratings error:", error);
      res.status(500).json({ error: "Failed to fetch ratings" });
    }
  });

  app.post('/api/admin/non-academic-ratings', authenticate, requireRatingsAccess, async (req, res) => {
    try {
      const user = (req as any).user;
      const input = updateNonAcademicRatingSchema.extend({
        studentId: z.string().uuid(),
        classId: z.string().min(1).max(50),
        term: z.enum(['First Term', 'Second Term', 'Third Term']),
        session: z.string().regex(/^\d{4}\/\d{4}$/),
      }).safeParse(req.body);
      if (!input.success) return res.status(400).json({ error: 'Provide all five ratings as whole numbers between 2 and 5 and a valid academic period' });
      const ratingData = input.data;
      if (user.role === 'teacher') {
        if (!(await canTeacherAccessClass(user, ratingData.classId, 'report_comments_teacher_access'))) return res.status(403).json({ error: 'Ratings are limited to your assigned classes and current term' });
        const roster = await storage.getStudentsByClass(ratingData.classId);
        if (!roster.some(student => student.id === ratingData.studentId)) return res.status(403).json({ error: 'Student is not in your assigned class' });
      }
      if (user.role === 'sub-admin') {
        const cls = await storage.getClassById(ratingData.classId);
        if (!cls || cls.schoolId !== user.schoolId) return res.status(403).json({ error: 'Class is outside your school' });
        const roster = await storage.getStudentsByClass(ratingData.classId);
        if (!roster.some(student => student.id === ratingData.studentId)) return res.status(403).json({ error: 'Student is not in this class' });
      }
      const rating = await storage.createOrUpdateNonAcademicRating({
        ...ratingData,
        ratedBy: user.id
      }, user);
      const ratingClass = ratingData?.classId ? await storage.getClassById(ratingData.classId) : undefined;
      await logActivity(req, { action: 'save_non_academic_rating', entityType: 'assessment', entityId: (rating as any)?.id, schoolId: ratingClass?.schoolId ?? undefined, newData: rating as any });
      res.json(rating);
    } catch (error) {
      if (error instanceof AcademicPeriodLocked) return res.status(403).json({ code: "ACADEMIC_PERIOD_LOCKED", error: error.message });
      console.error("Create/update non-academic rating error:", error);
      res.status(400).json({ error: "Failed to save rating" });
    }
  });

  // Admin/Teacher routes - Assessment management
  app.delete('/api/admin/assessments/:assessmentId', authenticate, requirePermission('tab_scores'), async (req, res) => {
    try {
      const { assessmentId } = req.params;
      // Snapshot before deletion so the log keeps the score and can be filed
      // under the right school even for main-admin actions.
      const [assessmentBefore] = await db
        .select()
        .from(assessments)
        .where(eq(assessments.id, assessmentId))
        .limit(1);
      const actor = (req as any).user;
      const assessmentClass = assessmentBefore?.classId ? await storage.getClassById(assessmentBefore.classId) : undefined;
      if (!assessmentBefore) return res.status(404).json({ error: 'Assessment not found' });
      if (!assessmentClass || (actor.role === 'sub-admin' && assessmentClass.schoolId !== actor.schoolId)) {
        return res.status(403).json({ error: 'Assessment is outside your school' });
      }
      await storage.deleteAssessment(assessmentId, actor);
      await logActivity(req, {
        action: 'delete_score',
        entityType: 'assessment',
        entityId: assessmentId,
        schoolId: assessmentClass?.schoolId ?? undefined,
        previousData: assessmentBefore ?? null,
      });
      res.json({ success: true });
    } catch (error) {
      if (error instanceof AcademicPeriodLocked) return res.status(403).json({ code: "ACADEMIC_PERIOD_LOCKED", error: error.message });
      console.error("Delete assessment error:", error);
      res.status(500).json({ error: "Failed to delete assessment" });
    }
  });

  app.post('/api/admin/assessments', authenticate, requirePermission('tab_scores'), async (req, res) => {
    try {
      const assessmentData = addScoreSchema.parse(req.body);
      const actor = (req as any).user;
      const scopedClass = await storage.getClassById(assessmentData.classId);
      if (!scopedClass || (actor.role === 'sub-admin' && scopedClass.schoolId !== actor.schoolId)) {
        return res.status(403).json({ error: 'Class is outside your school' });
      }
      
      const targetClass = await storage.getClassById(assessmentData.classId);
      if (!targetClass) return res.status(404).json({ error: 'Class not found' });
      if (actor.role === 'sub-admin' && targetClass.schoolId !== actor.schoolId) return res.status(403).json({ error: 'Access denied to this school' });
      const [targetStudent] = await db.select({ classId: students.classId }).from(students).where(eq(students.id, assessmentData.studentId)).limit(1);
      if (!targetStudent || targetStudent.classId !== assessmentData.classId) return res.status(400).json({ error: 'Student is not assigned to this class' });
      console.log("[DEBUG] Assessment data received:", assessmentData);
      console.log("[DEBUG] Frontend classId being sent:", req.body.classId);
      
      const assessment = await storage.createOrUpdateAssessment({
        studentId: assessmentData.studentId,
        subjectId: assessmentData.subjectId,
        classId: assessmentData.classId,
        term: assessmentData.term,
        session: assessmentData.session,
        firstCA: assessmentData.firstCA,
        secondCA: assessmentData.secondCA,
        exam: assessmentData.exam
      }, actor, assessmentData.scoreEntryVersion === 2);

      const scoreClass = await storage.getClassById(assessmentData.classId);
      await logActivity(req, {
        action: 'save_score',
        entityType: 'assessment',
        entityId: (assessment as any)?.id,
        schoolId: scoreClass?.schoolId ?? undefined,
        newData: assessment as any,
      });

      res.json(assessment);
    } catch (error) {
      if (error instanceof AcademicPeriodLocked) return res.status(403).json({ code: "ACADEMIC_PERIOD_LOCKED", error: error.message });
      console.error("Create/update assessment error:", error);
      res.status(400).json({ error: "Failed to save assessment" });
    }
  });

  // Excel upload for bulk score updates (supports both single and multi-subject files)
  app.post('/api/assessments/upload', authenticate, requirePermission('tab_scores'), upload.single('excelFile'), async (req, res) => {
    try {
      const user = (req as any).user;
      if (user.role !== 'admin' && user.role !== 'sub-admin') {
        return res.status(403).json({ error: "Admin access required" });
      }

      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      const { classId, subjectId, term, session } = req.body;
      const uploadClass = classId ? await storage.getClassById(classId) : undefined;
      if (!uploadClass || (user.role === 'sub-admin' && uploadClass.schoolId !== user.schoolId)) {
        return res.status(403).json({ error: 'Class is outside your school' });
      }
      if (!classId || !term || !session) {
        return res.status(400).json({ 
          error: "Missing required fields: classId, term, session" 
        });
      }

      await assertAcademicWrite(db, user, {term, session});
      // Parse Excel file
      const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
      const sheetCount = workbook.SheetNames.length;
      
      console.log(`📊 Excel file has ${sheetCount} sheet(s):`, workbook.SheetNames);

      // Detect if this is a multi-subject file (multiple sheets)
      const isMultiSubject = sheetCount > 1;
      
      let allResults = [];
      let allErrors = [];
      let sheetsProcessed = 0;

      // Get all subjects for the class to match sheet names (only for multi-subject files)
      const classSubjects = isMultiSubject ? await storage.getClassSubjects(classId) : [];
      
      // For single-sheet files, subjectId is required
      if (!isMultiSubject && !subjectId) {
        return res.status(400).json({ 
          error: "subjectId is required for single-subject uploads" 
        });
      }
      
      // Process each sheet
      for (const sheetName of workbook.SheetNames) {
        console.log(`\n📋 Processing sheet: "${sheetName}"`);
        
        const worksheet = workbook.Sheets[sheetName];
        const data = XLSX.utils.sheet_to_json(worksheet);

        if (data.length === 0) {
          console.log(`⚠️  Sheet "${sheetName}" is empty, skipping...`);
          continue;
        }

        // Determine which subject to use for this sheet
        let currentSubjectId = subjectId; // Default to provided subjectId
        
        if (isMultiSubject) {
          // Try to match sheet name to subject name
          const matchingSubject = classSubjects.find(
            s => s.name.toLowerCase().trim() === sheetName.toLowerCase().trim()
          );
          
          if (!matchingSubject) {
            const warning = `Sheet "${sheetName}": No matching subject found, skipping this sheet`;
            allErrors.push(warning);
            console.log(`⚠️  ${warning}`);
            continue;
          }
          
          currentSubjectId = matchingSubject.id;
          console.log(`✅ Matched sheet "${sheetName}" to subject "${matchingSubject.name}" (${currentSubjectId})`);
        }

        // Process each row in the sheet
        const sheetResults = [];
        const sheetErrors = [];

        for (let i = 0; i < data.length; i++) {
          const row = data[i] as any;
          try {
            // Map Excel columns to our data structure
            const studentId = row['Student ID'] || row['student_id'] || row['studentId'];
            const readMark = (value: unknown): number | undefined =>
              value == null || (typeof value === 'string' && value.trim() === '') ? undefined :
              typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
            const firstCA = readMark(row['First CA'] ?? row['first_ca'] ?? row['firstCA']);
            const secondCA = readMark(row['Second CA'] ?? row['second_ca'] ?? row['secondCA']);
            const exam = readMark(row['Exam'] ?? row['exam']);
            if ([firstCA, secondCA, exam].every(value => value === undefined)) continue;

            if (!studentId) {
              sheetErrors.push(`Sheet "${sheetName}", Row ${i + 2}: Missing student ID`);
              continue;
            }

            // Find student by studentId (SOWA/0001 format)
            const student = await storage.getStudentByStudentId(studentId);
            if (!student) {
              sheetErrors.push(`Sheet "${sheetName}", Row ${i + 2}: Student ${studentId} not found`);
              continue;
            }

            if (user.role === "sub-admin" && student.classId !== classId) {
              sheetErrors.push(`Sheet "${sheetName}", Row ${i + 2}: Student is outside this class`);
              continue;
            }
            // Validate scores
            if (firstCA !== undefined && (!Number.isInteger(firstCA) || firstCA < 0 || firstCA > 20)) {
              sheetErrors.push(`Sheet "${sheetName}", Row ${i + 2}: First CA must be between 0-20`);
              continue;
            }
            if (secondCA !== undefined && (!Number.isInteger(secondCA) || secondCA < 0 || secondCA > 20)) {
              sheetErrors.push(`Sheet "${sheetName}", Row ${i + 2}: Second CA must be between 0-20`);
              continue;
            }
            if (exam !== undefined && (!Number.isInteger(exam) || exam < 0 || exam > 60)) {
              sheetErrors.push(`Sheet "${sheetName}", Row ${i + 2}: Exam must be between 0-60`);
              continue;
            }

            // Create or update assessment
            await storage.createOrUpdateAssessment({
              studentId: student.id,
              subjectId: currentSubjectId,
              classId,
              term,
              session,
              firstCA,
              secondCA,
              exam
            }, user, true);

            sheetResults.push({
              sheet: sheetName,
              studentId,
              studentName: formatStudentName(student.user),
              firstCA,
              secondCA,
              exam,
              total: (firstCA ?? 0) + (secondCA ?? 0) + (exam ?? 0),
              status: 'success'
            });

          } catch (error) {
            if (error instanceof AcademicPeriodLocked) throw error;
            console.error(`Error processing row ${i + 2} in sheet "${sheetName}":`, error);
            sheetErrors.push(`Sheet "${sheetName}", Row ${i + 2}: ${(error as Error).message || 'Processing error'}`);
          }
        }

        allResults.push(...sheetResults);
        allErrors.push(...sheetErrors);
        sheetsProcessed++;
        
        console.log(`✅ Sheet "${sheetName}": ${sheetResults.length} students processed, ${sheetErrors.length} errors`);
      }

      const message = isMultiSubject 
        ? `Processed ${sheetsProcessed} subject(s), ${allResults.length} student scores uploaded`
        : `Processed ${allResults.length} students successfully`;

      await logActivity(req, {
        action: 'upload_scores',
        entityType: 'assessment',
        schoolId: uploadClass?.schoolId ?? undefined,
        newData: {
          classId,
          subjectId: subjectId || null,
          term,
          session,
          fileName: req.file.originalname,
          sheetsProcessed,
          successCount: allResults.length,
          errorCount: allErrors.length,
        },
      });

      res.json({
        message,
        isMultiSubject,
        sheetsProcessed,
        successCount: allResults.length,
        errorCount: allErrors.length,
        results: allResults,
        errors: allErrors
      });

    } catch (error) {
      if (error instanceof AcademicPeriodLocked) return res.status(403).json({ code: "ACADEMIC_PERIOD_LOCKED", error: error.message });
      console.error("Excel upload error:", error);
      res.status(500).json({ error: "Failed to process Excel file" });
    }
  });

  // Download Excel template for bulk score upload (legacy - kept for backwards compatibility)
  app.get('/api/assessments/template/:classId', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      if (user.role !== 'admin' && user.role !== 'sub-admin') {
        return res.status(403).json({ error: "Admin access required" });
      }

      const { classId } = req.params;
      const cls = await storage.getClassById(classId);
      if (!cls || (user.role === 'sub-admin' && cls.schoolId !== user.schoolId)) {
        return res.status(403).json({ error: 'Class is outside your school' });
      }
      
      // Get students from the class
      const studentsInClass = await storage.getStudentsByClass(classId);
      
      // Sort students by Student ID numerically
      const sortedStudents = [...studentsInClass].sort((a, b) => {
        const numA = parseInt((a.studentId || '').replace(/\D/g, ''), 10) || 0;
        const numB = parseInt((b.studentId || '').replace(/\D/g, ''), 10) || 0;
        return numA - numB;
      });
      
      // Create Excel template with student IDs
      const templateData = sortedStudents.map(student => ({
        'Student ID': student.studentId,
        'Student Name': formatStudentName(student.user),
        'First CA': '',
        'Second CA': '',
        'Exam': ''
      }));

      // Create workbook
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(templateData);
      
      // Set column widths
      ws['!cols'] = [
        { width: 15 }, // Student ID
        { width: 25 }, // Student Name
        { width: 12 }, // First CA
        { width: 12 }, // Second CA
        { width: 12 }  // Exam
      ];

      XLSX.utils.book_append_sheet(wb, ws, 'Scores Template');

      // Generate buffer
      const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

      // Set headers for download
      res.set({
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="scores_template_${classId}.xlsx"`,
        'Content-Length': buffer.length
      });

      res.send(buffer);

    } catch (error) {
      console.error("Template download error:", error);
      res.status(500).json({ error: "Failed to generate template" });
    }
  });

  // Download single subject Excel template with class-subject naming
  app.get('/api/assessments/template-single/:classId/:subjectId', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      if (user.role !== 'admin' && user.role !== 'sub-admin') {
        return res.status(403).json({ error: "Admin access required" });
      }

      const { classId, subjectId } = req.params;
      
      console.log(`📥 Single template request for class: ${classId}, subject: ${subjectId}`);
      
      // Get class info for filename
      const classInfo = await storage.getClassById(classId);
      console.log(`📚 Class info:`, classInfo);
      
      // Get subject info from all subjects
      const allSubjects = await storage.getAllSubjects();
      const subjectInfo = allSubjects.find(s => s.id === subjectId);
      console.log(`📖 Subject info:`, subjectInfo);
      
      if (!classInfo || !subjectInfo) {
        console.error(`❌ Not found - Class: ${!!classInfo}, Subject: ${!!subjectInfo}`);
        return res.status(404).json({ error: "Class or subject not found" });
      }
      
      // Filter the score sheet to registered students for optional SS2/SS3 subjects.
      // A missing session falls back to the school's current academic session.
      const academic = await storage.getCurrentAcademicInfo(classInfo.schoolId || undefined);
      const templateSession = typeof req.query.session === "string" ? req.query.session : academic.currentSession;
      if (!templateSession) return res.status(400).json({ error: "Academic session is required" });
      if (user.role === "sub-admin" && classInfo.schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Class is outside your school" });
      }
      const eligibility = await storage.getScoreSubjectRegistration(classId, subjectId, templateSession);
      const selectedIds = new Set(eligibility.studentIds);
      const studentsInClass = (await storage.getStudentsByClass(classId))
        .filter(st => !eligibility.isOptional || selectedIds.has(st.id));
      console.log(`👥 Eligible students count: ${studentsInClass.length}`);
      
      // Sort students by Student ID numerically
      const sortedStudents = [...studentsInClass].sort((a, b) => {
        const numA = parseInt((a.studentId || '').replace(/\D/g, ''), 10) || 0;
        const numB = parseInt((b.studentId || '').replace(/\D/g, ''), 10) || 0;
        return numA - numB;
      });
      
      // Create Excel template with student IDs
      const templateData = sortedStudents.map(student => ({
        'Student ID': student.studentId,
        'Student Name': formatStudentName(student.user),
        'First CA': '',
        'Second CA': '',
        'Exam': ''
      }));

      // Create workbook
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(templateData);
      
      // Set column widths
      ws['!cols'] = [
        { width: 15 }, // Student ID
        { width: 25 }, // Student Name
        { width: 12 }, // First CA
        { width: 12 }, // Second CA
        { width: 12 }  // Exam
      ];

      XLSX.utils.book_append_sheet(wb, ws, subjectInfo.name);

      // Generate buffer
      const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

      // Create filename: Subject-Class.xlsx (e.g., Mathematics-JSS1.xlsx)
      const filename = `${subjectInfo.name.replace(/\s+/g, '-')}-${classInfo.name.replace(/\s+/g, '-')}.xlsx`;

      // Set headers for download
      res.set({
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': buffer.length
      });

      res.send(buffer);

    } catch (error) {
      console.error("❌ Single subject template download error:", error);
      console.error("Error stack:", error instanceof Error ? error.stack : 'No stack trace');
      res.status(500).json({ error: "Failed to generate template", details: error instanceof Error ? error.message : String(error) });
    }
  });

  // BRAND NEW: Bulletproof bulk template download - deduplicates by NAME
  app.get('/api/assessments/download-bulk/:classId', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      if (user.role !== 'admin' && user.role !== 'sub-admin') {
        return res.status(403).json({ error: "Admin access required" });
      }

      const { classId } = req.params;
      
      const classInfo = await storage.getClassById(classId);
      if (!classInfo) {
        return res.status(404).json({ error: "Class not found" });
      }
      
      if (user.role === 'sub-admin' && classInfo.schoolId !== user.schoolId) {
        return res.status(403).json({ error: 'Class is outside your school' });
      }
      const academic = await storage.getCurrentAcademicInfo(classInfo.schoolId || undefined);
      const templateSession = typeof req.query.session === "string" ? req.query.session : academic.currentSession;
      if (!templateSession) return res.status(400).json({ error: "Academic session is required" });
      const studentsInClass = await storage.getStudentsByClass(classId);
      if (studentsInClass.length === 0) {
        return res.status(404).json({ error: "No students in this class" });
      }
      
      // Sort students by Student ID numerically
      const sortedStudents = [...studentsInClass].sort((a, b) => {
        const numA = parseInt((a.studentId || '').replace(/\D/g, ''), 10) || 0;
        const numB = parseInt((b.studentId || '').replace(/\D/g, ''), 10) || 0;
        return numA - numB;
      });
      
      // Get subjects and deduplicate by NAME (not ID) for Excel compatibility
      const allSubjects = await storage.getClassSubjects(classId, templateSession);
      const nameMap = new Map<string, typeof allSubjects[0]>();
      allSubjects.forEach(subject => {
        if (!nameMap.has(subject.name)) {
          nameMap.set(subject.name, subject);
        }
      });
      const uniqueSubjects = Array.from(nameMap.values());
      
      if (uniqueSubjects.length === 0) {
        return res.status(404).json({ error: "No subjects assigned to this class" });
      }
      
      const workbook = XLSX.utils.book_new();
      
      for (const subject of uniqueSubjects) {
        const eligibility = await storage.getScoreSubjectRegistration(classId, subject.id, templateSession);
        const selectedIds = new Set(eligibility.studentIds);
        const eligibleStudents = sortedStudents.filter(st => !eligibility.isOptional || selectedIds.has(st.id));
        const studentRows = eligibleStudents.map(student => ({
          'Student ID': student.studentId,
          'Student Name': formatStudentName(student.user),
          'First CA': '',
          'Second CA': '',
          'Exam': ''
        }));
        const sheet = studentRows.length
          ? XLSX.utils.json_to_sheet(studentRows)
          : XLSX.utils.aoa_to_sheet([['Student ID', 'Student Name', 'First CA', 'Second CA', 'Exam']]);
        sheet['!cols'] = [
          { width: 15 },
          { width: 25 },
          { width: 12 },
          { width: 12 },
          { width: 12 }
        ];

        // Truncate to 31 chars for Excel
        const sheetName = subject.name.substring(0, 31);
        XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
      }

      const excelBuffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
      const fileName = `${classInfo.name.replace(/\s+/g, '-')}-Bulk-Template.xlsx`;

      res.set({
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Content-Length': excelBuffer.length
      });

      res.send(excelBuffer);

    } catch (error) {
      console.error("Bulk template error:", error);
      res.status(500).json({ 
        error: "Download failed", 
        details: error instanceof Error ? error.message : String(error) 
      });
    }
  });

  // OLD endpoint - keep for backwards compatibility  
  app.get('/api/assessments/template-multi/:classId', authenticate, async (req, res) => {
    // Redirect to new bulletproof endpoint
    const { classId } = req.params;
    const session = typeof req.query.session === "string" ? `?session=${encodeURIComponent(req.query.session)}` : "";
    return res.redirect(`/api/assessments/download-bulk/${classId}${session}`);
  });

  // Report card template routes
  app.get('/api/admin/report-templates', authenticate, requirePermission('tab_reports'), async (req, res) => {
    try {
      const templates = await storage.getReportCardTemplates();
      res.json(templates);
    } catch (error) {
      console.error("Get report templates error:", error);
      res.status(500).json({ error: "Failed to fetch report templates" });
    }
  });

  app.get('/api/report-template/default', authenticate, async (req, res) => {
    try {
      const template = await storage.getDefaultReportCardTemplate();
      res.json(template || null);
    } catch (error) {
      console.error("Get default template error:", error);
      res.status(500).json({ error: "Failed to fetch default template" });
    }
  });

  // One atomic academy-wide pair, shared by every branch and class.
  app.get('/api/report-template/selection', authenticate, async (_req, res) => {
    try {
      const setting = await storage.getSetting(SECTION_REPORT_TEMPLATE_KEY);
      res.setHeader('Cache-Control', 'no-store');
      res.json(readSectionReportTemplates(setting?.value));
    } catch (error) { res.status(500).json({ error: 'Unable to load report template settings' }); }
  });
  app.put('/api/report-template/selection', authenticate, requireMainAdmin, async (req, res) => {
    try {
      if (!isSectionReportTemplates(req.body)) return res.status(400).json({ error: 'Choose a valid template for Primary and Secondary' });
      const { primary, secondary } = req.body;
      const settings = { primary, secondary };
      await storage.setSetting(SECTION_REPORT_TEMPLATE_KEY, JSON.stringify(settings));
      await logActivity(req, { action: 'update_report_template', entityType: 'school', schoolId: null, newData: settings });
      res.json(settings);
    } catch (error) { res.status(500).json({ error: 'Unable to save report template settings' }); }
  });

  // Academy-wide public-facing contact information; only Main Admin can edit.
  app.get('/api/report-contact', authenticate, async (_req, res) => {
    try {
      const setting = await storage.getSetting(REPORT_CONTACT_SETTING_KEY);
      res.setHeader('Cache-Control', 'no-store');
      res.json(readReportContact(setting?.value));
    } catch (error) { res.status(500).json({ error: 'Unable to load academy contact details' }); }
  });
  app.put('/api/report-contact', authenticate, requireMainAdmin, async (req, res) => {
    const parsed = reportContactSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid contact details' });
    try {
      const previous = readReportContact((await storage.getSetting(REPORT_CONTACT_SETTING_KEY))?.value);
      await storage.setSetting(REPORT_CONTACT_SETTING_KEY, JSON.stringify(parsed.data));
      await logActivity(req, { action: 'update_report_contact', entityType: 'school', schoolId: null, previousData: previous, newData: parsed.data });
      res.json(parsed.data);
    } catch (error) { res.status(500).json({ error: 'Unable to save academy contact details' }); }
  });

  // Logo upload endpoint - Global academy logo
  app.post('/api/admin/logo', authenticate, requireMainAdmin, async (req, res) => {
    try {
      const { logoUrl } = req.body;
      
      if (!logoUrl) {
        return res.status(400).json({ error: "Logo URL is required" });
      }

      // Store the global logo URL in settings table
      await storage.setSetting('academy_logo', logoUrl);
      console.log(`Global academy logo updated: ${logoUrl}`);
      await logActivity(req, { action: 'update_academy_logo', entityType: 'school', schoolId: null, newData: { logoUrl } });
      res.json({ message: "Logo updated successfully", logoUrl });
    } catch (error) {
      console.error("Logo upload error:", error);
      res.status(500).json({ error: "Failed to upload logo" });
    }
  });

  // Get current logo endpoint (admin authenticated)
  app.get('/api/admin/logo', authenticate, async (req, res) => {
    try {
      // Get the logo from settings table
      const logoSetting = await storage.getSetting('academy_logo');
      const logoUrl = logoSetting?.value || "/attached_assets/academy-logo.png"; // Default fallback logo
      res.json({ logoUrl });
    } catch (error) {
      console.error("Get logo error:", error);
      res.status(500).json({ error: "Failed to get logo" });
    }
  });

  // Public logo endpoint (no authentication required)
  app.get('/api/logo', async (req, res) => {
    try {
      // Get the logo from settings table
      const logoSetting = await storage.getSetting('academy_logo');
      const logoUrl = logoSetting?.value || "/attached_assets/academy-logo.png"; // Default fallback logo
      res.json({ logoUrl });
    } catch (error) {
      console.error("Get logo error:", error);
      res.status(500).json({ error: "Failed to get logo" });
    }
  });

  // Get current academic session and term
  app.get('/api/current-academic-info', async (req, res) => {
    try {
      const schoolId = req.query.schoolId as string | undefined;
      const currentInfo = schoolId ? await schoolPeriod(db, schoolId) : await storage.getCurrentAcademicInfo();
      res.json(currentInfo);
    } catch (error) {
      console.error("Error fetching current academic info:", error);
      res.status(500).json({ error: "Failed to fetch current academic info" });
    }
  });

  // Change password endpoint (for students and other users)
  app.post('/api/auth/change-password', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      const passwordData = changePasswordSchema.parse(req.body);

      // Verify current password
      const isCurrentPasswordValid = await storage.verifyPassword(user.email, passwordData.currentPassword);
      if (!isCurrentPasswordValid) {
        return res.status(400).json({ error: "Current password is incorrect" });
      }

      // Update password
      await storage.updateUserPassword(user.id, passwordData.newPassword);
      await logActivity(req, { action: 'change_own_password', entityType: 'user', entityId: user.id, newData: { changed: true } });
      res.json({ message: "Password updated successfully" });
    } catch (error) {
      console.error("Change password error:", error);
      if ((error as any).issues) {
        return res.status(400).json({ error: (error as any).issues[0].message });
      }
      res.status(500).json({ error: "Failed to change password" });
    }
  });

  // Logout endpoint for comprehensive session cleanup
  app.post('/api/logout', async (req, res) => {
    try {
      // Get token from Authorization header
      const token = req.headers.authorization?.split(' ')[1];
      
      // Invalidate the JWT token if present
      if (token) {
        invalidatedTokens.add(token);
        console.log('Token invalidated:', token.substring(0, 20) + '...');
      }
      
      // Destroy the session if it exists
      if (req.session) {
        req.session.destroy((err) => {
          if (err) {
            console.error("Session destruction error:", err);
          }
        });
      }
      
      // Clear all authentication cookies
      res.clearCookie('connect.sid', { path: '/' });
      res.clearCookie('auth_token', { path: '/' });
      res.clearCookie('session', { path: '/' });
      
      // Set aggressive security headers to prevent caching
      res.set({
        'Cache-Control': 'no-cache, no-store, must-revalidate, private, max-age=0',
        'Pragma': 'no-cache',
        'Expires': '0',
        'X-Accel-Expires': '0',
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff'
      });
      
      res.json({ 
        message: 'Logged out successfully',
        timestamp: Date.now(),
        tokenInvalidated: !!token 
      });
    } catch (error) {
      console.error("Logout error:", error);
      res.status(500).json({ error: "Failed to logout" });
    }
  });

  // ===== FINANCIAL MANAGEMENT ROUTES =====

  // Fee Types Management
  app.post('/api/admin/fee-types', authenticate, requirePermission('finance_fee_types_management'), async (req, res) => {
    try {
      const user = (req as any).user;
      const { classAmounts, term: tuitionTerm, session: tuitionSession, ...bodyData } = req.body;
      const feeTypeData = insertFeeTypeSchema.parse(bodyData);
      
      if (user.role === 'sub-admin') {
        feeTypeData.schoolId = user.schoolId;
      }

      if (feeTypeData.isTuition) {
        const schoolId = feeTypeData.schoolId;
        const existing = await storage.getFeeTypes(schoolId);
        const hasTuition = existing.some(ft => ft.isTuition);
        if (hasTuition) {
          return res.status(400).json({ error: "Only one tuition fee type is allowed per school. Edit the existing one instead." });
        }
      }

      let tuitionUpdate;
      if (feeTypeData.isTuition) {
        try {
          const school = feeTypeData.schoolId ? await storage.getSchoolById(feeTypeData.schoolId) : undefined;
          tuitionUpdate = parseTuitionRateUpdate({amounts:classAmounts || [],term:tuitionTerm || undefined,session:tuitionSession || undefined,
            verifiedHistoricalRate:req.body.verifiedHistoricalRate,verificationReason:req.body.verificationReason},
            {currentTerm:school?.currentTerm || null,currentSession:school?.currentSession || null});
          const allowed = await storage.getAllClasses(feeTypeData.schoolId || undefined);
          if (tuitionUpdate.amounts.some(row => !allowed.some(cls => cls.id === row.classId))) return res.status(400).json({error:'Every tuition class must belong to this school.'});
        } catch (error) { return res.status(400).json({error:error instanceof z.ZodError ? error.issues.map(issue => issue.message).join('; ') : (error as Error).message}); }
      }
      const feeType = await storage.createFeeType(feeTypeData);

      if (tuitionUpdate) await storage.upsertTuitionClassAmounts(feeType.id,tuitionUpdate.amounts,tuitionUpdate.term,tuitionUpdate.session,tuitionUpdate.historical ? {userId:user.id,schoolId:feeType.schoolId!,reason:tuitionUpdate.verificationReason!,actorRole:user.role,actorName:[user.lastName,user.firstName,user.middleName].filter(Boolean).join(' ')} : undefined);

      await logActivity(req, { action: 'create_fee_type', entityType: 'fee_type', entityId: (feeType as any)?.id, schoolId: feeTypeData.schoolId ?? undefined, newData: feeType as any });
      res.json(feeType);
    } catch (error) {
      console.error("Create fee type error:", error);
      if (error.issues) {
        return res.status(400).json({ error: error.issues[0].message });
      }
      res.status(500).json({ error: "Failed to create fee type" });
    }
  });

  app.put('/api/admin/fee-types/:id', authenticate, requirePermission('finance_fee_types_management'), async (req, res) => {
    try {
      const user = (req as any).user;
      const { id } = req.params;
      const existingFeeType = await storage.getFeeTypeById(id);
      if (!existingFeeType) return res.status(404).json({ error: "Fee type not found" });
      if (user.role === 'sub-admin' && existingFeeType.schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Access denied" });
      }
      const { name, amount, category, description } = req.body;
      
      const updateData: any = {};
      if (name !== undefined) updateData.name = name;
      if (amount !== undefined) updateData.amount = String(amount).replace(/,/g, '');
      if (category !== undefined) updateData.category = category;
      if (description !== undefined) updateData.description = description;

      const updated = await storage.updateFeeType(id, updateData);
      await logActivity(req, { action: 'update_fee_type', entityType: 'fee_type', entityId: id, schoolId: existingFeeType.schoolId ?? undefined, previousData: existingFeeType as any, newData: updateData });
      res.json(updated);
    } catch (error) {
      console.error("Update fee type error:", error);
      res.status(500).json({ error: "Failed to update fee type" });
    }
  });

  app.delete('/api/admin/fee-types/:id', authenticate, requirePermission('finance_fee_types_management'), async (req, res) => {
    try {
      const { id } = req.params;
      const feeTypeBefore = await storage.getFeeTypeById(id);
      await storage.deleteFeeType(id);
      await logActivity(req, { action: 'delete_fee_type', entityType: 'fee_type', entityId: id, schoolId: feeTypeBefore?.schoolId ?? undefined, previousData: feeTypeBefore ?? { id } });
      res.json({ success: true });
    } catch (error) {
      console.error("Delete fee type error:", error);
      res.status(500).json({ error: "Failed to delete fee type" });
    }
  });

  app.get('/api/admin/fee-types', authenticate, requireBursarOrAdmin, async (req, res) => {
    try {
      const user = (req as any).user;
      const schoolId = user.role === 'sub-admin' || user.role === 'bursar' ? user.schoolId : req.query.schoolId as string;
      
      const feeTypes = await storage.getFeeTypes(schoolId);
      res.json(feeTypes);
    } catch (error) {
      console.error("Get fee types error:", error);
      res.status(500).json({ error: "Failed to fetch fee types" });
    }
  });

  // Fee type PUT and DELETE are defined above

  app.get('/api/admin/tuition-amounts/:feeTypeId', authenticate, requireBursarOrAdmin, async (req, res) => {
    try {
      const user = (req as any).user;
      const { feeTypeId } = req.params;
      const feeType = await storage.getFeeTypeById(feeTypeId);
      if (!feeType) return res.status(404).json({ error: "Fee type not found" });
      if ((user.role === 'sub-admin' || user.role === 'bursar') && feeType.schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Access denied" });
      }
      const term = req.query.term as string;
      const session = req.query.session as string;
      const amounts = await storage.getTuitionClassAmounts(feeTypeId, term, session);
      res.json(amounts);
    } catch (error) {
      console.error("Get tuition amounts error:", error);
      res.status(500).json({ error: "Failed to fetch tuition amounts" });
    }
  });

  app.put('/api/admin/tuition-amounts/:feeTypeId', authenticate, requirePermission('tab_finance'), async (req, res) => {
    try {
      const user = (req as any).user;
      const { feeTypeId } = req.params;
      const feeType = await storage.getFeeTypeById(feeTypeId);
      if (!feeType) return res.status(404).json({ error: "Fee type not found" });
      if (user.role === 'sub-admin' && feeType.schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Access denied" });
      }
      let update;
      try {
        const school = feeType.schoolId ? await storage.getSchoolById(feeType.schoolId) : undefined;
        update = parseTuitionRateUpdate(req.body, {currentTerm:school?.currentTerm || null,currentSession:school?.currentSession || null});
      } catch (error) {
        return res.status(400).json({error:error instanceof z.ZodError ? error.issues.map(issue => issue.message).join('; ') : (error as Error).message});
      }
      const allowedClasses = await storage.getAllClasses(feeType.schoolId || undefined);
      if (update.amounts.some(row => !allowedClasses.some(cls => cls.id === row.classId))) return res.status(400).json({error:'Every tuition class must belong to this school.'});
      const before = (await storage.getTuitionClassAmounts(feeTypeId)).filter(row => (row.term || undefined) === update.term && (row.session || undefined) === update.session);
      const result = await storage.upsertTuitionClassAmounts(feeTypeId,update.amounts,update.term,update.session,update.historical ? {userId:user.id,schoolId:feeType.schoolId!,reason:update.verificationReason!,actorRole:user.role,actorName:[user.lastName,user.firstName,user.middleName].filter(Boolean).join(' ')} : undefined);
      if (!update.historical) await logActivity(req, {action:'update_tuition_amounts',entityType:'fee_type',entityId:feeTypeId,schoolId:feeType.schoolId ?? undefined,
        previousData:{amounts:before},newData:{amounts:update.amounts,term:update.term || null,session:update.session || null,
          verifiedHistoricalRate:update.verifiedHistoricalRate || false,verificationReason:update.verificationReason || null}});
      res.json(result);
    } catch (error) {
      console.error("Upsert tuition amounts error:", error);
      res.status(500).json({ error: "Failed to update tuition amounts" });
    }
  });

  // Student Fees Management
  app.post('/api/admin/student-fees', authenticate, requirePermission('tab_finance'), async (req, res) => {
    try {
      const { studentId, feeTypeId, term, session, amount } = req.body;
      
      const studentFee = await storage.assignFeesToStudent(studentId, feeTypeId, term, session, amount);
      const sfSchools = await storage.getStudentSchoolIds([studentId]);
      await logActivity(req, { action: 'assign_student_fee', entityType: 'fee_type', entityId: feeTypeId, schoolId: sfSchools.find(s => !!s.schoolId)?.schoolId ?? undefined, newData: { studentId, feeTypeId, term, session, amount } });
      res.json(studentFee);
    } catch (error) {
      console.error("Assign student fee error:", error);
      res.status(500).json({ error: "Failed to assign fee to student" });
    }
  });

  app.get('/api/admin/student-fees', authenticate, requirePermission('tab_finance'), async (req, res) => {
    try {
      const user = (req as any).user;
      const schoolId = user.role === 'sub-admin' ? user.schoolId : req.query.schoolId as string;
      const term = req.query.term as string;
      const session = req.query.session as string;
      
      const studentFees = await storage.getAllStudentFees(schoolId, term, session);
      res.json(studentFees);
    } catch (error) {
      console.error("Get student fees error:", error);
      res.status(500).json({ error: "Failed to fetch student fees" });
    }
  });

  app.get('/api/student/fees', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      
      // Only students can access this endpoint
      if (user.role !== 'student') {
        return res.status(403).json({ error: "Student access required" });
      }

      const student = await storage.getStudentByUserId(user.id);
      if (!student) {
        return res.status(404).json({ error: "Student record not found" });
      }

      const term = req.query.term as string;
      const session = req.query.session as string;
      const classId = req.query.classId as string;
      
      const studentFees = await storage.getStudentFees(student.id, term, session, classId);
      res.json(studentFees);
    } catch (error) {
      console.error("Get student fees error:", error);
      res.status(500).json({ error: "Failed to fetch student fees" });
    }
  });

  // Payments Management
  app.post('/api/admin/payments', authenticate, requirePermission('tab_finance'), async (req, res) => {
    try {
      const user = (req as any).user;
      const paymentData = recordPaymentSchema.parse(req.body);
      
      // Get the student fee to get student ID
      const studentFeeResult = await storage.getAllStudentFees();
      const studentFee = studentFeeResult.find(sf => sf.id === paymentData.studentFeeId);
      
      if (!studentFee) {
        return res.status(404).json({ error: "Student fee not found" });
      }

      const payment = await storage.recordPayment({
        studentId: studentFee.studentId,
        studentFeeId: paymentData.studentFeeId,
        amount: paymentData.amount.toString(),
        paymentMethod: paymentData.paymentMethod || "cash",
        reference: paymentData.reference,
        paymentDate: new Date(paymentData.paymentDate),
        recordedBy: user.id,
        notes: paymentData.notes
      });
      const paySchools = await storage.getStudentSchoolIds([studentFee.studentId]);
      await logActivity(req, { action: 'record_payment', entityType: 'payment', entityId: (payment as any)?.id, schoolId: paySchools.find(s => !!s.schoolId)?.schoolId ?? undefined, newData: { studentId: studentFee.studentId, studentFeeId: paymentData.studentFeeId, amount: paymentData.amount, paymentMethod: paymentData.paymentMethod || 'cash', reference: paymentData.reference } });
      res.json(payment);
    } catch (error) {
      console.error("Record payment error:", error);
      if ((error as any).issues) {
        return res.status(400).json({ error: (error as any).issues[0].message });
      }
      res.status(500).json({ error: "Failed to record payment" });
    }
  });

  // Assign fee to class
  app.post('/api/admin/assign-fee', authenticate, requirePermission('tab_finance'), async (req, res) => {
    try {
      const assignmentData = assignFeeSchema.parse(req.body);
      
      const assignedFees = await storage.assignFeeToClass(
        assignmentData.classId,
        assignmentData.feeTypeId,
        assignmentData.term,
        assignmentData.session,
        assignmentData.dueDate,
        assignmentData.notes
      );

      const feeClass = await storage.getClassById(assignmentData.classId);
      await logActivity(req, { action: 'assign_fee_to_class', entityType: 'fee_type', entityId: assignmentData.feeTypeId, schoolId: feeClass?.schoolId ?? undefined, newData: { classId: assignmentData.classId, feeTypeId: assignmentData.feeTypeId, term: assignmentData.term, session: assignmentData.session, studentCount: assignedFees.length } });
      res.json({ 
        message: `Successfully assigned fee to ${assignedFees.length} students`,
        assignedFees 
      });
    } catch (error) {
      console.error("Assign fee error:", error);
      if ((error as any).issues) {
        return res.status(400).json({ error: (error as any).issues[0].message });
      }
      res.status(500).json({ error: "Failed to assign fee to class" });
    }
  });

  app.get('/api/admin/payments', authenticate, requirePermission('tab_finance'), async (req, res) => {
    try {
      const user = (req as any).user;
      const schoolId = user.role === 'sub-admin' ? user.schoolId : req.query.schoolId as string;
      const term = req.query.term as string;
      const session = req.query.session as string;
      const studentId = req.query.studentId as string;
      const studentFeeId = req.query.studentFeeId as string;
      
      const payments = await storage.getPayments(studentId, studentFeeId, schoolId, term, session);
      res.json(payments);
    } catch (error) {
      console.error("Get payments error:", error);
      res.status(500).json({ error: "Failed to fetch payments" });
    }
  });

  app.get('/api/student/payments', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      
      // Only students can access this endpoint
      if (user.role !== 'student') {
        return res.status(403).json({ error: "Student access required" });
      }

      const student = await storage.getStudentByUserId(user.id);
      if (!student) {
        return res.status(404).json({ error: "Student record not found" });
      }
      
      const term = req.query.term as string;
      const session = req.query.session as string;
      const classId = req.query.classId as string;
      
      const oldPayments = await storage.getPayments(student.id, undefined, undefined, term, session, classId);

      // Also fetch confirmed fee_payment_records for this student
      const conditions: any[] = [
        eq(feePaymentRecords.studentId, student.id),
        eq(feePaymentRecords.status, 'confirmed'),
      ];
      if (term) conditions.push(eq(feePaymentRecords.term, term));
      if (session) conditions.push(eq(feePaymentRecords.session, session));

      const confirmedRecords = await db
        .select({
          id: feePaymentRecords.id,
          amount: feePaymentRecords.amount,
          paymentMethod: feePaymentRecords.paymentMethod,
          paymentDate: feePaymentRecords.paymentDate,
          purpose: feePaymentRecords.purpose,
          notes: feePaymentRecords.notes,
          status: feePaymentRecords.status,
          term: feePaymentRecords.term,
          session: feePaymentRecords.session,
          reference: feePaymentRecords.reference,
        })
        .from(feePaymentRecords)
        .where(and(...conditions));

      const confirmedMapped = confirmedRecords.map((r) => ({
        ...r,
        source: 'record' as const,
        studentFeeId: null,
      }));

      res.json({ oldPayments, confirmedRecords: confirmedMapped });
    } catch (error) {
      console.error("Get student payments error:", error);
      res.status(500).json({ error: "Failed to fetch student payments" });
    }
  });

  // Get academic sessions for students (read-only)
  app.get('/api/student/academic-sessions', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      
      // Only students can access this endpoint
      if (user.role !== 'student') {
        return res.status(403).json({ error: "Student access required" });
      }
      
      const sessions = await storage.getAcademicSessions();
      res.json(sessions);
    } catch (error) {
      console.error("Get academic sessions error:", error);
      res.status(500).json({ error: "Failed to fetch academic sessions" });
    }
  });

  // Get all classes student has been enrolled in (current + historical)
  app.get('/api/student/classes', authenticate, async (req, res) => {
    try {
      const user = (req as any).user;
      
      // Only students can access this endpoint
      if (user.role !== 'student') {
        return res.status(403).json({ error: "Student access required" });
      }

      const student = await storage.getStudentByUserId(user.id);
      if (!student) {
        return res.status(404).json({ error: "Student profile not found" });
      }
      
      const classes = await storage.getStudentEnrolledClasses(student.id);
      res.json(classes);
    } catch (error) {
      console.error("Get student classes error:", error);
      res.status(500).json({ error: "Failed to fetch student classes" });
    }
  });

  // Financial Summary
  app.get('/api/admin/financial-summary', authenticate, requirePermission('tab_finance'), async (req, res) => {
    try {
      const user = (req as any).user;
      const schoolId = user.role === 'sub-admin' ? user.schoolId : req.query.schoolId as string;
      const term = req.query.term as string;
      const session = req.query.session as string;
      
      const summary: any = await storage.getFinancialSummary(schoolId, term, session);

      // Strip granular Finance card data the caller isn't permitted to see.
      // studentsOwing/collectionRate stay visible to anyone with the Finance
      // tab (those cards aren't individually toggleable per the permission spec).
      if (!hasPermission(user.role, user.permissions, 'finance_total_revenue')) {
        delete summary.totalRevenue;
        delete summary.totalPaid;
        delete summary.actualTuitionCollected;
        // typeBreakdown.actualCollected mirrors actualTuitionCollected — strip together
        delete summary.typeBreakdown;
      }
      if (!hasPermission(user.role, user.permissions, 'finance_outstanding_fees')) {
        delete summary.totalOutstanding;
        delete summary.totalFees;
      }
      if (!hasPermission(user.role, user.permissions, 'finance_pos_fees')) {
        delete summary.totalPosFees;
      }

      res.json(summary);
    } catch (error) {
      console.error("Get financial summary error:", error);
      res.status(500).json({ error: "Failed to fetch financial summary" });
    }
  });

  // Per-class tuition collection breakdown
  app.get('/api/admin/financial-summary/by-class', authenticate, requirePermission('finance_class_tuition_breakdown'), async (req, res) => {
    try {
      const user = (req as any).user;
      const schoolId = user.role === 'sub-admin' ? user.schoolId : req.query.schoolId as string;
      const term = req.query.term as string | undefined;
      const session = req.query.session as string | undefined;
      if (!schoolId) {
        return res.status(400).json({ error: 'schoolId is required' });
      }
      const rows = await storage.getTuitionCollectionByClass(schoolId, term, session);
      res.json(rows);
    } catch (error) {
      console.error("Get tuition collection by class error:", error);
      res.status(500).json({ error: "Failed to fetch tuition collection by class" });
    }
  });

  // Reuse the existing attendance and comment APIs without granting admin access.
  const canTeacherAccessClass = async (actor: any, classId: string, permission: string) => {
    if (actor?.role !== 'teacher' || !actor.schoolId || !teacherClassIds(actor).includes(classId) ||
        !hasPermission(actor.role, actor.permissions, permission)) return false;
    const cls = await storage.getClassById(classId);
    return cls?.schoolId === actor.schoolId;
  };

  // Keep existing read permissions. Staff writes check the period under the
  // school lock inside the transaction, including saves from offline sessions.
  const canTeacherAccessClassPeriod = async (actor: any, classId: string, term: string, session: string, permission: string) => {
    if (!(await canTeacherAccessClass(actor, classId, permission))) return false;
    const academic = await storage.getCurrentAcademicInfo(actor.schoolId);
    return !!term && !!session && academic.currentTerm === term && academic.currentSession === session;
  };

  // Academy-wide total school days, stored by academic period in existing settings.
  // The next-term date is a calendar setting, not a publish action.
  app.get("/api/admin/next-term-date", authenticate, async (req, res) => {
    const actor = (req as any).user;
    if (actor.role !== "admin" && (actor.role !== "sub-admin" || !hasPermission(actor.role, actor.permissions, "tab_reports"))) return res.status(403).json({error:"Report access required"});
    const { term, session } = req.query;
    if (typeof term !== "string" || typeof session !== "string" || !validAttendancePeriod(term, session)) return res.status(400).json({error:"Select a valid term and session"});
    try {
      const setting = await storage.getSetting(nextTermDateKey(term, session));
      res.set("Cache-Control", "no-store");
      return res.json({date:readNextTermDate(setting?.value)});
    } catch(error) { console.error("Read next term date",error); return res.status(500).json({error:"Could not load next term date"}); }
  });
  app.put("/api/admin/next-term-date", authenticate, requireMainAdmin, async (req, res) => {
    const { term, session, date } = req.body ?? {};
    if (typeof term !== "string" || typeof session !== "string" || !validAttendancePeriod(term, session) || !validNextTermDate(date)) return res.status(400).json({error:"Select a valid term, session and date"});
    try {
      await storage.setSetting(nextTermDateKey(term, session), date);
      await logActivity(req, { action:"set_next_term_date", entityType:"school", schoolId:null, newData:{term,session,date} });
      return res.json({date});
    } catch(error) { console.error("Save next term date",error); return res.status(500).json({error:"Could not confirm next term date"}); }
  });

  app.get("/api/admin/attendance/total-days", authenticate, async (req, res) => {
    const actor = (req as any).user;
    if (actor.role !== "admin" && actor.role !== "sub-admin" &&
        !(actor.role === "teacher" && hasPermission(actor.role, actor.permissions, "teacher_attendance_access"))) {
      return res.status(403).json({ error: "Attendance access denied" });
    }
    const { term, session } = req.query;
    if (typeof term !== "string" || typeof session !== "string" || !validAttendancePeriod(term, session)) return res.status(400).json({ error: "Select a valid academic term and session" });
    try {
      const setting = await storage.getSetting(attendanceTotalKey(term, session));
      res.set("Cache-Control", "no-store");
      return res.json({ totalDays: readAttendanceTotal(setting?.value) });
    } catch (error) {
      console.error("Error reading academy attendance total", error);
      return res.status(500).json({ error: "Could not load total school days" });
    }
  });
  app.put("/api/admin/attendance/total-days", authenticate, requireMainAdmin, async (req, res) => {
    const { term, session, totalDays } = req.body ?? {};
    if (typeof term !== "string" || typeof session !== "string" || !validAttendancePeriod(term, session) || !validTotalSchoolDays(totalDays)) {
      return res.status(400).json({ error: "Select a valid term, session and 1–200 whole school days" });
    }
    try {
      const result = await storage.setAcademyAttendanceTotal(term, session, totalDays);
      await logActivity(req, { action: "set_academy_attendance_total", entityType: "school", schoolId: null, newData: { term, session, ...result } });
      return res.json(result);
    } catch (error) {
      if (error instanceof AttendanceTotalConflict) return res.status(409).json({ error: error.message });
      console.error("Error saving academy attendance total", error);
      return res.status(500).json({ error: "Could not confirm total school days update" });
    }
  });

  // Attendance tracking routes
  app.get("/api/admin/attendance/class/:classId", authenticate, async (req: Request, res: Response) => {
    const { classId } = req.params;
    const { term, session } = req.query;
    const user = (req as any).user;

    try {
      if (user.role === "teacher") {
        if (typeof term !== "string" || typeof session !== "string" ||
            !(await canTeacherAccessClassPeriod(user, classId, term, session, "teacher_attendance_access"))) {
          return res.status(403).json({ error: "Attendance access is limited to approved teachers, assigned classes and the current term" });
        }
      } else if (user.role !== "admin" && user.role !== "sub-admin") {
        return res.status(403).json({ error: "Attendance access denied" });
      }
      if (user.role === "sub-admin") {
        const cls = await storage.getClassById(classId);
        if (!cls || !user.schoolId || cls.schoolId !== user.schoolId) return res.status(403).json({ error: "Class is outside your school" });
      }

      if (!term || !session) {
        return res.status(400).json({ error: "Term and session are required" });
      }

      const attendanceRecords = await storage.getClassAttendance(classId, term as string, session as string);
      if (user.role === "teacher") {
        const roster = new Set((await storage.getStudentsByClass(classId)).map(student => student.id));
        return res.json(attendanceRecords.filter(record => roster.has(record.studentId)).map(({studentId, classId, term, session, totalDays, presentDays, absentDays}) => ({studentId, classId, term, session, totalDays, presentDays, absentDays})));
      }
      res.json(attendanceRecords);
    } catch (error) {
      console.error("Error fetching class attendance:", error);
      res.status(500).json({ error: "Failed to fetch attendance data" });
    }
  });

  app.post("/api/admin/attendance", authenticate, async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      if (!["admin", "sub-admin", "teacher"].includes(user.role)) {
        return res.status(403).json({ error: "Attendance access denied" });
      }

      const validatedData = addAttendanceSchema.parse(req.body);
      if (!validAttendancePeriod(validatedData.term, validatedData.session) ||
          !validTotalSchoolDays(validatedData.totalDays) ||
          ![validatedData.presentDays, validatedData.absentDays].every(Number.isInteger)) {
        return res.status(400).json({ error: "Enter valid whole attendance days for a valid term and session" });
      }
      if (user.role === "teacher") {
        const { classId, term, session, studentId } = validatedData;
        if (!(await canTeacherAccessClass(user, classId, "teacher_attendance_access"))) {
          return res.status(403).json({ error: "Attendance access is limited to approved teachers, assigned classes and the current term" });
        }
        const roster = await storage.getStudentsByClass(classId);
        if (!roster.some(student => student.id === studentId)) return res.status(403).json({ error: "Student is not in your assigned class" });
        const existing = await storage.getAttendanceByStudent(studentId, term, session);
        if (existing && existing.classId !== classId) return res.status(409).json({ error: "Attendance exists under another class. Contact the administrator." });
      }
      if (user.role === "sub-admin") {
        const cls = await storage.getClassById(validatedData.classId);
        if (!cls || !user.schoolId || cls.schoolId !== user.schoolId) return res.status(403).json({ error: "Class is outside your school" });
        const roster = await storage.getStudentsByClass(validatedData.classId);
        if (!roster.some(student => student.id === validatedData.studentId)) return res.status(403).json({ error: "Student is not in this class" });
      }
      const attendance = await storage.upsertAttendance(validatedData, user, true);
      
      res.json(attendance);
    } catch (error: any) {
      if (error instanceof AcademicPeriodLocked) return res.status(403).json({ code: "ACADEMIC_PERIOD_LOCKED", error: error.message });
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Invalid attendance data", details: error.errors });
      }
      if (error instanceof AttendanceTotalConflict) return res.status(409).json({ error: error.message });
      console.error("Error recording attendance:", error);
      res.status(500).json({ error: "Failed to record attendance" });
    }
  });

  app.get("/api/admin/attendance/student/:studentId", authenticate, async (req: Request, res: Response) => {
    const { studentId } = req.params;
    const { term, session } = req.query;
    const user = (req as any).user;

    try {
      if (user.role !== "admin" && user.role !== "sub-admin") {
        return res.status(403).json({ error: "Only admins and sub-admins can view attendance" });
      }

      const attendanceRecords = await storage.getStudentAttendance(studentId, term as string, session as string);
      res.json(attendanceRecords);
    } catch (error) {
      console.error("Error fetching student attendance:", error);
      res.status(500).json({ error: "Failed to fetch attendance data" });
    }
  });

  // Branch authorization for every report-related student/class lookup.
  const mayAccessReportClass = async (actor: any, classId: string): Promise<boolean> => {
    if (actor.role === 'admin') return true;
    if (actor.role !== 'sub-admin' || !actor.schoolId) return false;
    const cls = await storage.getClassById(classId);
    return !!cls && cls.schoolId === actor.schoolId;
  };

  // Report Card Management routes
  // Comment access is denied to every teacher/sub-admin by default.
  // Main administrators explicitly grant per-user access in Settings > Users >
  // Manage Access; a Scores or Reports tab permission alone never grants it.
  // The authenticated user is loaded from the database for each request, so
  // revocation takes effect on the server immediately.
  const canAccessReportComments = (req: Request, res: Response, next: NextFunction) => {
    const actor = (req as any).user;
    if (!actor || !["admin", "sub-admin", "teacher"].includes(actor.role) ||
        !hasPermission(actor.role, actor.permissions, "report_comments_teacher_access") ||
        (actor.role !== "teacher" && !hasPermission(actor.role, actor.permissions, "tab_scores") &&
         !hasPermission(actor.role, actor.permissions, "tab_reports"))) {
      return res.status(403).json({ error: "Report comments are disabled for this account. Only the main administrator can enable access." });
    }
    next();
  };

  app.get("/api/admin/report-comments/:classId/:term/:session", authenticate, canAccessReportComments, async (req: Request, res: Response) => {
    try {
      const actor = (req as any).user;
      const { classId, term, session } = req.params;
      if (actor.role === "teacher" && !(await canTeacherAccessClassPeriod(actor, classId, term, session, "report_comments_teacher_access"))) {
        return res.status(403).json({ error: "Comments are limited to your assigned classes and the current term" });
      }
      const cls = await storage.getClassById(classId);
      if (!cls || (actor.role === "sub-admin" && cls.schoolId !== actor.schoolId)) {
        return res.status(403).json({ error: "Class is outside your school" });
      }
      const classCode = resolveReportCommentClassCode(classId, cls.name);
      if (!classCode) return res.status(400).json({ error: "Class needs a recognised Play, Pre-Nursery, Nursery, KG, Basic, JSS or SS level before comments can be assigned" });
      const academic = await storage.getCurrentAcademicInfo(cls.schoolId || undefined);
      const historical = !!academic.currentSession &&
        (academic.currentSession !== session || academic.currentTerm !== term);
      const [roster, existing, classScores, classSubjectList, selections] = await Promise.all([
        historical ? storage.getStudentsByClassTermSession(classId, term, session) : storage.getStudentsByClass(classId),
        db.select().from(studentReportComments).where(and(
          eq(studentReportComments.classId, classId), eq(studentReportComments.term, term), eq(studentReportComments.session, session),
        )),
        db.select({
          studentId: assessments.studentId, subjectId: assessments.subjectId,
          firstCA: assessments.firstCA, secondCA: assessments.secondCA, exam: assessments.exam,
        }).from(assessments).where(and(
          eq(assessments.classId, classId), eq(assessments.term, term), eq(assessments.session, session),
        )),
        storage.getClassSubjects(classId, session),
        db.select({ studentId: studentSubjectRegistrations.studentId, subjectIds: studentSubjectRegistrations.subjectIds })
          .from(studentSubjectRegistrations).where(and(
            eq(studentSubjectRegistrations.classId, classId), eq(studentSubjectRegistrations.session, session),
          )),
      ]);
      const assignedSubjects = new Map(classSubjectList.map(subject => [subject.id, subject]));
      const optionalByStudent = new Map(selections.map(row => [row.studentId, new Set(row.subjectIds)]));
      const current = new Map(existing.map(row => [row.studentId, row]));
      res.json({
        classCode,
        term, session, classId, historical,
        teacherOptions: getReportCommentOptions(classCode, "teacher"),
        // Approved teachers may only see teacher comments, not principal options.
        principalOptions: actor.role === "admin" ? getReportCommentOptions(classCode, "principal") : [],
        students: roster.map(st => {
          const records = classScores.filter(row => {
            if (row.studentId !== st.id) return false;
            const subject = assignedSubjects.get(row.subjectId);
            if (!subject) return false;
            return !subject.isOptional || optionalByStudent.get(st.id)?.has(row.subjectId);
          });
          const validScores = records.filter(row =>
            row.firstCA != null && row.secondCA != null && row.exam != null
          ).map(row => Number(row.firstCA) + Number(row.secondCA) + Number(row.exam));
          const average = validScores.length
            ? validScores.reduce((a, b) => a + b, 0) / validScores.length : null;
          return {
            studentId: st.id,
            rollNumber: st.studentId,
            name: [st.user.firstName, st.user.middleName, st.user.lastName].filter(Boolean).join(" "),
            teacherCommentId: current.get(st.id)?.teacherCommentId ?? null,
            principalCommentId: actor.role === "admin" ? current.get(st.id)?.principalCommentId ?? null : null,
            savedPrincipalComment: actor.role === "admin" && current.get(st.id)?.principalCommentId ? validateReportCommentId(current.get(st.id)!.principalCommentId!, classCode, "principal") : null,
            principalSuggestedId: actor.role === "admin" && average !== null
              ? getSuggestedPrincipalOption(classCode, average, st.id)?.id ?? null : null,
          };
        }),
      });
    } catch (error) {
      console.error("Could not load report comments:", error);
      res.status(500).json({ error: "Could not load report comment selections" });
    }
  });

  app.put("/api/admin/report-comments/:classId/:term/:session/:studentId", authenticate, canAccessReportComments, async (req: Request, res: Response) => {
    try {
      const actor = (req as any).user;
      const { classId, term, session, studentId } = req.params;
      const input = z.object({
        role: z.enum(["teacher", "principal"]),
        commentId: z.string().max(20).nullable(),
      }).safeParse(req.body);
      if (!input.success) return res.status(400).json({ error: "A valid comment type and ID are required" });
      if (input.data.role === "principal" && actor.role !== "admin") {
        return res.status(403).json({ error: "Only the main administrator can approve principal remarks" });
      }
      if (actor.role === "teacher" && !(await canTeacherAccessClass(actor, classId, "report_comments_teacher_access"))) {
        return res.status(403).json({ error: "Comments are limited to your assigned classes and the current term" });
      }
      const cls = await storage.getClassById(classId);
      if (!cls || (actor.role === "sub-admin" && cls.schoolId !== actor.schoolId)) {
        return res.status(403).json({ error: "Class is outside your school" });
      }
      const classCode = resolveReportCommentClassCode(classId, cls.name);
      if (!classCode) return res.status(400).json({ error: "Class level is not recognised by the approved comment library" });
      if (input.data.commentId && !validateReportCommentId(input.data.commentId, classCode, input.data.role)) {
        return res.status(400).json({ error: "The selected comment does not belong to this class and remark type" });
      }
      const [student] = await db.select({ id: students.id, classId: students.classId })
        .from(students).where(eq(students.id, studentId)).limit(1);
      if (!student) return res.status(404).json({ error: "Student not found" });
      if (actor.role === "teacher") {
        const roster = await storage.getStudentsByClass(classId);
        if (!roster.some(student => student.id === studentId)) return res.status(403).json({ error: "Student is not in your assigned class" });
      }
      if (student.classId !== classId) {
        // Allow a previous year's class only when academic evidence exists for
        // that student. Avoid assigning comments to unrelated classes.
        const evidence = await db.select({ id: assessments.id }).from(assessments).where(and(
          eq(assessments.studentId, studentId), eq(assessments.classId, classId),
          eq(assessments.term, term), eq(assessments.session, session),
        )).limit(1);
        if (!evidence.length) return res.status(403).json({ error: "Student is not in this class for the selected period" });
      }
      const values = input.data.role === "teacher"
        ? { teacherCommentId: input.data.commentId, teacherUpdatedBy: actor.id, updatedAt: new Date() }
        : { principalCommentId: input.data.commentId, principalUpdatedBy: actor.id, updatedAt: new Date() };
      await db.transaction(async tx => {
        await assertAcademicWrite(tx, actor, {term, session});
        await tx.insert(studentReportComments).values({
          studentId, classId, term, session,
          ...values,
        }).onConflictDoUpdate({
          target: [studentReportComments.studentId, studentReportComments.classId,
            studentReportComments.term, studentReportComments.session],
          set: values,
        });
      });
      await logActivity(req, {
        action: input.data.role === "teacher" ? "save_teacher_comment" : "save_principal_remark",
        entityType: "report_card", schoolId: cls.schoolId ?? undefined,
        newData: { studentId, classId, term, session, commentId: input.data.commentId },
      });
      res.json({ success: true, ...values });
    } catch (error) {
      if (error instanceof AcademicPeriodLocked) return res.status(403).json({ code: "ACADEMIC_PERIOD_LOCKED", error: error.message });
      console.error("Unable to save report comment:", error);
      res.status(500).json({ error: "Unable to save report comment" });
    }
  });

  app.get("/api/admin/generated-reports", authenticate, requirePermission('tab_reports'), async (req: Request, res: Response) => {
    const user = (req as any).user;
    
    try {
      if (user.role !== "admin" && user.role !== "sub-admin") {
        return res.status(403).json({ error: "Only admins and sub-admins can view generated reports" });
      }

      const schoolId = user.role === 'sub-admin' ? user.schoolId : (req.query.schoolId as string | undefined);
      if (user.role === "sub-admin" && !schoolId) return res.status(403).json({error:"School access required"});
      const reportCards = await storage.getAllGeneratedReportCards(schoolId || undefined);
      const activeVersions = reportCards.length
        ? await db.select({
          reportCardId: reportCardVersions.reportCardId,
          version: reportCardVersions.version,
        }).from(reportCardVersions).where(and(
          inArray(reportCardVersions.reportCardId, reportCards.map(r => r.id)),
          eq(reportCardVersions.isCurrent, true),
        )) : [];
      const versionsByReport = new Map(activeVersions.map(v => [v.reportCardId, v.version]));
      const studentIds = Array.from(new Set(reportCards.map(r => r.studentId)));
      const publicIds = studentIds.length ? await db.select({id: students.id, displayId: students.studentId}).from(students).where(inArray(students.id, studentIds)) : [];
      const publicIdByStudent = new Map(publicIds.map(row => [row.id, row.displayId]));
      res.json(reportCards.map(r => ({ ...r, displayId: publicIdByStudent.get(r.studentId) ?? "", issuedVersion: versionsByReport.get(r.id) ?? null })));
    } catch (error) {
      console.error("Error fetching generated report cards:", error);
      res.status(500).json({ error: "Failed to fetch report cards" });
    }
  });

  // Read-only class results review; does not issue, publish, or change scores.
  app.get("/api/admin/academic-broadsheet", authenticate, requirePermission("tab_reports"), async (req, res) => {
    try {
      const { classId, term, session } = req.query;
      if (typeof classId !== "string" || !classId || typeof term !== "string" ||
          !["First Term", "Second Term", "Third Term"].includes(term) ||
          typeof session !== "string" || !/^\d{4}\/\d{4}$/.test(session)) {
        return res.status(400).json({ error: "Choose a class, term and academic session" });
      }
      const actor = (req as any).user;
      const cls = await storage.getClassById(classId);
      if (!cls || (actor.role !== "admin" && (!actor.schoolId || actor.schoolId !== cls.schoolId))) {
        return res.status(403).json({ error: "Class is outside your school" });
      }
      const academic = await storage.getCurrentAcademicInfo(cls.schoolId || undefined);
      const promoted = cls.schoolId ? await storage.hasBulkPromotionForSession(cls.schoolId, session) : { promoted: false };
      const historical = promoted.promoted || academic.currentSession !== session || academic.currentTerm !== term;
      const [roster, configuredSubjects, preserved, registrationRows, generated] = await Promise.all([
        historical ? storage.getStudentsByClassTermSession(classId, term, session) : storage.getStudentsByClass(classId),
        storage.getClassSubjects(classId, session),
        loadPreservedSubjectReport(classId, session, term),
        db.select().from(studentSubjectRegistrations).where(and(
          eq(studentSubjectRegistrations.classId, classId), eq(studentSubjectRegistrations.session, session)
        )),
        storage.getGeneratedReportCardsByClass(classId),
      ]);
      const subjectList = (preserved?.subjects ?? configuredSubjects).map(subject => ({
        id: subject.id, name: subject.name,
        optional: configuredSubjects.find(s => s.id === subject.id)?.isOptional === true,
      }));
      const scores = preserved?.scores ?? await storage.getAssessmentsByClassTermSession(classId, term, session);
      const senior = /-SS[23]$/i.test(classId) || /S\.?S\.?S?\.?\s*[23]\b/i.test(cls.name);
      const registrationByStudent = new Map(registrationRows.map(r => [r.studentId, new Set(r.subjectIds)]));
      const generatedIds = new Set(generated.filter(r => r.term === term && r.session === session).map(r => r.studentId));
      const scoreIndex = new Map(scores.map(r => [JSON.stringify([r.studentId, r.subjectId]), r]));
      const rows = roster.map(student => {
        const registered = registrationByStudent.get(student.id);
        const cells = subjectList.map(subject => {
          const row = scoreIndex.get(JSON.stringify([student.id, subject.id]));
          const required = !senior || !subject.optional || !!registered?.has(subject.id);
          if (!required) return { subjectId: subject.id, state: row && SCORE_FIELDS.some(field => Number(row[field] ?? 0) > 0) ? "review" : "not-registered", total: null };
          const complete = !!row && SCORE_FIELDS.every(field => preserved
            ? typeof row[field] === "number" && Number.isInteger(row[field]) && Number(row[field]) >= 0 && Number(row[field]) <= (field === "exam" ? 60 : 20)
            : isRecordedScore(row, field));
          return { subjectId: subject.id, state: complete ? "complete" : "missing", total: complete ? Number(row!.firstCA) + Number(row!.secondCA) + Number(row!.exam) : null };
        });
        const required = cells.filter(c => c.state !== "not-registered");
        const complete = required.length > 0 && required.every(c => c.state === "complete");
        const total = complete ? required.reduce((sum, c) => sum + (c.total ?? 0), 0) : null;
        return { studentId: student.id, displayId: student.studentId, name: formatStudentName(student.user), cells,
          total, average: total === null ? null : Math.round(total / required.length * 100) / 100,
          generated: generatedIds.has(student.id) };
      }).sort((a, b) => a.name.localeCompare(b.name));
      res.setHeader("Cache-Control", "no-store");
      res.json({ className: cls.name, term, session, historical, subjects: subjectList, rows });
    } catch (error) {
      console.error("Academic broadsheet error:", error);
      res.status(500).json({ error: "Could not load academic broadsheet" });
    }
  });

  // Preview the same payload as official generation without publishing or writing.
  app.get("/api/admin/report-card-preview", authenticate, requirePermission("tab_reports"), async (req, res) => {
    try {
      const { classId, term, session, studentId } = req.query;
      if (typeof classId !== "string" || !classId || typeof studentId !== "string" || !studentId ||
          typeof term !== "string" || !["First Term", "Second Term", "Third Term"].includes(term) ||
          typeof session !== "string" || !/^\d{4}\/\d{4}$/.test(session)) {
        return res.status(400).json({ error: "Class, student, term and session are required" });
      }
      const actor = (req as any).user;
      const cls = await storage.getClassById(classId);
      if (!cls || (actor.role !== "admin" && (!actor.schoolId || actor.schoolId !== cls.schoolId))) {
        return res.status(403).json({ error: "Class is outside your school" });
      }
      const academic = await storage.getCurrentAcademicInfo(cls.schoolId || undefined);
      const promoted = cls.schoolId ? await storage.hasBulkPromotionForSession(cls.schoolId, session) : { promoted: false };
      const historical = promoted.promoted || academic.currentSession !== session || academic.currentTerm !== term;
      const roster = historical ? await storage.getStudentsByClassTermSession(classId, term, session) : await storage.getStudentsByClass(classId);
      if (!roster.some(student => student.id === studentId)) return res.status(404).json({ error: "Student is not in this class and period" });
      const payload = await buildIssuedReport({ classId, term, session, studentId }, { preview: true });
      res.setHeader("Cache-Control", "no-store");
      res.json(payload);
    } catch (error) {
      if (error instanceof ReportIssueError) return res.status(error.status).json({ error: error.message });
      console.error("Report card preview error:", error);
      res.status(500).json({ error: "Could not load report preview" });
    }
  });

  // Small, read-only draft batches share the class data and authorization check.
  // Keep school scope, historical roster membership and the existing builder's
  // mark checks; never publish or create official versions here.
  app.get("/api/admin/report-card-preview-batch", authenticate, requirePermission("tab_reports"), async (req, res) => {
    try {
      const { classId, term, session, studentIds } = req.query;
      const parsed = z.object({
        classId: z.string().min(1),
        term: z.enum(["First Term", "Second Term", "Third Term"]),
        session: z.string().regex(/^\d{4}\/\d{4}$/),
        studentIds: z.string().transform(value => value.split(",")).pipe(z.array(z.string().uuid()).min(1).max(12)),
      }).safeParse({ classId, term, session, studentIds });
      if (!parsed.success) return res.status(400).json({ error: "Select up to 12 students in a class, term and session" });
      const period = parsed.data;
      const ids = Array.from(new Set(period.studentIds));
      const actor = (req as any).user;
      const cls = await storage.getClassById(period.classId);
      if (!cls || (actor.role !== "admin" && (!actor.schoolId || actor.schoolId !== cls.schoolId))) {
        return res.status(403).json({ error: "Class is outside your school" });
      }
      const academic = await storage.getCurrentAcademicInfo(cls.schoolId || undefined);
      const promoted = cls.schoolId ? await storage.hasBulkPromotionForSession(cls.schoolId, period.session) : { promoted: false };
      const historical = promoted.promoted || academic.currentSession !== period.session || academic.currentTerm !== period.term;
      const roster = historical ? await storage.getStudentsByClassTermSession(period.classId, period.term, period.session) : await storage.getStudentsByClass(period.classId);
      const rosterIds = new Set(roster.map(student => student.id));
      if (ids.some(id => !rosterIds.has(id))) return res.status(404).json({ error: "A selected student is not in this class and period. Refresh the roster." });
      const previewClassData = await loadDraftReportClassData(period.classId, period.term, period.session);
      const reports = [];
      for (const studentId of ids) {
        try {
          const payload = await buildIssuedReport({ studentId, classId: period.classId, term: period.term, session: period.session }, { preview: true, previewClassData });
          reports.push({ studentId, params: payload.params });
        } catch (error) {
          if (error instanceof ReportIssueError) {
            const student = roster.find(row => row.id === studentId);
            throw new ReportIssueError((student ? formatStudentName(student.user) + ": " : "") + error.message, error.status);
          }
          throw error;
        }
      }
      res.setHeader("Cache-Control", "no-store, private");
      res.json({ reports });
    } catch (error) {
      if (error instanceof ReportIssueError) return res.status(error.status).json({ error: error.message });
      console.error("Batch draft report preview error:", error);
      res.status(500).json({ error: "Could not load selected report previews" });
    }
  });

  // Generate a single text-based PDF on the server, with no publication or writes.
  // Accept IDs only: never render report payloads submitted by a browser.
  app.post("/api/admin/report-cards/batch-pdf", authenticate, requirePermission("tab_reports"), async (req, res) => {
    res.setHeader("Cache-Control", "no-store, private");
    const parsed = z.discriminatedUnion("kind", [
      z.object({kind:z.literal("official"), reportIds:z.array(z.string().uuid()).min(1).max(MAX_SERVER_REPORT_PDF_PAGES)}).strict(),
      z.object({
        kind:z.literal("draft"), term:z.enum(["First Term","Second Term","Third Term"]),
        session:z.string().regex(/^\d{4}\/\d{4}$/),
        students:z.array(z.object({classId:z.string().min(1).max(50),studentId:z.string().uuid()}).strict()).min(1).max(MAX_SERVER_REPORT_PDF_PAGES)
      }).strict(),
    ]).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({error:"Select valid report IDs and a reporting period (up to " + MAX_SERVER_REPORT_PDF_PAGES + " reports)."});
    const input = parsed.data;
    const ids = input.kind === "official" ? input.reportIds : input.students.map(row=>JSON.stringify([row.classId,row.studentId]));
    if (new Set(ids).size !== ids.length) return res.status(400).json({error:"Duplicate reports in the selection. Refresh and try again."});
    let executable: string;
    try { reportChromiumIdentity(); executable = await findReportChromium(); }
    catch (error) { return res.status(503).json({error:error instanceof Error ? error.message : "Server PDF renderer unavailable", fallback:true}); }
    const release = acquireReportPdfSlot();
    if (!release) return res.status(429).json({error:"Another server PDF batch is being prepared. Please try again in a moment."});
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(), 50_000);
    const cancel = () => { if (!res.writableEnded) controller.abort(); };
    res.once("close",cancel);
    try {
      const actor = (req as any).user;
      const reports = input.kind === "official"
        ? await loadOfficialPdfSnapshots(actor,input.reportIds,controller.signal)
        : await loadDraftPdfSnapshots(actor,input.term,input.session,input.students,controller.signal);
      if (reports.length !== ids.length) throw new ReportIssueError("A selected report is missing. No incomplete PDF was saved.",409);
      const [contactSetting,logoSetting] = await Promise.all([
        storage.getSetting(REPORT_CONTACT_SETTING_KEY),storage.getSetting("academy_logo"),
      ]);
      const result = await renderServerReportPdf(reports,{
        scope:JSON.stringify([actor.id,actor.role,actor.schoolId]),contact:readReportContact(contactSetting?.value),
        academyLogo:logoSetting?.value ?? undefined,authorization:req.headers.authorization,
        executable,signal:controller.signal,
      });
      if (res.destroyed) return;
      if (controller.signal.aborted) throw new ServerPdfUnavailable("Server PDF rendering timed out");
      res.setHeader("Content-Type","application/pdf");
      res.setHeader("Content-Disposition",'attachment; filename="Seat_of_Wisdom_Reports_A4.pdf"');
      res.setHeader("X-Content-Type-Options","nosniff");
      res.setHeader("X-Report-Page-Count",String(reports.length));
      res.setHeader("X-Report-Small-Print",String(result.smallPrint));
      res.setHeader("X-Report-PDF-Cache",result.cacheHit ? "hit" : "miss");
      res.send(result.pdf);
    } catch (error) {
      if (res.destroyed) return;
      if (error instanceof ReportIssueError) return res.status(error.status).json({error:error.message});
      if (error instanceof ServerPdfUnavailable || error instanceof UnsupportedReportAssetError || controller.signal.aborted) {
        console.warn("Server report PDF unavailable:", error instanceof Error ? error.message : "cancelled");
        return res.status(503).json({error:"Server PDF rendering unavailable. Using the browser exporter.",fallback:true});
      }
      // Database or unexpected errors are not masked as successful exports.
      console.error("Server report PDF error:", error);
      return res.status(500).json({error:"Unable to prepare the selected reports."});
    } finally {
      clearTimeout(timer); res.removeListener("close",cancel); release();
    }
  });

  // Bulk PDF exports must read *only* the current immutable official versions.
  // The browser downloads A4 PDF pages; this route returns at most 80 approved
  // report snapshots per request, with branch-level authorization on each row.
  // Never silently regenerate legacy reports using today's changed marks.
  app.post("/api/admin/generated-reports/export-snapshots", authenticate, requirePermission('tab_reports'), async (req: Request, res: Response) => {
    try {
      const actor = (req as any).user;
      const parsed = z.object({
        reportIds: z.array(z.string().uuid()).min(1).max(80),
      }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({
        error: "Select between 1 and 80 report IDs per export request",
      });
      const uniqueIds = Array.from(new Set(parsed.data.reportIds));
      const rows = await db.select({
        report: generatedReportCards,
        version: reportCardVersions,
        schoolId: classes.schoolId,
      }).from(generatedReportCards)
        .innerJoin(classes, eq(generatedReportCards.classId, classes.id))
        .leftJoin(reportCardVersions, and(
          eq(reportCardVersions.reportCardId, generatedReportCards.id),
          eq(reportCardVersions.isCurrent, true),
        ))
        .where(inArray(generatedReportCards.id, uniqueIds));
      if (rows.length !== uniqueIds.length) return res.status(404).json({
        error: "One or more selected reports no longer exist. Refresh the list before downloading.",
      });
      if (rows.some(row => !row.report.isCurrent)) return res.status(409).json({
        error: "One or more selected reports are no longer current. Refresh the list.",
      });
      if (rows.some(row => actor.role === "sub-admin" && (
        !actor.schoolId || row.schoolId !== actor.schoolId
      ))) return res.status(403).json({
        error: "One or more selected reports belong to another school.",
      });
      const missingArchive = rows.filter(row => !row.version || !row.version.snapshot ||
        typeof row.version.snapshot !== "object" ||
        !("params" in row.version.snapshot));
      if (missingArchive.length > 0) return res.status(409).json({
        error: `${missingArchive.length} selected report(s) have no official snapshot. Review and archive these legacy reports before bulk downloading.`,
        legacyCount: missingArchive.length,
      });
      const byId = new Map(rows.map(row => [row.report.id, row]));
      const reports = uniqueIds.map(id => {
        const row = byId.get(id)!;
        return {
          reportId: row.report.id,
          studentName: row.report.studentName,
          className: row.report.className,
          term: row.report.term,
          session: row.report.session,
          version: row.version!.version,
          params: (row.version!.snapshot as { params: unknown }).params,
        };
      });
      res.setHeader("Cache-Control", "no-store, private");
      res.json({ reports });
    } catch (error) {
      console.error("Bulk report snapshot export error:", error);
      res.status(500).json({ error: "Unable to prepare official report cards for bulk download" });
    }
  });

  app.get("/api/admin/generated-reports/student/:studentId", authenticate, requirePermission('tab_reports'), async (req: Request, res: Response) => {
    const { studentId } = req.params;
    const user = (req as any).user;
    
    try {
      if (user.role !== "admin" && user.role !== "sub-admin") {
        return res.status(403).json({ error: "Only admins and sub-admins can view student reports" });
      }

      const reportCards = await storage.getGeneratedReportCardsByStudent(studentId);
      const scopedReports = user.role === 'admin' ? reportCards
        : (await Promise.all(reportCards.map(async report =>
            await mayAccessReportClass(user, report.classId) ? report : null
          ))).filter(Boolean);
      res.json(scopedReports);
    } catch (error) {
      console.error("Error fetching student report cards:", error);
      res.status(500).json({ error: "Failed to fetch student report cards" });
    }
  });


  // SS2/SS3 only: mandatory class subjects need no student registration.
  // For an optional subject, register the students who take it for this session.
  const isSeniorElectiveClass = (cls: { id: string; name: string }) =>
    /-SS[23]$/i.test(cls.id) || /S\.?S\.?S?\.?\s*[23]\b/i.test(cls.name);

  app.get("/api/admin/report-subjects/:classId/:session", authenticate, requirePermission('tab_reports'), async (req: Request, res: Response) => {
    try {
      const actor = (req as any).user;
      const { classId, session } = req.params;
      if (actor.role !== "admin" && actor.role !== "sub-admin") return res.status(403).json({ error: "Admin access required" });
      const cls = await storage.getClassById(classId);
      if (!cls || (actor.role === "sub-admin" && cls.schoolId !== actor.schoolId)) {
        return res.status(403).json({ error: "Class is outside your school" });
      }
      if (!isSeniorElectiveClass(cls)) return res.status(400).json({ error: "This register is for SS2 and SS3 only" });
      const [availableSubjects, registrations, classStudents] = await Promise.all([
        storage.getClassSubjects(classId, session),
        db.select().from(studentSubjectRegistrations).where(and(
          eq(studentSubjectRegistrations.classId, classId),
          eq(studentSubjectRegistrations.session, session),
        )),
        storage.getStudentsByClass(classId),
      ]);
      // Read-only evidence: existing scores may imply an optional-subject choice.
      // Do not auto-select: zero-only rows may be empty placeholders or true zero marks.
      const studentIds = classStudents.map(st => st.id);
      const scoreRows = studentIds.length ? await db.select({
        studentId: assessments.studentId,
        subjectId: assessments.subjectId,
        term: assessments.term,
        firstCA: assessments.firstCA,
        secondCA: assessments.secondCA,
        exam: assessments.exam,
      }).from(assessments).where(and(
        eq(assessments.classId, classId),
        eq(assessments.session, session),
        inArray(assessments.studentId, studentIds),
      )) : [];
      const availableIds = new Set(availableSubjects.filter(s => s.isOptional).map(s => s.id));
      const evidence = new Map<string, {
        studentId: string; subjectId: string; hasPositiveMark: boolean; terms: string[];
      }>();
      for (const row of scoreRows) {
        if (!availableIds.has(row.subjectId)) continue;
        const key = row.studentId + ":" + row.subjectId;
        const old = evidence.get(key);
        const hasPositive = [row.firstCA, row.secondCA, row.exam].some(v => Number(v ?? 0) > 0);
        evidence.set(key, {
          studentId: row.studentId,
          subjectId: row.subjectId,
          hasPositiveMark: !!old?.hasPositiveMark || hasPositive,
          terms: [...new Set([...(old?.terms || []), row.term])],
        });
      }
      let readOnlyReason: string | null = null;
      try {
        await assertRegistrationWrite(db, actor, classId, session);
      } catch (error) {
        if (!(error instanceof AcademicPeriodLocked)) throw error;
        readOnlyReason = error.message;
      }
      res.json({ availableSubjects, registrations, existingScores: [...evidence.values()], readOnlyReason });
    } catch (error) {
      console.error("Failed to fetch elective registrations:", error);
      res.status(500).json({ error: "Could not fetch elective registrations" });
    }
  });

  // The class's subject classification determines which subjects get student checkboxes.
  app.patch("/api/admin/report-subjects/:classId/:session/optional/:subjectId", authenticate, requirePermission("tab_reports"), async (req: Request, res: Response) => {
    try {
      const actor = (req as any).user;
      const { classId, subjectId, session } = req.params;
      if (!session || !/^20\d\d\/20\d\d$/.test(session)) {
        return res.status(400).json({ error: "A valid academic session is required" });
      }
      const parsed = z.object({ isOptional: z.boolean() }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "isOptional must be true or false" });
      const cls = await storage.getClassById(classId);
      if (!cls || (actor.role !== "admin" && actor.role !== "sub-admin") ||
          (actor.role === "sub-admin" && cls.schoolId !== actor.schoolId)) {
        return res.status(403).json({ error: "Class is outside your school" });
      }
      if (!isSeniorElectiveClass(cls)) return res.status(400).json({ error: "Only SS2 and SS3 support optional subjects" });
      const assigned = await storage.getClassSubjects(classId, session);
      const old = assigned.find(s => s.id === subjectId);
      if (!old) return res.status(404).json({ error: "Subject is not assigned to this class" });

      // The classification belongs only to this academic session.
      const [previous] = await db.select().from(classSubjectSessionSettings).where(and(
        eq(classSubjectSessionSettings.classId, classId),
        eq(classSubjectSessionSettings.subjectId, subjectId),
        eq(classSubjectSessionSettings.session, session),
      )).limit(1);
      await db.transaction(async tx => {
        await assertRegistrationWrite(tx, actor, classId, session);
        if (previous) {
          await tx.update(classSubjectSessionSettings)
            .set({ isOptional: parsed.data.isOptional, updatedAt: new Date() })
            .where(eq(classSubjectSessionSettings.id, previous.id));
        } else {
          await tx.insert(classSubjectSessionSettings).values({
            classId, subjectId, session, isOptional: parsed.data.isOptional,
          });
        }
      });
      await logActivity(req, {
        action: "classify_senior_subject",
        entityType: "subject",
        entityId: subjectId,
        schoolId: cls.schoolId ?? undefined,
        previousData: { session, isOptional: old.isOptional },
        newData: { classId, subjectId, session, isOptional: parsed.data.isOptional },
      });
      res.json({ success: true, classId, subjectId, session, isOptional: parsed.data.isOptional });
    } catch (error) {
      if (error instanceof AcademicPeriodLocked) return res.status(403).json({ code: "ACADEMIC_PERIOD_LOCKED", error: error.message });
      console.error("Failed to classify optional subject:", error);
      res.status(500).json({ error: "Could not update subject category" });
    }
  });

  // One optional subject -> check all students who take it. The save is atomic,
  // updates only this optional ID, and preserves choices for other electives.
  app.put("/api/admin/report-subjects/:classId/:session/optional/:subjectId", authenticate, requirePermission("tab_reports"), async (req: Request, res: Response) => {
    try {
      const actor = (req as any).user;
      const { classId, session, subjectId } = req.params;
      const parsed = z.object({ studentIds: z.array(z.string().uuid()) }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "studentIds must be an array of student IDs" });
      const cls = await storage.getClassById(classId);
      if (!cls || (actor.role !== "admin" && actor.role !== "sub-admin") ||
          (actor.role === "sub-admin" && cls.schoolId !== actor.schoolId)) {
        return res.status(403).json({ error: "Class is outside your school" });
      }
      if (!isSeniorElectiveClass(cls)) return res.status(400).json({ error: "Only SS2 and SS3 support elective registration" });
      const assigned = await storage.getClassSubjects(classId, session);
      const subject = assigned.find(s => s.id === subjectId);
      if (!subject || !subject.isOptional) {
        return res.status(400).json({ error: "Student registration is allowed only for an optional class subject" });
      }
      const classStudents = await storage.getStudentsByClass(classId);
      const allIds = new Set(classStudents.map(s => s.id));
      const chosen = new Set(parsed.data.studentIds);
      if (chosen.size !== parsed.data.studentIds.length || [...chosen].some(id => !allIds.has(id))) {
        return res.status(400).json({ error: "Selected students must belong to this class and cannot be repeated" });
      }

      const before = await db.select().from(studentSubjectRegistrations).where(and(
        eq(studentSubjectRegistrations.classId, classId),
        eq(studentSubjectRegistrations.session, session),
      ));
      const byId = new Map(before.map(r => [r.studentId, r]));
      const uncheckedIds = classStudents.filter(st => !chosen.has(st.id)).map(st => st.id);
      if (uncheckedIds.length > 0) {
        // Do not silently exclude an optional subject that has earned marks
        // even when no registration existed before. Zero-only legacy records
        // require human review but do not prove the subject was taken.
        const rows = await db.select({
          studentId: assessments.studentId,
          firstCA: assessments.firstCA,
          secondCA: assessments.secondCA,
          exam: assessments.exam,
        }).from(assessments).where(and(
          eq(assessments.classId, classId),
          eq(assessments.session, session),
          eq(assessments.subjectId, subjectId),
          inArray(assessments.studentId, uncheckedIds),
        ));
        const withMarks = [...new Set(rows.filter(row =>
          [row.firstCA, row.secondCA, row.exam].some(v => Number(v ?? 0) > 0)
        ).map(row => row.studentId))];
        if (withMarks.length > 0) {
          return res.status(409).json({
            error: "Some unchecked students already have marks in this optional subject. Add them to the register or review/correct the existing scores first.",
            studentIdsWithMarks: withMarks,
          });
        }
      }
      await db.transaction(async tx => {
        await assertRegistrationWrite(tx, actor, classId, session);
        for (const st of classStudents) {
          const old = byId.get(st.id);
          const subjectIds = new Set(old?.subjectIds || []);
          if (chosen.has(st.id)) subjectIds.add(subjectId);
          else subjectIds.delete(subjectId);
          if (old) {
            await tx.update(studentSubjectRegistrations).set({
              subjectIds: [...subjectIds], updatedBy: actor.id, updatedAt: new Date(),
            }).where(eq(studentSubjectRegistrations.id, old.id));
          } else if (subjectIds.size > 0) {
            await tx.insert(studentSubjectRegistrations).values({
              studentId: st.id, classId, session, subjectIds: [...subjectIds], updatedBy: actor.id,
            });
          }
        }
      });
      await logActivity(req, {
        action: "register_optional_subject",
        entityType: "subject",
        entityId: subjectId,
        schoolId: cls.schoolId ?? undefined,
        previousData: { selectedStudentIds: before.filter(r => r.subjectIds.includes(subjectId)).map(r => r.studentId) },
        newData: { classId, session, subjectId, selectedStudentIds: [...chosen] },
      });
      res.json({ success: true, classId, session, subjectId, selectedCount: chosen.size });
    } catch (error) {
      if (error instanceof AcademicPeriodLocked) return res.status(403).json({ code: "ACADEMIC_PERIOD_LOCKED", error: error.message });
      console.error("Failed to save elective student selections:", error);
      res.status(500).json({ error: "Could not save elective subject selections" });
    }
  });

  app.post("/api/admin/validate-report-data", authenticate, requirePermission('tab_reports'), async (req: Request, res: Response) => {
    const user = (req as any).user;
    
    try {
      if (user.role !== "admin" && user.role !== "sub-admin") {
        return res.status(403).json({ error: "Only admins and sub-admins can validate report data" });
      }

      const { studentId, classId, term, session } = req.body;
      
      if (!studentId || !classId || !term || !session) {
        return res.status(400).json({ error: "Missing required fields: studentId, classId, term, session" });
      }

      if (!(await mayAccessReportClass(user, classId))) return res.status(403).json({ error: 'Class is outside your school' });
      const validation = await storage.validateReportCardData(studentId, classId, term, session);
      
      // Map validation result to frontend format — attendance is optional, only scores are required
      const status = validation.hasAllScores ? "complete" : 
                    validation.missingSubjects.length > 0 ? "partial" : "incomplete";
      
      let message = "";
      if (!validation.hasAllScores) {
        message = validation.missingSubjects.length > 0 ? 
          `Missing subjects: ${validation.missingSubjects.join(", ")}` :
          "Missing some scores";
      } else {
        message = "All scores complete";
      }

      console.log(`[VALIDATION] Student ${studentId}: ${status} - ${message}`);

      res.json({
        studentId,
        status,
        message,
        missingSubjects: validation.missingSubjects,
        hasAttendance: validation.hasAttendance
      });
    } catch (error) {
      console.error("Error validating report card data:", error);
      res.status(500).json({ error: "Failed to validate report card data" });
    }
  });

  app.post("/api/admin/validate-report-data-bulk", authenticate, requirePermission('tab_reports'), async (req: Request, res: Response) => {
    const user = (req as any).user;
    try {
      if (user.role !== "admin" && user.role !== "sub-admin") {
        return res.status(403).json({ error: "Only admins and sub-admins can validate report data" });
      }
      const { classId, term, session } = req.body;
      if (!classId || !term || !session) {
        return res.status(400).json({ error: "Missing required fields: classId, term, session" });
      }
      if (!(await mayAccessReportClass(user, classId))) return res.status(403).json({ error: 'Class is outside your school' });
      const result = await storage.validateReportCardDataBulk(classId, term, session);
      res.json(result);
    } catch (error) {
      console.error("Error in bulk validation:", error);
      res.status(500).json({ error: "Failed to validate report data in bulk" });
    }
  });

  app.post("/api/admin/validate-report-data-school", authenticate, requirePermission('tab_reports'), async (req: Request, res: Response) => {
    const user = (req as any).user;
    try {
      if (user.role !== "admin" && user.role !== "sub-admin") {
        return res.status(403).json({ error: "Only admins and sub-admins can validate report data" });
      }
      const { term, session, schoolId } = req.body;
      if (!term || !session) {
        return res.status(400).json({ error: "Missing required fields: term, session" });
      }
      if (typeof term !== "string" || typeof session !== "string" || !validAttendancePeriod(term,session)) return res.status(400).json({error:"Invalid reporting period"});
      const effectiveSchoolId = user.role === "sub-admin" ? user.schoolId : schoolId;
      if (user.role === "sub-admin" && !effectiveSchoolId) return res.status(403).json({error:"School access required"});
      const result = await storage.validateReportCardDataSchool(term, session, effectiveSchoolId || undefined);
      res.json(result);
    } catch (error) {
      console.error("Error in school-wide validation:", error);
      res.status(500).json({ error: "Failed to validate school report data" });
    }
  });

  app.post("/api/admin/generated-reports", authenticate, requirePermission('tab_reports'), async (req: Request, res: Response) => {
    const user = (req as any).user;
    
    try {
      if (user.role !== "admin" && user.role !== "sub-admin") {
        return res.status(403).json({ error: "Only admins and sub-admins can create report records" });
      }

      const { studentId, classId, term, session } = req.body;
      if (!studentId || !classId || !term || !session) {
        return res.status(400).json({ error: "Missing required report identifiers" });
      }
      if (!(await mayAccessReportClass(user, classId))) return res.status(403).json({ error: "Class is outside your school" });

      await assertAcademicWrite(db, user, {term, session});
      const alreadyGenerated = await storage.hasGeneratedReportCard(studentId, classId, term, session);
      // Template is chosen by the server from the actual class, never by the request.
      // Repeating Generate MUST NOT resnapshot scores or change an issued report's template.
      const payload = !alreadyGenerated
        ? await buildIssuedReport({ studentId, classId, term, session }) : null;
      const [studentRecord, cls] = await Promise.all([
        db.select({ student: students, user: users }).from(students)
          .innerJoin(users, eq(students.userId, users.id)).where(eq(students.id, studentId)).limit(1),
        storage.getClassById(classId),
      ]);
      if (!studentRecord[0] || !cls) return res.status(404).json({ error: "Student or class not found" });
      const reportCard = alreadyGenerated
        ? await storage.createGeneratedReportCard({
            studentId, classId, term, session,
            studentName: [studentRecord[0].user.firstName, studentRecord[0].user.middleName, studentRecord[0].user.lastName].filter(Boolean).join(" "),
            className: cls.name, generatedBy: user.id,
          }, user)
        : await createInitialIssuedReport({
            studentId, classId, term, session, actorId: user.id, actor: user,
            payload: payload!,
          });
      const reportClass = await storage.getClassById(classId);
      await logActivity(req, {
        action: alreadyGenerated ? 'regenerate_report_card' : 'generate_report_card',
        entityType: 'report_card',
        entityId: (reportCard as any)?.id,
        schoolId: reportClass?.schoolId ?? undefined,
        newData: { studentId, classId, term, session, versioned: !alreadyGenerated, ...(payload ? { templateId: payload.params.templateId } : {}) },
      });

      // Notify the student their report card is ready (only on first generation
      // for this class/term/session). Notification failure must not fail generation.
      if (!alreadyGenerated) {
        try {
          const student = await storage.getStudent(studentId);
          if (student?.userId) {
            await storage.createNotification(
              student.userId,
              `Your report card for ${term}, ${session} is now ready. Open the Results tab to view it.`
            );
          }
        } catch (notifyError) {
          console.error("Failed to create report-ready notification:", notifyError);
        }
      }

      res.json(reportCard);
    } catch (error) {
      if (error instanceof AcademicPeriodLocked) return res.status(403).json({ code: "ACADEMIC_PERIOD_LOCKED", error: error.message });
      console.error("Error creating report card record:", error);
      const known = error instanceof ReportIssueError;
      res.status(known ? error.status : 500).json({
        error: known ? error.message : "Failed to issue report",
      });
    }
  });

  // Issued report read/approval API. Every version has a preserved payload.
  app.get("/api/admin/report-versions/:reportId", authenticate, requirePermission("tab_reports"), async (req: Request, res: Response) => {
    const actor = (req as any).user;
    try {
      const [report] = await db.select().from(generatedReportCards)
        .where(eq(generatedReportCards.id, req.params.reportId)).limit(1);
      if (!report) return res.status(404).json({ error: "Report not found" });
      if (!(await mayAccessReportClass(actor, report.classId))) return res.status(403).json({ error: "Not your school" });
      const [current, history] = await Promise.all([
        findCurrentIssuedVersion(report.id),
        getIssuedVersionHistory(report.id),
      ]);
      const legacyPayload = !current ? await buildIssuedReport({ studentId: report.studentId, classId: report.classId, term: report.term, session: report.session }, { preview: true, legacy: true }) : null;
      res.setHeader("Cache-Control", "no-store");
      res.json({ current, history, legacy: !current, legacyPayload });
    } catch (error) {
      res.status(500).json({ error: "Could not retrieve report versions" });
    }
  });

  // Legacy reports were previously generated without an immutable snapshot.
  // Archiving one now is an explicit main-admin action, never an automatic
  // backfill pretending today's scores were the original historical scores.
  app.post("/api/admin/report-versions/:reportId/archive-legacy", authenticate, requireMainAdmin, async (req: Request, res: Response) => {
    const actor = (req as any).user;
    try {
      const parsed = z.object({ reason: z.string().trim().min(15).max(1000) }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Explain why you are archiving this legacy report (15+ characters)" });
      const [report] = await db.select().from(generatedReportCards)
        .where(eq(generatedReportCards.id, req.params.reportId)).limit(1);
      if (!report || !report.isCurrent) return res.status(404).json({ error: "Active legacy report not found" });
      if (await findCurrentIssuedVersion(report.id)) return res.status(409).json({ error: "This report already has an issued version" });
      const payload = await buildIssuedReport({
        studentId: report.studentId, classId: report.classId, term: report.term, session: report.session,
      }, { templateId: "blaq" });
      const issued = await issueReportVersion({
        reportCardId: report.id, payload, actorId: actor.id,
        revision: false,
        reason: "Legacy baseline archived from current data (not original issue): " + parsed.data.reason,
      });
      const cls = await storage.getClassById(report.classId);
      await logActivity(req, {
        action: "archive_legacy_report", entityType: "report_card",
        entityId: report.id, schoolId: cls?.schoolId ?? undefined,
        newData: { version: issued.version, reason: parsed.data.reason },
      });
      res.json({ success: true, version: issued.version });
    } catch (error) {
      const known = error instanceof ReportIssueError;
      res.status(known ? error.status : 500).json({ error: known ? error.message : "Could not archive legacy report" });
    }
  });

  // Historical immutable versions can be viewed by authorized admins for audit.
  app.get("/api/admin/report-versions/:reportId/history/:versionId", authenticate, requirePermission("tab_reports"), async (req: Request, res: Response) => {
    const actor = (req as any).user;
    try {
      const [report] = await db.select().from(generatedReportCards)
        .where(eq(generatedReportCards.id, req.params.reportId)).limit(1);
      if (!report) return res.status(404).json({ error: "Report not found" });
      if (!(await mayAccessReportClass(actor, report.classId))) return res.status(403).json({ error: "Not your school" });
      const [version] = await db.select().from(reportCardVersions).where(and(
        eq(reportCardVersions.id, req.params.versionId),
        eq(reportCardVersions.reportCardId, report.id),
      )).limit(1);
      if (!version) return res.status(404).json({ error: "Version not found" });
      res.json({ version });
    } catch (error) {
      res.status(500).json({ error: "Could not load archived version" });
    }
  });

  // A correction never changes an issued snapshot. Main admin must approve a new one.
  app.post("/api/admin/report-versions/:reportId/revise", authenticate, requireMainAdmin, async (req: Request, res: Response) => {
    const actor = (req as any).user;
    try {
      const parsed = z.object({ reason: z.string().trim().min(10).max(1000) }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "A correction reason of at least 10 characters is required" });
      const [report] = await db.select().from(generatedReportCards)
        .where(eq(generatedReportCards.id, req.params.reportId)).limit(1);
      if (!report || !report.isCurrent) return res.status(404).json({ error: "Active report not found" });
      const prior = await findCurrentIssuedVersion(report.id);
      if (!prior) return res.status(409).json({
        error: "This is a legacy report without an official original snapshot; it cannot be revised until manually reconciled.",
      });
      const priorParams = (prior.snapshot as { params?: { templateId?: unknown } })?.params;
      const payload = await buildIssuedReport({
        studentId: report.studentId, classId: report.classId, term: report.term, session: report.session,
      }, { templateId: reportTemplateId(priorParams?.templateId) });
      const version = await issueReportVersion({
        reportCardId: report.id, payload, actorId: actor.id,
        reason: parsed.data.reason, revision: true,
      });
      const cls = await storage.getClassById(report.classId);
      await logActivity(req, {
        action: "revise_issued_report", entityType: "report_card",
        entityId: report.id, schoolId: cls?.schoolId ?? undefined,
        previousData: { version: prior.version },
        newData: { version: version.version, reason: parsed.data.reason, studentId: report.studentId },
      });
      res.json({ success: true, version: version.version, issuedAt: version.issuedAt });
    } catch (error) {
      const known = error instanceof ReportIssueError;
      console.error("Report revision error:", error);
      res.status(known ? error.status : 500).json({ error: known ? error.message : "Could not approve revised report" });
    }
  });

  app.post("/api/admin/generated-reports/clear", authenticate, requirePermission('tab_reports'), async (req: Request, res: Response) => {
    const user = (req as any).user;
    try {
      if (user.role !== "admin" && user.role !== "sub-admin") {
        return res.status(403).json({ error: "Only admins and sub-admins can clear report cards" });
      }
      const { schoolId, classId, term, session } = req.body;
      if (!schoolId) return res.status(400).json({ error: "schoolId is required" });
      if (user.role === 'sub-admin' && schoolId !== user.schoolId) return res.status(403).json({ error: 'School is outside your scope' });
      if (classId && !(await mayAccessReportClass(user, classId))) return res.status(403).json({ error: 'Class is outside your school' });
      // A missing filter would otherwise clear every session or every term.
      await assertAcademicWrite(db, user, {term, session});
      const count = await storage.clearGeneratedReportCards({ schoolId, classId, term, session }, user);
      await logActivity(req, {
        action: 'clear_report_cards',
        entityType: 'report_card',
        schoolId,
        newData: { classId, term, session, count },
      });
      res.json({ success: true, count, message: `${count} report card(s) deleted` });
    } catch (error) {
      if (error instanceof AcademicPeriodLocked) return res.status(403).json({ code: "ACADEMIC_PERIOD_LOCKED", error: error.message });
      console.error("Error clearing report cards:", error);
      res.status(500).json({ error: "Failed to clear report cards" });
    }
  });

  app.delete("/api/admin/generated-reports/:reportId", authenticate, requirePermission('tab_reports'), async (req: Request, res: Response) => {
    const { reportId } = req.params;
    const user = (req as any).user;
    
    try {
      if (user.role !== "admin" && user.role !== "sub-admin") {
        return res.status(403).json({ error: "Only admins and sub-admins can delete report cards" });
      }

      const [reportBefore] = await db
        .select()
        .from(generatedReportCards)
        .where(eq(generatedReportCards.id, reportId))
        .limit(1);
      if (!reportBefore) return res.status(404).json({ error: 'Report not found' });
      if (!(await mayAccessReportClass(user, reportBefore.classId))) return res.status(403).json({ error: 'Report is outside your school' });
      await assertAcademicWrite(db, user, reportBefore);
      await storage.deleteGeneratedReportCard(reportId, user);
      const reportCls = reportBefore?.classId ? await storage.getClassById(reportBefore.classId) : undefined;
      await logActivity(req, {
        action: 'delete_report_card',
        entityType: 'report_card',
        entityId: reportId,
        schoolId: reportCls?.schoolId ?? undefined,
        previousData: reportBefore ?? null,
      });
      res.json({ success: true, message: "Report card deleted successfully" });
    } catch (error) {
      if (error instanceof AcademicPeriodLocked) return res.status(403).json({ code: "ACADEMIC_PERIOD_LOCKED", error: error.message });
      console.error("Error deleting report card:", error);
      res.status(500).json({ error: "Failed to delete report card" });
    }
  });

  // Get students by class for report validation
  app.get("/api/admin/students/class/:classId", authenticate, requirePermission('tab_reports'), async (req: Request, res: Response) => {
    const { classId } = req.params;
    const user = (req as any).user;
    
    try {
      if (user.role !== "admin" && user.role !== "sub-admin") {
        return res.status(403).json({ error: "Only admins and sub-admins can view students" });
      }

      if (!(await mayAccessReportClass(user, classId))) return res.status(403).json({ error: 'Class is outside your school' });
      const students = await storage.getStudentsByClass(classId);
      res.json(students);
    } catch (error) {
      console.error("Error fetching students by class:", error);
      res.status(500).json({ error: "Failed to fetch students" });
    }
  });

  // ==================== NEWS ROUTES ====================
  
  // Upload news image (main admin only)
  app.post("/api/upload/news-image", authenticate, async (req: Request, res: Response) => {
    const user = (req as any).user;
    const objectStorageService = new ObjectStorageService();
    
    try {
      if (user.role !== "admin") {
        return res.status(403).json({ error: "Only main admins can upload news images" });
      }

      const uploadURL = await objectStorageService.getObjectEntityUploadURL();
      res.json({ uploadURL });
    } catch (error) {
      console.error("Error getting upload URL for news image:", error);
      res.status(500).json({ error: "Failed to get upload URL" });
    }
  });
  
  // Create news (main admin only)
  app.post("/api/news", authenticate, async (req: Request, res: Response) => {
    const user = (req as any).user;
    const objectStorageService = new ObjectStorageService();
    
    try {
      if (!hasPermission(user.role, user.permissions, "tab_news")) {
        return res.status(403).json({ error: "You do not have permission to create news" });
      }

      // Validate request body using Zod schema
      const validatedData = insertNewsSchema.parse({
        ...req.body,
        authorId: user.id
      });

      // If there's an image URL, make it public
      if (validatedData.imageUrl) {
        try {
          const normalizedPath = await objectStorageService.trySetObjectEntityAclPolicy(
            validatedData.imageUrl,
            {
              owner: user.id,
              visibility: "public"
            }
          );
          validatedData.imageUrl = normalizedPath;
        } catch (error) {
          console.error("Error setting image ACL policy:", error);
          // Continue even if ACL setting fails - the image might still be accessible
        }
      }

      const newsItem = await storage.createNews(validatedData);
      res.json(newsItem);
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Invalid news data", details: error.errors });
      }
      console.error("Error creating news:", error);
      res.status(500).json({ error: "Failed to create news" });
    }
  });

  // Get all news (public route - no authentication required)
  app.get("/api/news", async (req: Request, res: Response) => {
    const objectStorageService = new ObjectStorageService();
    
    try {
      // The homepage requests only six entries. Apply the bound in PostgreSQL
      // before generating any image URLs, not after downloading all articles.
      const rawLimit = req.query.limit;
      const limit = rawLimit === undefined ? undefined : Number(rawLimit);
      if (rawLimit !== undefined && (typeof rawLimit !== "string" || !/^\d+$/.test(rawLimit) ||
          !Number.isInteger(limit) || limit! < 1 || limit! > 50)) {
        return res.status(400).json({ error: "limit must be an integer between 1 and 50" });
      }
      const newsItems = await storage.getAllNews(limit);
      
      // Generate signed URLs for images
      const newsWithSignedUrls = await Promise.all(
        newsItems.map(async (item) => {
          if (item.imageUrl) {
            try {
              // Normalize the URL first (converts GCS URLs to /objects/... format)
              const normalizedPath = objectStorageService.normalizeObjectEntityPath(item.imageUrl);
              
              // If it's an object entity path, generate a signed URL
              if (normalizedPath.startsWith("/objects/")) {
                const signedUrl = await objectStorageService.getSignedUrlForObjectEntity(normalizedPath, 3600);
                return { ...item, imageUrl: signedUrl };
              }
            } catch (error) {
              console.error(`Error generating signed URL for ${item.imageUrl}:`, error);
            }
          }
          return item;
        })
      );
      
      res.json(newsWithSignedUrls);
    } catch (error) {
      console.error("Error fetching news:", error);
      res.status(500).json({ error: "Failed to fetch news" });
    }
  });

  // Delete news (main admin only)
  app.delete("/api/news/:id", authenticate, async (req: Request, res: Response) => {
    const user = (req as any).user;
    const { id } = req.params;
    
    try {
      if (!hasPermission(user.role, user.permissions, "tab_news")) {
        return res.status(403).json({ error: "You do not have permission to delete news" });
      }

      await storage.deleteNews(id);
      res.json({ success: true, message: "News deleted successfully" });
    } catch (error) {
      console.error("Error deleting news:", error);
      res.status(500).json({ error: "Failed to delete news" });
    }
  });

  // ==================== NOTIFICATION ROUTES ====================
  
  // Create notification for all students (main admin only)
  app.post("/api/notifications", authenticate, async (req: Request, res: Response) => {
    const user = (req as any).user;
    
    try {
      if (user.role !== "admin") {
        return res.status(403).json({ error: "Only main admins can send notifications" });
      }

      const { message } = req.body;
      
      if (!message) {
        return res.status(400).json({ error: "Message is required" });
      }

      // Send to all students across all schools (main admin privilege)
      const notifications = await storage.createNotificationForAllStudents(message, undefined);
      res.json({ 
        success: true, 
        message: `Notification sent to ${notifications.length} students`,
        count: notifications.length 
      });
    } catch (error) {
      console.error("Error creating notification:", error);
      res.status(500).json({ error: "Failed to send notification" });
    }
  });

  // Get user's notifications (student only)
  app.get("/api/notifications", authenticate, async (req: Request, res: Response) => {
    const user = (req as any).user;
    
    try {
      const notifications = await storage.getNotificationsByUser(user.id);
      res.json(notifications);
    } catch (error) {
      console.error("Error fetching notifications:", error);
      res.status(500).json({ error: "Failed to fetch notifications" });
    }
  });

  // Get unread notification count
  app.get("/api/notifications/unread-count", authenticate, async (req: Request, res: Response) => {
    const user = (req as any).user;
    
    try {
      const count = await storage.getUnreadNotificationCount(user.id);
      res.json({ count });
    } catch (error) {
      console.error("Error fetching unread count:", error);
      res.status(500).json({ error: "Failed to fetch unread count" });
    }
  });

  // Mark notification as read
  app.patch("/api/notifications/:id/read", authenticate, async (req: Request, res: Response) => {
    const user = (req as any).user;
    const { id } = req.params;
    
    try {
      const notification = await storage.markNotificationAsRead(id);
      res.json(notification);
    } catch (error) {
      console.error("Error marking notification as read:", error);
      res.status(500).json({ error: "Failed to mark notification as read" });
    }
  });

  app.post("/api/admin/student-report-access", authenticate, requireMainAdmin, requirePermission("tab_reports"), async (req, res) => {
    const parsed = reportAccessRequest.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({error:"Select a school, reporting period and access scope."});
    const input = parsed.data;
    try {
      const actor = (req as any).user;
      const result = await changeReportAccess(db, storage, actor.id, input, await storage.getAllClasses(input.schoolId));
      if (!result) return res.status(404).json({ error: "Class or student not found in the selected school and period." });
      await logActivity(req, {
        action: input.enabled ? "grant_report_access" : "hide_report_access",
        entityType: "report_card", schoolId: input.schoolId,
        newData: { ...input, outcomes: result.outcomes.map(({className,count,skipped,error}) =>
          ({className,count,skipped:skipped.length,failed:!!error})) },
      });
      res.json(result);
    } catch (error) {
      console.error("Student report access error:", error);
      res.status(500).json({error:"Could not update report access."});
    }
  });

  // Publish scores for a class/term/session (admin only)
  app.post("/api/admin/publish-scores", authenticate, async (req: Request, res: Response) => {
    const user = (req as any).user;
    
    // Only main admins can publish scores
    if (user.role !== "admin") {
      return res.status(403).json({ error: "Only administrators can publish scores" });
    }

    const { classId, term, session, nextTermResumes } = req.body;

    if (!classId || !term || !session || !nextTermResumes) {
      return res.status(400).json({ error: "Missing required fields: classId, term, session, nextTermResumes" });
    }

    try {
      const setting = await storage.getSetting(nextTermDateKey(term, session));
      const effectiveDate = readNextTermDate(setting?.value) ?? nextTermResumes;
      if (!validNextTermDate(effectiveDate)) return res.status(400).json({error:"Invalid next term resumption date"});
      const nextTermDate = new Date(effectiveDate + "T00:00:00Z");
      await storage.publishScores(classId, term, session, user.id, nextTermDate);
      const cls = await storage.getClassById(classId);
      await logActivity(req, { action: 'publish_scores', entityType: 'assessment', schoolId: cls?.schoolId ?? null, newData: { classId, term, session, nextTermResumes: effectiveDate } });
      res.json({ success: true, message: "Scores published successfully" });
    } catch (error) {
      console.error("Error publishing scores:", error);
      res.status(500).json({ error: "Failed to publish scores" });
    }
  });

  // Unpublish scores for a class/term/session (admin only)
  app.post("/api/admin/unpublish-scores", authenticate, async (req: Request, res: Response) => {
    const user = (req as any).user;
    
    // Only main admins can unpublish scores
    if (user.role !== "admin") {
      return res.status(403).json({ error: "Only administrators can unpublish scores" });
    }

    const { classId, term, session } = req.body;

    if (!classId || !term || !session) {
      return res.status(400).json({ error: "Missing required fields: classId, term, session" });
    }

    try {
      await storage.unpublishScores(classId, term, session);
      const cls = await storage.getClassById(classId);
      await logActivity(req, { action: 'unpublish_scores', entityType: 'assessment', schoolId: cls?.schoolId ?? null, newData: { classId, term, session } });
      res.json({ success: true, message: "Scores unpublished successfully" });
    } catch (error) {
      console.error("Error unpublishing scores:", error);
      res.status(500).json({ error: "Failed to unpublish scores" });
    }
  });

  // Check if scores are published for a class/term/session
  app.get("/api/scores/published-status", authenticate, async (req: Request, res: Response) => {
    const { classId, term, session } = req.query;

    if (!classId || !term || !session) {
      return res.status(400).json({ error: "Missing required query parameters: classId, term, session" });
    }

    try {
      const isPublished = await storage.checkIfScoresPublished(
        classId as string, 
        term as string, 
        session as string
      );
      res.json({ published: isPublished });
    } catch (error) {
      console.error("Error checking publication status:", error);
      res.status(500).json({ error: "Failed to check publication status" });
    }
  });

  // Get full published score info including next term resume date
  app.get("/api/scores/published-info", authenticate, async (req: Request, res: Response) => {
    const { classId, term, session } = req.query;

    if (!classId || !term || !session) {
      return res.status(400).json({ error: "Missing required query parameters: classId, term, session" });
    }

    try {
      const publishedInfo = await storage.getPublishedScoreInfo(
        classId as string, 
        term as string, 
        session as string
      );
      res.json(publishedInfo || null);
    } catch (error) {
      console.error("Error fetching published score info:", error);
      res.status(500).json({ error: "Failed to fetch published score info" });
    }
  });

  // ==================== PAYMENT TRACKING & RECONCILIATION ====================

  // Finance needs a minimal school-scoped roster even when student-management
  // access is disabled. Never return credentials or parent/private profile data.
  app.get("/api/payments/student-roster", authenticate, requireBursarOrAdmin, async (req, res) => {
    try {
      const actor = (req as any).user;
      if (actor.role === "sub-admin" && !hasPermission(actor.role, actor.permissions, "tab_finance")) {
        return res.status(403).json({ error: "Finance access required" });
      }
      const requested = typeof req.query.schoolId === "string" ? req.query.schoolId : "";
      if (actor.role !== "admin" && requested && requested !== actor.schoolId) {
        return res.status(403).json({ error: "School is outside your access" });
      }
      const schoolId = actor.role === "admin" ? requested : actor.schoolId;
      if (!schoolId) return res.status(400).json({ error: "Select a school first" });
      const [roster, classList] = await Promise.all([
        db.select({
          id: students.id, studentId: students.studentId, classId: students.classId,
          className: classes.name, firstName: users.firstName, middleName: users.middleName, lastName: users.lastName,
        }).from(students).innerJoin(users, eq(students.userId, users.id))
          .innerJoin(classes, eq(students.classId, classes.id))
          .where(and(eq(classes.schoolId, schoolId), eq(users.isActive, true), eq(students.status, "active"))),
        db.select({ id: classes.id, name: classes.name, sortOrder: classes.sortOrder })
          .from(classes).where(eq(classes.schoolId, schoolId)),
      ]);
      res.setHeader("Cache-Control", "no-store");
      res.json({
        students: roster.sort((a,b) => formatStudentName(a).localeCompare(formatStudentName(b)) || a.studentId.localeCompare(b.studentId)),
        classes: classList.sort((a,b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name)),
      });
    } catch (error) {
      console.error("Finance student roster failed", error);
      res.status(500).json({ error: "Unable to load students for payment recording" });
    }
  });

  app.get("/api/payments/entry-balances", authenticate, requireBursarOrAdmin, async (req, res) => {
    try {
      const user = (req as any).user;
      const schoolId = user.role === 'admin' ? String(req.query.schoolId || '') : user.schoolId;
      const term = String(req.query.term || ''), session = String(req.query.session || '');
      if (!schoolId || !term || !session) return res.status(400).json({error:'Select school, term and session'});
      const ledger = await storage.getStudentPaymentLedger(schoolId, undefined, term, session);
      const pending = await db.execute(sql`
        SELECT student_id, SUM(amount) AS amount FROM (
          SELECT p.student_id,p.amount FROM fee_payment_records p WHERE p.school_id=${schoolId} AND p.term=${term} AND p.session=${session} AND p.status='recorded' AND p.student_id IS NOT NULL
            AND EXISTS (SELECT 1 FROM fee_types ft WHERE ft.school_id=p.school_id AND ft.is_tuition=true AND ft.name=p.purpose)
          UNION ALL SELECT ss.student_id,ss.amount FROM fee_payment_student_splits ss JOIN fee_payment_records p ON p.id=ss.payment_record_id WHERE p.school_id=${schoolId} AND p.term=${term} AND p.session=${session} AND p.status='recorded'
            AND EXISTS (SELECT 1 FROM fee_types ft WHERE ft.school_id=p.school_id AND ft.is_tuition=true AND ft.name=COALESCE(ss.purpose,p.purpose))
        ) payments GROUP BY student_id`);
      const pendingMap = new Map((pending.rows as any[]).map(row=>[row.student_id, Number(row.amount)]));
      return res.json(ledger.entries.map(entry=>({...entry,tuitionPending:pendingMap.get(entry.studentDbId)||0})));
    } catch (error) { console.error('Entry balances failed',error); return res.status(500).json({error:'Could not load tuition balances'}); }
  });

  app.post("/api/payments/records/batch", authenticate, requireBursarOrAdmin, async (req, res) => {
    try {
      const result = await recordPaymentBatch(db, req.body, (req as any).user,
        (schoolId, term, session) => storage.getStudentPaymentLedger(schoolId, undefined, term, session), req.ip);
      return res.status(result.idempotent ? 200 : 201).json(result);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({error:error.issues.map(issue => issue.message).join('; ')});
      if (error instanceof PaymentBatchError) return res.status(error.status).json({error:error.message});
      console.error("Record payment batch failed", error);
      return res.status(500).json({error:"Payment was not saved. Retry the same submission."});
    }
  });

  // Legacy queued single/multi payments still use these routes. Apply the same
  // historical charge and confirmed/pending tuition checks as the grouped form.
  // The new grouped-payment route additionally serializes student writes.
  const assertLegacyTuitionOutstanding = async (schoolId: string, term: string, session: string, purpose: string, entries: {studentId: string; amount: number}[]) => {
    const feeTypes = await storage.getFeeTypes(schoolId);
    if (!feeTypes.some(ft => ft.isTuition && ft.name === purpose)) return;
    const ledger = await storage.getStudentPaymentLedger(schoolId, undefined, term, session);
    const requested = new Map<string, number>();
    for (const entry of entries) requested.set(entry.studentId, (requested.get(entry.studentId) || 0) + toPaymentCents(entry.amount));
    const pending = await db.execute(sql`
      SELECT student_id, COALESCE(SUM(amount),0) AS amount FROM (
        SELECT p.student_id,p.amount FROM fee_payment_records p WHERE p.school_id=${schoolId} AND p.term=${term} AND p.session=${session} AND p.status IN ('recorded','confirmed') AND p.student_id IS NOT NULL
          AND EXISTS (SELECT 1 FROM fee_types ft WHERE ft.school_id=p.school_id AND ft.is_tuition=true AND ft.name=p.purpose)
        UNION ALL SELECT ss.student_id,ss.amount FROM fee_payment_student_splits ss JOIN fee_payment_records p ON p.id=ss.payment_record_id WHERE p.school_id=${schoolId} AND p.term=${term} AND p.session=${session} AND p.status IN ('recorded','confirmed')
          AND EXISTS (SELECT 1 FROM fee_types ft WHERE ft.school_id=p.school_id AND ft.is_tuition=true AND ft.name=COALESCE(ss.purpose,p.purpose))
      ) payments GROUP BY student_id`);
    const paid = new Map((pending.rows as any[]).map(row => [String(row.student_id), toPaymentCents(Number(row.amount))]));
    for (const [studentId, amount] of requested) {
      const charge = ledger.entries.find(entry => entry.studentDbId === studentId);
      if (!charge?.tuitionKnown) throw new PaymentBatchError("Tuition is not verified for this student and period.", 409);
      const due = Math.max(0, toPaymentCents(charge.tuitionAssigned) - (paid.get(studentId) || 0));
      if (amount > due) throw new PaymentBatchError(`Tuition exceeds the remaining balance of ₦${(due / 100).toLocaleString()}. Pending payments are included.`, 409);
    }
  };

  // Record a new fee payment (bursar, sub-admin, or admin)
  app.post("/api/payments/record", authenticate, requireBursarOrAdmin, async (req: Request, res: Response) => {
    const user = (req as any).user;
    
    try {
      console.log('[POST /api/payments/record] User:', user.id, 'Role:', user.role);
      
      const validatedData = recordFeePaymentSchema.parse(req.body);
      console.log('[POST /api/payments/record] Validated data:', validatedData);

      // Get student to determine school (needed for both auth + idempotency)
      const student = await storage.getStudent(validatedData.studentId);
      if (!student) {
        return res.status(404).json({ error: "Student not found" });
      }

      // Idempotency: dedupe replays — but ONLY after re-asserting school
      // ownership on the existing record so we can never leak another school's
      // payment via a guessed/leaked clientRequestId.
      if (validatedData.clientRequestId) {
        const existing = await storage.getFeePaymentByClientRequestId(validatedData.clientRequestId);
        if (existing) {
          if ((user.role === 'sub-admin' || user.role === 'bursar') && user.schoolId && existing.schoolId !== user.schoolId) {
            return res.status(403).json({ error: "Not allowed" });
          }
          console.log('[POST /api/payments/record] Idempotent replay returning existing:', existing.id);
          return res.status(200).json({ ...existing, idempotent: true });
        }
      }

      // Get school ID from student's class
      const studentClass = await storage.getClassById(student.classId);
      const schoolId = studentClass?.schoolId;
      
      // Sub-admins and bursars can only record payments for their school
      if ((user.role === 'sub-admin' || user.role === 'bursar') && user.schoolId && schoolId !== user.schoolId) {
        return res.status(403).json({ error: "You can only record payments for your school's students" });
      }

      if (!schoolId) return res.status(400).json({error:"Student is not assigned to a school"});
      await assertLegacyTuitionOutstanding(schoolId, validatedData.term, validatedData.session, validatedData.purpose, [{studentId:validatedData.studentId, amount:validatedData.amount}]);

      // Create the payment record
      let paymentRecord;
      try {
        paymentRecord = await storage.recordFeePayment({
          studentId: validatedData.studentId,
          schoolId: schoolId || undefined,
          amount: validatedData.amount.toString(),
          paymentMethod: validatedData.paymentMethod,
          paymentDate: new Date(validatedData.paymentDate),
          purpose: validatedData.purpose,
          depositorName: validatedData.depositorName,
          reference: validatedData.reference,
          term: validatedData.term,
          session: validatedData.session,
          notes: validatedData.notes,
          recordedBy: user.id,
          status: 'recorded',
          clientRequestId: validatedData.clientRequestId,
        });
      } catch (err: any) {
        const isUniqueViolation = err?.code === '23505' || /uniq_fee_payment_records_client_request_id/i.test(err?.message || '');
        if (validatedData.clientRequestId && isUniqueViolation) {
          const existing = await storage.getFeePaymentByClientRequestId(validatedData.clientRequestId);
          if (existing) {
            // Mirror pre-check authz: never leak another school's payment
            // through a TOCTOU race on the unique-violation recovery path.
            if ((user.role === 'sub-admin' || user.role === 'bursar') && user.schoolId && existing.schoolId !== user.schoolId) {
              return res.status(403).json({ error: "Not allowed" });
            }
            return res.status(200).json({ ...existing, idempotent: true });
          }
        }
        throw err;
      }

      // Create audit log entry
      await storage.createPaymentAuditLog({
        action: 'record_payment',
        entityType: 'payment_record',
        entityId: paymentRecord.id,
        userId: user.id,
        schoolId: schoolId || undefined,
        newData: paymentRecord,
        ipAddress: req.ip || req.socket.remoteAddress,
      });

      console.log('[POST /api/payments/record] Payment recorded successfully:', paymentRecord.id);
      res.status(201).json(paymentRecord);
    } catch (error: any) {
      console.error("[POST /api/payments/record] Error:", error);
      if (error instanceof PaymentBatchError) return res.status(error.status).json({error:error.message});
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Invalid payment data", details: error.errors });
      }
      res.status(500).json({ error: "Failed to record payment" });
    }
  });

  app.post("/api/payments/records/multi", authenticate, requireBursarOrAdmin, async (req: Request, res: Response) => {
    const user = (req as any).user;
    try {
      console.log('[POST /api/payments/records/multi] User:', user.id, 'Role:', user.role);
      const validatedData = recordMultiStudentPaymentSchema.parse(req.body);
      const { schoolId, entries, amount, paymentMethod, paymentDate, purpose, depositorName, reference, term, session, notes, clientRequestId } = validatedData;

      if ((user.role === 'sub-admin' || user.role === 'bursar') && user.schoolId && schoolId !== user.schoolId) {
        return res.status(403).json({ error: "You can only record payments for your school's students" });
      }

      // Idempotency: dedupe replays — re-assert school ownership on the
      // existing record before returning it.
      if (clientRequestId) {
        const existing = await storage.getFeePaymentByClientRequestId(clientRequestId);
        if (existing) {
          if ((user.role === 'sub-admin' || user.role === 'bursar') && user.schoolId && existing.schoolId !== user.schoolId) {
            return res.status(403).json({ error: "Not allowed" });
          }
          console.log('[POST /api/payments/records/multi] Idempotent replay returning existing:', existing.id);
          return res.status(200).json({ ...existing, idempotent: true });
        }
      }

      // Compare integer cents rather than floating point totals.
      const splitSum = entries.reduce((acc, e) => acc + toPaymentCents(e.amount), 0) / 100;
      if (toPaymentCents(splitSum) !== toPaymentCents(amount)) {
        return res.status(400).json({ error: `Split amounts (₦${splitSum.toLocaleString()}) must equal total amount (₦${amount.toLocaleString()})` });
      }

      if (new Set(entries.map(entry => entry.studentId)).size !== entries.length) return res.status(400).json({error:"A student cannot appear more than once in the same legacy payment"});
      // Validate all student IDs belong to the specified school
      for (const entry of entries) {
        const student = await storage.getStudent(entry.studentId);
        if (!student) {
          return res.status(404).json({ error: `Student not found: ${entry.studentId}` });
        }
        const studentClass = await storage.getClassById(student.classId);
        if (studentClass?.schoolId !== schoolId) {
          return res.status(403).json({ error: `Student ${entry.studentId} does not belong to the specified school` });
        }
      }

      await assertLegacyTuitionOutstanding(schoolId, term, session, purpose, entries);
      let paymentRecord;
      try {
        paymentRecord = await storage.createFeePaymentWithSplits(
          {
            schoolId,
            amount: amount.toString(),
            paymentMethod,
            paymentDate: new Date(paymentDate),
            purpose: purpose || undefined,
            depositorName,
            reference,
            term,
            session,
            notes,
            recordedBy: user.id,
            clientRequestId: clientRequestId || undefined,
          },
          entries.map(e => ({ studentId: e.studentId, amount: e.amount }))
        );
      } catch (err: any) {
        const isUniqueViolation = err?.code === '23505' || /uniq_fee_payment_records_client_request_id/i.test(err?.message || '');
        if (clientRequestId && isUniqueViolation) {
          const existing = await storage.getFeePaymentByClientRequestId(clientRequestId);
          if (existing) {
            // Mirror pre-check authz on race recovery path.
            if ((user.role === 'sub-admin' || user.role === 'bursar') && user.schoolId && existing.schoolId !== user.schoolId) {
              return res.status(403).json({ error: "Not allowed" });
            }
            return res.status(200).json({ ...existing, idempotent: true });
          }
        }
        throw err;
      }

      await storage.createPaymentAuditLog({
        action: 'record_payment',
        entityType: 'payment_record',
        entityId: paymentRecord.id,
        userId: user.id,
        schoolId: schoolId || undefined,
        newData: { ...paymentRecord, splitCount: entries.length, entries },
        ipAddress: req.ip || req.socket.remoteAddress,
      });

      console.log('[POST /api/payments/records/multi] Multi-payment recorded:', paymentRecord.id, 'splits:', entries.length);
      res.status(201).json(paymentRecord);
    } catch (error: any) {
      console.error("[POST /api/payments/records/multi] Error:", error);
      if (error instanceof PaymentBatchError) return res.status(error.status).json({error:error.message});
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Invalid payment data", details: error.errors });
      }
      res.status(500).json({ error: "Failed to record multi-student payment" });
    }
  });

  app.get("/api/payments/records/:id/splits", authenticate, requireBursarOrAdmin, async (req: Request, res: Response) => {
    const user = (req as any).user;
    try {
      const { id } = req.params;
      // Enforce school ownership before returning split data
      const parentRecord = await storage.getFeePaymentRecordById(id);
      if (!parentRecord) {
        return res.status(404).json({ error: "Payment record not found" });
      }
      if ((user.role === 'sub-admin' || user.role === 'bursar') && user.schoolId && parentRecord.schoolId !== user.schoolId) {
        return res.status(403).json({ error: "You do not have access to this payment record" });
      }
      const splits = await storage.getSplitsForPaymentRecord(id);
      res.json(splits);
    } catch (error) {
      console.error("[GET /api/payments/records/:id/splits] Error:", error);
      res.status(500).json({ error: "Failed to fetch payment splits" });
    }
  });

  app.get("/api/admin/payment-broadsheet", authenticate, requireMainAdmin, async (req: Request, res: Response) => {
    try {
      const schoolId = req.query.schoolId as string;
      const term = req.query.term as string;
      const session = req.query.session as string;
      if (!schoolId || !term || !session) {
        return res.status(400).json({ error: "schoolId, term, and session are required" });
      }

      const dates = z.object({
        confirmedFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        confirmedTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }).safeParse(req.query);
      if (!dates.success) return res.status(400).json({ error: "Use YYYY-MM-DD confirmation dates" });
      const { confirmedFrom, confirmedTo } = dates.data;
      const validDay = (day?: string) => !day || (!Number.isNaN(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day);
      if (!validDay(confirmedFrom) || !validDay(confirmedTo) || (confirmedFrom && confirmedTo && confirmedFrom > confirmedTo)) {
        return res.status(400).json({ error: "Invalid confirmation date range" });
      }
      // Nigerian days: inclusive start and exclusive midnight after the end date.
      const from = confirmedFrom ? new Date(confirmedFrom + "T00:00:00+01:00").toISOString() : undefined;
      const to = confirmedTo ? new Date(Date.parse(confirmedTo + "T00:00:00+01:00") + 86400000).toISOString() : undefined;

      if (req.query.firstPaymentOnly !== undefined && !['true', 'false'].includes(String(req.query.firstPaymentOnly))) return res.status(400).json({ error: "Invalid first payment filter" });
      const firstPaymentOnly = req.query.firstPaymentOnly === 'true';
      if (firstPaymentOnly && (!term || !session || (!from && !to))) return res.status(400).json({ error: "Choose a term, session and confirmation dates for first payments" });
      const broadsheet = await storage.getPaymentBroadsheet(schoolId, term, session, from, to);
      if (firstPaymentOnly) {
        const eligible = firstPaymentStudents(await getLedgerPayments(schoolId, term, session), from, to);
        broadsheet.classes = broadsheet.classes.map(group => {
          const students = group.students.filter(student => eligible.has(student.studentId));
          const classTotals = students.reduce((sum, student) => ({totalAssigned: sum.totalAssigned + student.totalAssigned, totalPaid: sum.totalPaid + student.totalPaid, balance: sum.balance + student.balance}), {totalAssigned: 0, totalPaid: 0, balance: 0});
          return {...group, students, classTotals};
        }).filter(group => group.students.length > 0);
        broadsheet.grandTotal = broadsheet.classes.reduce((sum, group) => ({totalAssigned: sum.totalAssigned + group.classTotals.totalAssigned, totalPaid: sum.totalPaid + group.classTotals.totalPaid, balance: sum.balance + group.classTotals.balance}), {totalAssigned: 0, totalPaid: 0, balance: 0});
      }
      res.json(broadsheet);
    } catch (error) {
      console.error("Get payment broadsheet error:", error);
      res.status(500).json({ error: "Failed to fetch payment broadsheet" });
    }
  });

  app.get("/api/payments/student-history/:studentId", authenticate, requireBursarOrAdmin, async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      const { studentId } = req.params;
      const schoolId = (user.role === 'sub-admin' || user.role === 'bursar')
        ? user.schoolId
        : (req.query.schoolId as string | undefined);
      if (!schoolId) return res.status(400).json({ error: "schoolId is required" });
      const status = req.query.status as string | undefined;
      const term = req.query.term as string | undefined;
      const session = req.query.session as string | undefined;
      const history = await storage.getStudentPaymentHistory(studentId, schoolId, status, term, session);
      res.json(history);
    } catch (error) {
      console.error("[GET /api/payments/student-history] Error:", error);
      res.status(500).json({ error: "Failed to fetch student payment history" });
    }
  });

  app.get('/api/payments/finance-periods', authenticate, requireBursarOrAdmin, async (req, res) => {
    const user = (req as any).user;
    const schoolId = user.role === 'admin' ? String(req.query.schoolId || '') : user.schoolId;
    if (!schoolId) return res.status(400).json({error:'schoolId is required'});
    try {
      res.setHeader('Cache-Control','private, no-store');
      res.json(await loadFinancePeriods(db,schoolId));
    } catch (error) { console.error('Finance periods failed',error);res.status(500).json({error:'Could not load saved financial periods'}); }
  });

  app.get("/api/payments/tuition-balances", authenticate, requireBursarOrAdmin, async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      const schoolId = (user.role === 'sub-admin' || user.role === 'bursar') ? user.schoolId : req.query.schoolId as string;
      if (!schoolId) return res.status(400).json({ error: "schoolId is required" });
      const term = req.query.term as string | undefined;
      const session = req.query.session as string | undefined;
      if (!term || !session) return res.status(400).json({ error: "term and session are required" });
      const balances = await storage.getStudentTuitionBalances(schoolId, term, session);
      res.json(balances);
    } catch (error) {
      console.error("Get tuition balances error:", error);
      res.status(500).json({ error: "Failed to fetch tuition balances" });
    }
  });

  app.post("/api/payments/receipts", authenticate, requireBursarOrAdmin, async (req, res) => {
    try {
      const receipts = await issueStudentReceipts(db, req.body, (req as any).user);
      res.setHeader('Cache-Control', 'no-store');
      return res.json({receipts});
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({error:"Select confirmed payments and a school (maximum 2,000 receipts)."});
      if (error instanceof ReceiptError) return res.status(error.status).json({error:error.message});
      console.error('Issue receipts:', error);
      return res.status(500).json({error:"Could not prepare receipts. Please try again."});
    }
  });

  app.get("/api/payments/ledger", authenticate, requireBursarOrAdmin, async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      const schoolId = (user.role === 'sub-admin' || user.role === 'bursar') ? user.schoolId : req.query.schoolId as string;
      if (!schoolId) return res.status(400).json({ error: "schoolId is required" });
      const classId = req.query.classId as string | undefined;
      const term = req.query.term as string | undefined;
      const session = req.query.session as string | undefined;

      const dates = z.object({
        confirmedFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        confirmedTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }).safeParse(req.query);
      if (!dates.success) return res.status(400).json({ error: "Use YYYY-MM-DD confirmation dates" });
      const { confirmedFrom, confirmedTo } = dates.data;
      const validDay = (day?: string) => !day || (!Number.isNaN(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day);
      if (!validDay(confirmedFrom) || !validDay(confirmedTo) || (confirmedFrom && confirmedTo && confirmedFrom > confirmedTo)) {
        return res.status(400).json({ error: "Invalid confirmation date range" });
      }
      // Nigerian days: inclusive start and exclusive midnight after the end date.
      const from = confirmedFrom ? new Date(confirmedFrom + "T00:00:00+01:00").toISOString() : undefined;
      const to = confirmedTo ? new Date(Date.parse(confirmedTo + "T00:00:00+01:00") + 86400000).toISOString() : undefined;

      if (req.query.firstPaymentOnly !== undefined && !['true', 'false'].includes(String(req.query.firstPaymentOnly))) return res.status(400).json({ error: "Invalid first payment filter" });
      const firstPaymentOnly = req.query.firstPaymentOnly === 'true';
      if (firstPaymentOnly && (!term || !session || (!from && !to))) return res.status(400).json({ error: "Choose a term, session and confirmation dates for first payments" });
      const ledger = await storage.getStudentPaymentLedger(schoolId, classId || undefined, term || undefined, session || undefined, from, to);
      // The operational ledger lists active accounts. Keep historical financial
      // records in storage for historical reporting, without displaying inactive
      // students in the ledger or its detailed exports.
      ledger.entries = ledger.entries.filter(entry => entry.accountActive !== false);
      const includeRecords = req.query.includeRecords === 'true';
      if (firstPaymentOnly || includeRecords) {
        const allRecords = await getLedgerPayments(schoolId, term, session);
        if (firstPaymentOnly) {
          const eligible = firstPaymentStudents(allRecords, from, to);
          ledger.entries = ledger.entries.filter(entry => eligible.has(entry.studentDbId));
        }
        if (includeRecords) {
          const ids = new Set(ledger.entries.map(entry => entry.studentDbId));
          const paymentRecords = allRecords.filter(record => ids.has(record.studentDbId) && inConfirmationRange(record.confirmedAt, from, to));
          // Summary totals use the same fetched records as the detail sheet.
          const grouped = new Map<string, typeof paymentRecords>();
          for (const record of paymentRecords) {
            const group = grouped.get(record.studentDbId) || [];
            group.push(record); grouped.set(record.studentDbId, group);
          }
          for (const entry of ledger.entries) {
            const records = grouped.get(entry.studentDbId) || [];
            entry.totalPaid = records.reduce((sum, record) => sum + Math.round(Number(record.amount) * 100), 0) / 100;
            entry.paymentCount = new Set(records.map(record => record.paymentRecordId)).size;
            entry.tuitionPaid = records.filter(record => record.isTuition).reduce((sum, record) => sum + Math.round(Number(record.amount) * 100), 0) / 100;
            entry.nonTuitionPaid = Math.round((entry.totalPaid - entry.tuitionPaid) * 100) / 100;
            entry.balance = entry.tuitionKnown ? Math.max(0, Math.round((entry.tuitionAssigned - entry.tuitionPaid) * 100) / 100) : 0;
            entry.lastConfirmedAt = records.map(record => record.confirmedAt).filter((date): date is string => !!date).sort().pop() || null;
            entry.lastPaymentDate = records.map(record => record.paymentDate).filter((date): date is string => !!date).sort().pop() || null;
          }
          return res.json({ ...ledger, summary: summarizeTuition(ledger.entries), classBreakdown: summarizeTuitionByClass(ledger.entries), paymentRecords });
        }
      }
      res.json({ ...ledger, summary: summarizeTuition(ledger.entries), classBreakdown: summarizeTuitionByClass(ledger.entries) });
    } catch (error) {
      console.error("Get payment ledger error:", error);
      res.status(500).json({ error: "Failed to fetch payment ledger" });
    }
  });

  // Get payment records with filters
  app.get("/api/payments/records", authenticate, requireBursarOrAdmin, async (req: Request, res: Response) => {
    const user = (req as any).user;
    
    try {
      console.log('[GET /api/payments/records] User:', user.id, 'Role:', user.role);
      
      const { schoolId, studentId, status, startDate, endDate, term, session } = req.query;

      const filters: {
        schoolId?: string;
        studentId?: string;
        status?: string;
        startDate?: Date;
        endDate?: Date;
        term?: string;
        session?: string;
      } = {};

      if (user.role === 'sub-admin' || user.role === 'bursar') {
        if (user.schoolId) {
          filters.schoolId = user.schoolId;
        }
        if (schoolId && schoolId !== user.schoolId) {
          return res.status(403).json({ error: "Access denied to this school's data" });
        }
      } else if (schoolId) {
        filters.schoolId = schoolId as string;
      }

      if (studentId) filters.studentId = studentId as string;
      if (status) filters.status = status as string;
      if (startDate) filters.startDate = new Date(startDate as string);
      if (endDate) filters.endDate = new Date(endDate as string);
      if (term) filters.term = term as string;
      if (session) filters.session = session as string;

      console.log('[GET /api/payments/records] Filters:', filters);
      
      const records = await storage.getFeePaymentRecords(filters);
      
      console.log('[GET /api/payments/records] Found', records.length, 'records');
      res.json(records);
    } catch (error) {
      console.error("[GET /api/payments/records] Error:", error);
      res.status(500).json({ error: "Failed to fetch payment records" });
    }
  });

  // Get single payment record
  app.get("/api/payments/records/:id", authenticate, requireBursarOrAdmin, async (req: Request, res: Response) => {
    const user = (req as any).user;
    const { id } = req.params;
    
    try {
      console.log('[GET /api/payments/records/:id] User:', user.id, 'Role:', user.role, 'Record:', id);
      
      const record = await storage.getFeePaymentRecordById(id);
      
      if (!record) {
        return res.status(404).json({ error: "Payment record not found" });
      }

      // Sub-admins and bursars can only view their school's records
      if ((user.role === 'sub-admin' || user.role === 'bursar') && user.schoolId && record.schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Access denied to this payment record" });
      }

      console.log('[GET /api/payments/records/:id] Found record:', id);
      res.json(record);
    } catch (error) {
      console.error("[GET /api/payments/records/:id] Error:", error);
      res.status(500).json({ error: "Failed to fetch payment record" });
    }
  });

  // ==================== SMS BANK-ALERT INGESTION (WEBHOOK) ====================

  // Public webhook that the school phone (Tasker) calls for EVERY bank SMS.
  // Auth is a shared secret in the X-SMS-Token header (SMS_INGEST_TOKEN env var),
  // not a user session — the phone is not logged in. Credit alerts become
  // unmatched bank_transactions rows routed to the correct school by the masked
  // account number. Everything else (debits, OTPs, marketing) is skipped.
  app.post("/api/ingest/sms", async (req: Request, res: Response) => {
    try {
      const expectedToken = process.env.SMS_INGEST_TOKEN;
      if (!expectedToken) {
        console.error("[POST /api/ingest/sms] SMS_INGEST_TOKEN not configured");
        return res.status(503).json({ error: "SMS ingestion not configured" });
      }

      const providedToken =
        (req.headers["x-sms-token"] as string | undefined) ||
        (req.headers["authorization"] as string | undefined)?.replace(/^Bearer\s+/i, "");
      if (!providedToken || providedToken !== expectedToken) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      // Rate limit by source IP to blunt accidental floods / abuse.
      const rlKey = `sms-ingest:${req.ip || req.socket.remoteAddress || "unknown"}`;
      if (!checkRateLimit(rlKey, 120, 60 * 1000)) {
        return res.status(429).json({ error: "Too many requests" });
      }

      const parsedBody = ingestSmsSchema.safeParse(req.body);
      if (!parsedBody.success) {
        return res.status(400).json({ error: "Invalid payload", details: parsedBody.error.errors });
      }
      const { sender, body, receivedAt } = parsedBody.data;

      let smsReceivedAt: Date | undefined;
      if (receivedAt !== undefined) {
        let d: Date;
        if (typeof receivedAt === "number") {
          // Tasker's %TIMES is epoch SECONDS; JS Date expects milliseconds.
          // Values below ~1e12 are seconds (any plausible date before year 33658),
          // so scale them up; larger values are already milliseconds.
          d = new Date(receivedAt < 1e12 ? receivedAt * 1000 : receivedAt);
        } else {
          // Numeric strings get the same seconds-vs-ms treatment; otherwise parse as a date string.
          const asNum = Number(receivedAt);
          d = !isNaN(asNum) && /^\d+$/.test(receivedAt.trim())
            ? new Date(asNum < 1e12 ? asNum * 1000 : asNum)
            : new Date(receivedAt);
        }
        if (!isNaN(d.getTime())) smsReceivedAt = d;
      }

      const result = parseBankAlertSms(body, sender);
      if (!result.ok) {
        // Not a credit alert (debit, OTP, marketing, unparseable). This is the
        // common case for most SMS the phone forwards — acknowledge with 200 so
        // Tasker does not retry, but mark it skipped.
        console.log("[POST /api/ingest/sms] Skipped:", result.reason);
        return res.status(200).json({ status: "skipped", reason: result.reason });
      }

      const sms = result.data;

      // Duplicate check by fingerprint (same logic as the statement uploader).
      const alreadyExists = await storage.checkTransactionFingerprint(sms.fingerprint);
      if (alreadyExists) {
        console.log("[POST /api/ingest/sms] Duplicate fingerprint, skipping:", sms.fingerprint.substring(0, 8));
        return res.status(200).json({ status: "duplicate" });
      }

      // Route to a school by masked account number.
      let schoolId: string | undefined;
      let routed = false;
      if (sms.maskedAccount) {
        const account = await storage.getSchoolBankAccountByMasked(sms.maskedAccount);
        if (account && account.isActive) {
          schoolId = account.schoolId;
          routed = true;
        }
      }

      const transactionDate = new Date(sms.transactionDate.split("/").reverse().join("-"));

      let created;
      try {
        created = await storage.createBankTransaction({
          statementId: null,
          schoolId: schoolId,
          transactionDate,
          amount: sms.amount.toString(),
          transactionType: "credit",
          rawDescription: sms.rawDescription,
          normalizedDescription: sms.rawDescription.toLowerCase().trim(),
          reference: sms.reference,
          fingerprint: sms.fingerprint,
          status: "unmatched",
          classification: sms.rawDescription.length < 20 ? "code_only" : "named",
          source: "sms",
          smsSender: sender,
          smsAccount: sms.maskedAccount,
          smsReceivedAt,
        });
      } catch (insertError: any) {
        // Lost a race on the fingerprint unique index — treat as duplicate.
        if (insertError?.code === "23505" || /unique/i.test(insertError?.message || "")) {
          return res.status(200).json({ status: "duplicate" });
        }
        throw insertError;
      }

      console.log(
        `[POST /api/ingest/sms] Created ${created.id} bank=${sms.bankName} routed=${routed} school=${schoolId || "none"}`
      );
      return res.status(201).json({
        status: routed ? "created" : "unrouted",
        id: created.id,
        bankName: sms.bankName,
        amount: sms.amount,
        routed,
      });
    } catch (error: any) {
      console.error("[POST /api/ingest/sms] Error:", error);
      return res.status(500).json({ error: "Failed to ingest SMS" });
    }
  });

  // ==================== SCHOOL BANK ACCOUNTS (masked-account -> school routing) ====================

  app.get("/api/admin/bank-accounts", authenticate, requireMainAdmin, async (_req: Request, res: Response) => {
    try {
      const accounts = await storage.getSchoolBankAccounts();
      res.json(accounts);
    } catch (error) {
      console.error("[GET /api/admin/bank-accounts] Error:", error);
      res.status(500).json({ error: "Failed to fetch bank accounts" });
    }
  });

  app.post("/api/admin/bank-accounts", authenticate, requireMainAdmin, async (req: Request, res: Response) => {
    try {
      const data = upsertSchoolBankAccountSchema.parse(req.body);
      const existing = await storage.getSchoolBankAccountByMasked(data.maskedAccountNumber);
      if (existing) {
        return res.status(409).json({ error: "A mapping for this account number already exists" });
      }
      const account = await storage.createSchoolBankAccount(data);
      // A newly mapped account may match SMS that arrived before it existed.
      let rerouted = 0;
      try {
        rerouted = await storage.rerouteUnroutedSmsTransactions();
      } catch (e) {
        console.warn("[POST /api/admin/bank-accounts] reroute failed (non-fatal):", e);
      }
      await logActivity(req, { action: 'create_bank_account', entityType: 'bank_account', entityId: (account as any)?.id, schoolId: (account as any)?.schoolId ?? null, newData: account as any });
      res.status(201).json({ ...account, rerouted });
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Invalid bank account data", details: error.errors });
      }
      console.error("[POST /api/admin/bank-accounts] Error:", error);
      res.status(500).json({ error: "Failed to create bank account" });
    }
  });

  app.put("/api/admin/bank-accounts/:id", authenticate, requireMainAdmin, async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const data = upsertSchoolBankAccountSchema.partial().parse(req.body);
      const account = await storage.updateSchoolBankAccount(id, data);
      let rerouted = 0;
      try {
        rerouted = await storage.rerouteUnroutedSmsTransactions();
      } catch (e) {
        console.warn("[PUT /api/admin/bank-accounts/:id] reroute failed (non-fatal):", e);
      }
      await logActivity(req, { action: 'update_bank_account', entityType: 'bank_account', entityId: id, schoolId: (account as any)?.schoolId ?? null, newData: data });
      res.json({ ...account, rerouted });
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Invalid bank account data", details: error.errors });
      }
      console.error("[PUT /api/admin/bank-accounts/:id] Error:", error);
      res.status(500).json({ error: "Failed to update bank account" });
    }
  });

  app.delete("/api/admin/bank-accounts/:id", authenticate, requireMainAdmin, async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      await storage.deleteSchoolBankAccount(id);
      await logActivity(req, { action: 'delete_bank_account', entityType: 'bank_account', entityId: id, schoolId: null, previousData: { id } });
      res.json({ success: true });
    } catch (error) {
      console.error("[DELETE /api/admin/bank-accounts/:id] Error:", error);
      res.status(500).json({ error: "Failed to delete bank account" });
    }
  });

  // Manually re-run routing for SMS rows whose account was unmapped at arrival.
  app.post("/api/admin/bank-accounts/reroute", authenticate, requireMainAdmin, async (_req: Request, res: Response) => {
    try {
      const rerouted = await storage.rerouteUnroutedSmsTransactions();
      res.json({ rerouted });
    } catch (error) {
      console.error("[POST /api/admin/bank-accounts/reroute] Error:", error);
      res.status(500).json({ error: "Failed to reroute transactions" });
    }
  });

  // Email review queue — every email the ingest listener has read, persisted
  // in email_review_queue (server/storage.ts), regardless of outcome. Nothing
  // is filtered out here: the admin decides what happens to each row.
  // pollerEnabled is true when both required env vars are present so the
  // frontend can show a setup prompt instead of an empty table.
  app.get("/api/admin/email-review-queue", authenticate, requireMainAdmin, async (req: Request, res: Response) => {
    try {
      const status = typeof req.query.status === "string" ? req.query.status : undefined;
      const schoolId = typeof req.query.schoolId === "string" ? req.query.schoolId : undefined;
      const log = await storage.getEmailReviewQueue({ status, schoolId, limit: 200 });
      const { lastPollAt, lastPollOk } = getLastPollStatus();
      const pollerEnabled = !!(
        process.env.EMAIL_INGEST_ADDRESS?.trim() &&
        process.env.EMAIL_INGEST_PASSWORD?.trim()
      );
      res.json({ log, lastPollAt, lastPollOk, pollerEnabled });
    } catch (error) {
      console.error("[GET /api/admin/email-review-queue] Error:", error);
      res.status(500).json({ error: "Failed to fetch email review queue" });
    }
  });

  // Approve a review-queue item: creates the bank_transactions row from the
  // parsed detail already on the row (only available when parseOk is true).
  app.post("/api/admin/email-review-queue/:id/approve", authenticate, requireMainAdmin, async (req: Request, res: Response) => {
    try {
      const reviewerId = (req as any).user.id;
      const item = await storage.approveEmailReviewItem(req.params.id, reviewerId);
      res.json({ item });
    } catch (error: any) {
      console.error("[POST /api/admin/email-review-queue/:id/approve] Error:", error);
      res.status(400).json({ error: error?.message || "Failed to approve item" });
    }
  });

  // Dismiss a review-queue item: no transaction is created; marks it handled.
  app.post("/api/admin/email-review-queue/:id/dismiss", authenticate, requireMainAdmin, async (req: Request, res: Response) => {
    try {
      const reviewerId = (req as any).user.id;
      const item = await storage.dismissEmailReviewItem(req.params.id, reviewerId);
      res.json({ item });
    } catch (error: any) {
      console.error("[POST /api/admin/email-review-queue/:id/dismiss] Error:", error);
      res.status(400).json({ error: error?.message || "Failed to dismiss item" });
    }
  });

  // ==================== BANK STATEMENT & PAYMENT CONFIRMATION (ADMIN ONLY) ====================
  
  // Upload bank statement (PDF or Excel) - admin only
  app.post("/api/admin/bank-statements/upload", authenticate, requirePermission('finance_bank_reconciliation'), upload.single("file"), async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      const file = req.file;
      let { schoolId } = req.body;

      if (user.role === 'sub-admin') {
        if (schoolId && schoolId !== user.schoolId) {
          return res.status(403).json({ error: "Cannot upload statements for another school" });
        }
        schoolId = user.schoolId;
      }

      console.log('[POST /api/admin/bank-statements/upload] User:', user.id, 'File:', file?.originalname, 'School:', schoolId);

      if (!file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      let transactions: ParsedTransaction[] = [];
      let fileType = "excel";
      let bankFormat: string | undefined = undefined;

      // Handle PDF files - convert to transactions
      if (file.mimetype === "application/pdf") {
        console.log('[Upload] Processing PDF file...');
        fileType = "pdf";
        try {
          const text = await extractTextFromPDF(file.buffer);
          bankFormat = detectBankFormat(text);
          transactions = parseTransactions(text);
          console.log('[Upload] Extracted', transactions.length, 'transactions from PDF (format:', bankFormat + ')');
        } catch (pdfError: any) {
          console.error('[Upload] PDF extraction error:', pdfError.message);
          return res.status(400).json({ 
            error: pdfError.message || "Failed to parse PDF. Please ensure it's a text-based PDF, not a scanned image."
          });
        }
      }
      // Handle Excel/CSV files
      else if (file.mimetype.includes("spreadsheet") || file.mimetype.includes("excel") || file.mimetype === "text/csv") {
        console.log('[Upload] Processing Excel/CSV file...');
        fileType = file.mimetype === "text/csv" ? "csv" : "excel";
        try {
          transactions = parseExcelTransactions(file.buffer);
          console.log('[Upload] Extracted', transactions.length, 'transactions from Excel/CSV');
        } catch (excelError: any) {
          console.error('[Upload] Excel parsing error:', excelError.message);
          return res.status(400).json({ 
            error: "Failed to parse Excel file. Please check the format."
          });
        }
      }
      else {
        return res.status(400).json({ error: "Unsupported file type. Please upload PDF, Excel, or CSV." });
      }

      if (transactions.length === 0) {
        return res.status(400).json({ 
          error: "No transactions found in the file. Please check the format."
        });
      }

      // All reads, duplicate decisions and new inserts happen in one
      // transaction, BEFORE credits are admitted to reconciliation.
      // A matching email/old-statement row is kept; the uploaded copy is
      // counted as skipped and NEVER added as a second bank transaction.
      const { statement, summary, skipped } = await storage.importStatementWithoutDuplicates({
        fileName: file.originalname,
        fileType,
        bankFormat,
        uploadedBy: user.id,
        schoolId: schoolId || undefined,
        transactions,
      });

      // The skipped rows are recorded in the audit trail, NOT in
      // bank_transactions, so they cannot be matched/confirmed twice.
      // Logging must not make an already committed import look like a failed
      // upload and encourage retry.
      try {
        await storage.createPaymentAuditLog({
          action: 'upload_statement',
          entityType: 'bank_statement',
          entityId: statement.id,
          userId: user.id,
          schoolId: schoolId || undefined,
          newData: {
            fileName: file.originalname,
            fileType,
            bankFormat,
            ...summary,
            skipped: skipped.map(row => ({
              date: row.date,
              amount: row.amount,
              description: row.description,
              existingTransactionId: row.existingTransactionId,
              existingSource: row.existingSource,
              reason: row.reason,
            })),
          },
        });
      } catch (auditError) {
        console.error('[Upload] Statement imported but audit logging failed:', auditError);
      }

      console.log('[Upload] Import complete:', summary);
      res.json({
        success: true,
        statementId: statement.id,
        message: `Processed ${summary.totalTransactions} credits; imported ${summary.newTransactions}, skipped ${summary.duplicatesSkipped} duplicates`,
        summary,
        skipped,
      });
    } catch (error: any) {
      console.error("[POST /api/admin/bank-statements/upload] Error:", error);
      res.status(500).json({ error: error.message || "Failed to upload bank statement" });
    }
  });

  // Get bank statements (admin only)
  app.get("/api/admin/bank-statements", authenticate, requirePermission('finance_bank_reconciliation'), async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      let schoolId = req.query.schoolId as string | undefined;

      if (user.role === 'sub-admin') {
        if (schoolId && schoolId !== user.schoolId) {
          return res.status(403).json({ error: "Access denied to this school's data" });
        }
        schoolId = user.schoolId;
      }

      console.log('[GET /api/admin/bank-statements] User:', user.id, 'School:', schoolId);
      
      const statements = await storage.getBankStatements(schoolId);
      
      console.log('[GET /api/admin/bank-statements] Found', statements.length, 'statements');
      res.json(statements);
    } catch (error) {
      console.error("[GET /api/admin/bank-statements] Error:", error);
      res.status(500).json({ error: "Failed to fetch bank statements" });
    }
  });

  app.delete("/api/admin/bank-statements/:id", authenticate, requirePermission('finance_bank_reconciliation'), async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      const { id } = req.params;

      const stmtRows = await db.select().from(bankStatements).where(eq(bankStatements.id, id)).limit(1);
      const stmt = stmtRows[0];
      if (!stmt) return res.status(404).json({ error: "Bank statement not found" });
      if (user.role === 'sub-admin' && stmt.schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Cannot delete statements outside your school" });
      }

      const deletedTxCount = await db.delete(bankTransactions).where(eq(bankTransactions.statementId, id)).returning();
      await db.delete(bankStatements).where(eq(bankStatements.id, id));

      await storage.createPaymentAuditLog({
        action: 'delete_statement',
        entityType: 'bank_statement',
        entityId: id,
        userId: user.id,
        newData: { deletedTransactions: deletedTxCount.length },
      });

      res.json({ success: true, deletedTransactions: deletedTxCount.length });
    } catch (error: any) {
      console.error("[DELETE /api/admin/bank-statements/:id] Error:", error);
      res.status(500).json({ error: "Failed to delete bank statement" });
    }
  });

  // Get unmatched bank transactions (admin only)
  app.get("/api/admin/bank-transactions/unmatched", authenticate, requirePermission('finance_bank_reconciliation'), async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      let schoolId = req.query.schoolId as string | undefined;

      if (user.role === 'sub-admin') {
        if (schoolId && schoolId !== user.schoolId) {
          return res.status(403).json({ error: "Access denied to this school's data" });
        }
        schoolId = user.schoolId;
      }

      console.log('[GET /api/admin/bank-transactions/unmatched] User:', user.id, 'School:', schoolId);
      
      const transactions = await storage.getUnmatchedBankTransactions(schoolId);
      
      console.log('[GET /api/admin/bank-transactions/unmatched] Found', transactions.length, 'transactions');
      res.json(transactions);
    } catch (error) {
      console.error("[GET /api/admin/bank-transactions/unmatched] Error:", error);
      res.status(500).json({ error: "Failed to fetch unmatched transactions" });
    }
  });

  // Get bank transactions filtered by status, enriched with linked payment allocations (admin only)
  app.get("/api/admin/bank-transactions", authenticate, requirePermission('finance_bank_reconciliation'), async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      let schoolId = req.query.schoolId as string | undefined;
      const { status } = req.query;

      if (user.role === 'sub-admin') {
        if (schoolId && schoolId !== user.schoolId) {
          return res.status(403).json({ error: "Access denied to this school's data" });
        }
        schoolId = user.schoolId;
      }

      console.log('[GET /api/admin/bank-transactions] User:', user.id, 'School:', schoolId, 'Status:', status);

      const transactions = await storage.getBankTransactionsWithAllocations({
        schoolId,
        status: status as string | undefined,
      });

      console.log('[GET /api/admin/bank-transactions] Found', transactions.length, 'transactions');
      res.json(transactions);
    } catch (error) {
      console.error("[GET /api/admin/bank-transactions] Error:", error);
      res.status(500).json({ error: "Failed to fetch bank transactions" });
    }
  });

  // Confirm payment (admin only - link to bank transaction)
  app.post("/api/admin/payments/:id/confirm", authenticate, requireMainAdmin, async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      const paymentId = req.params.id;
      const { bankTransactionId } = req.body;
      
      console.log('[POST /api/admin/payments/:id/confirm] User:', user.id, 'Payment:', paymentId, 'BankTransaction:', bankTransactionId);
      
      if (!bankTransactionId) {
        return res.status(400).json({ error: "Bank transaction ID is required" });
      }

      // Get the payment record first for audit log
      const paymentBefore = await storage.getFeePaymentRecordById(paymentId);
      if (!paymentBefore) {
        return res.status(404).json({ error: "Payment record not found" });
      }

      // Task #128: block confirmation while a possible-duplicate flag is
      // outstanding. Admin must explicitly clear the flag (or reverse the
      // payment as a duplicate) before confirming. The flag does NOT block
      // record/allocate, only confirm — and only if not explicitly overridden.
      if (paymentBefore.possibleDuplicate && req.body?.overrideDuplicate !== true) {
        return res.status(409).json({
          error: "This payment is flagged as a possible duplicate. Clear the flag or reverse it as a duplicate before confirming.",
          code: "POSSIBLE_DUPLICATE",
          duplicateOfPaymentId: paymentBefore.duplicateOfPaymentId,
        });
      }

      // Confirm the payment (atomically updates payment status, allocation, and bank tx status)
      const payment = await storage.confirmFeePayment(paymentId, bankTransactionId, user.id);

      // Create audit log
      await storage.createPaymentAuditLog({
        action: 'confirm_payment',
        entityType: 'payment_record',
        entityId: paymentId,
        userId: user.id,
        schoolId: payment.schoolId || undefined,
        previousData: { status: paymentBefore.status },
        newData: { 
          status: 'confirmed',
          bankTransactionId,
          confirmedBy: user.id,
          confirmedAt: new Date().toISOString(),
        },
      });

      console.log('[POST /api/admin/payments/:id/confirm] Payment confirmed:', paymentId);
      res.json(payment);
    } catch (error: any) {
      console.error("[POST /api/admin/payments/:id/confirm] Error:", error);
      res.status(500).json({ error: error.message || "Failed to confirm payment" });
    }
  });

  // Unconfirm payment (admin only) - reverts a confirmed payment back to recorded
  app.post("/api/admin/payments/:id/unconfirm", authenticate, requireMainAdmin, async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      const paymentId = req.params.id;

      console.log('[POST /api/admin/payments/:id/unconfirm] User:', user.id, 'Payment:', paymentId);

      const paymentBefore = await storage.getFeePaymentRecordById(paymentId);
      if (!paymentBefore) {
        return res.status(404).json({ error: "Payment record not found" });
      }
      if (paymentBefore.status !== 'confirmed') {
        return res.status(400).json({ error: "Only confirmed payments can be unconfirmed" });
      }

      const { payment, bankTransactionIds } = await storage.unconfirmFeePayment(paymentId);

      await storage.createPaymentAuditLog({
        action: 'unconfirm_payment',
        entityType: 'payment_record',
        entityId: paymentId,
        userId: user.id,
        schoolId: payment.schoolId || undefined,
        previousData: { status: paymentBefore.status, bankTransactionIds },
        newData: { status: 'recorded', releasedBankTransactionIds: bankTransactionIds },
      });

      console.log('[POST /api/admin/payments/:id/unconfirm] Payment unconfirmed:', paymentId);
      res.json(payment);
    } catch (error: any) {
      console.error("[POST /api/admin/payments/:id/unconfirm] Error:", error);
      res.status(500).json({ error: error.message || "Failed to unconfirm payment" });
    }
  });

  // Reverse payment (admin only)
  app.get('/api/admin/payments/:id/purpose-correction', authenticate, requireMainAdmin, async (req, res) => {
    try { res.json(await previewPurposeCorrection(db, req.params.id, (req as any).user,
      (schoolId, term, session) => storage.getStudentPaymentLedger(schoolId, undefined, term, session))); }
    catch (error) { res.status(error instanceof PurposeCorrectionError ? error.status : 400).json({error:error instanceof Error ? error.message : 'Could not load payment'}); }
  });
  app.patch('/api/admin/payments/:id/purpose-correction', authenticate, requireMainAdmin, async (req, res) => {
    try { res.json(await correctPaymentPurpose(db, req.params.id, req.body, (req as any).user,
      (schoolId, term, session) => storage.getStudentPaymentLedger(schoolId, undefined, term, session))); }
    catch (error) { res.status(error instanceof PurposeCorrectionError ? error.status : 400).json({error:error instanceof Error ? error.message : 'Could not correct payment'}); }
  });

  app.post("/api/admin/payments/:id/reverse", authenticate, requireMainAdmin, async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      const paymentId = req.params.id;
      const { reason } = req.body;
      
      console.log('[POST /api/admin/payments/:id/reverse] User:', user.id, 'Payment:', paymentId, 'Reason:', reason);
      
      if (!reason || typeof reason !== 'string' || reason.trim().length === 0) {
        return res.status(400).json({ error: "Reversal reason is required" });
      }

      // Get the payment record first for audit log
      const paymentBefore = await storage.getFeePaymentRecordById(paymentId);
      if (!paymentBefore) {
        return res.status(404).json({ error: "Payment record not found" });
      }

      // Reverse the payment (also frees any linked bank transactions)
      const { payment, bankTransactionIds } = await storage.reverseFeePayment(paymentId, user.id, reason.trim());

      // Create audit log
      await storage.createPaymentAuditLog({
        action: 'reverse_payment',
        entityType: 'payment_record',
        entityId: paymentId,
        userId: user.id,
        schoolId: payment.schoolId || undefined,
        previousData: { status: paymentBefore.status, bankTransactionIds },
        newData: {
          status: 'reversed',
          reversedBy: user.id,
          reversedAt: new Date().toISOString(),
          reversalReason: reason.trim(),
          releasedBankTransactionIds: bankTransactionIds,
        },
      });

      console.log('[POST /api/admin/payments/:id/reverse] Payment reversed:', paymentId);
      res.json(payment);
    } catch (error: any) {
      console.error("[POST /api/admin/payments/:id/reverse] Error:", error);
      res.status(500).json({ error: error.message || "Failed to reverse payment" });
    }
  });

  // Task #128: admin actions for "Possible duplicate" flags.
  // Three intents, all admin-only, all leave a distinct audit-log action so
  // intent is preserved even though the DB column update is identical:
  //   1. clear_duplicate_flag           — "this is NOT a duplicate"
  //   2. mark_transaction_ignored_duplicate — "yes, it's a duplicate, dismiss"
  //   3. reverse_as_duplicate            — same as reverse with explicit reason
  app.post("/api/admin/payments/:id/clear-duplicate", authenticate, requirePermission('finance_bank_reconciliation'), async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      const paymentId = req.params.id;
      const before = await storage.getFeePaymentRecordById(paymentId);
      if (!before) return res.status(404).json({ error: "Payment record not found" });
      if (user.role === 'sub-admin' && before.schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Cannot act on payments outside your school" });
      }
      // Task #128 phase 2: remember this "Not a duplicate" decision so a
      // future re-scan / re-flag does not re-raise the same pair.
      if (before.duplicateOfPaymentId) {
        await storage.recordClearedDuplicatePair('payment', paymentId, before.duplicateOfPaymentId, user.id);
      }
      const updated = await storage.clearPaymentDuplicateFlag(paymentId);
      await storage.createPaymentAuditLog({
        action: 'clear_duplicate_flag',
        entityType: 'payment_record',
        entityId: paymentId,
        userId: user.id,
        schoolId: before.schoolId || undefined,
        previousData: { possibleDuplicate: before.possibleDuplicate, duplicateOfPaymentId: before.duplicateOfPaymentId },
        newData: { possibleDuplicate: false, duplicateOfPaymentId: null },
      });
      res.json(updated);
    } catch (error: any) {
      console.error("[POST /api/admin/payments/:id/clear-duplicate] Error:", error);
      res.status(500).json({ error: error.message || "Failed to clear duplicate flag" });
    }
  });

  app.post("/api/admin/payments/:id/reverse-as-duplicate", authenticate, requirePermission('finance_bank_reconciliation'), async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      const paymentId = req.params.id;
      const reason = (req.body?.reason && typeof req.body.reason === 'string' && req.body.reason.trim().length > 0)
        ? req.body.reason.trim()
        : 'Reversed as duplicate';
      const before = await storage.getFeePaymentRecordById(paymentId);
      if (!before) return res.status(404).json({ error: "Payment record not found" });
      if (user.role === 'sub-admin' && before.schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Cannot act on payments outside your school" });
      }
      const { payment, bankTransactionIds } = await storage.reverseFeePayment(paymentId, user.id, reason);
      await storage.createPaymentAuditLog({
        action: 'reverse_as_duplicate',
        entityType: 'payment_record',
        entityId: paymentId,
        userId: user.id,
        schoolId: payment.schoolId || undefined,
        previousData: {
          status: before.status,
          bankTransactionIds,
          possibleDuplicate: before.possibleDuplicate,
          duplicateOfPaymentId: before.duplicateOfPaymentId,
        },
        newData: {
          status: 'reversed',
          reversedBy: user.id,
          reversedAt: new Date().toISOString(),
          reversalReason: reason,
          releasedBankTransactionIds: bankTransactionIds,
        },
      });
      res.json(payment);
    } catch (error: any) {
      console.error("[POST /api/admin/payments/:id/reverse-as-duplicate] Error:", error);
      res.status(500).json({ error: error.message || "Failed to reverse payment as duplicate" });
    }
  });

  app.post("/api/admin/bank-transactions/:id/clear-duplicate", authenticate, requirePermission('finance_bank_reconciliation'), async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      const txId = req.params.id;
      const beforeRows = await db.select().from(bankTransactions).where(eq(bankTransactions.id, txId)).limit(1);
      const before = beforeRows[0];
      if (!before) return res.status(404).json({ error: "Bank transaction not found" });
      if (user.role === 'sub-admin' && before.schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Cannot act on transactions outside your school" });
      }
      // Task #128 phase 2: remember "Not a duplicate" decision.
      if (before.duplicateOfTransactionId) {
        await storage.recordClearedDuplicatePair('transaction', txId, before.duplicateOfTransactionId, user.id);
      }
      const updated = await storage.clearTransactionDuplicateFlag(txId);
      await storage.createPaymentAuditLog({
        action: 'clear_duplicate_flag',
        entityType: 'bank_transaction',
        entityId: txId,
        userId: user.id,
        schoolId: before.schoolId || undefined,
        previousData: { possibleDuplicate: before.possibleDuplicate, duplicateOfTransactionId: before.duplicateOfTransactionId },
        newData: { possibleDuplicate: false, duplicateOfTransactionId: null },
      });
      res.json(updated);
    } catch (error: any) {
      console.error("[POST /api/admin/bank-transactions/:id/clear-duplicate] Error:", error);
      res.status(500).json({ error: error.message || "Failed to clear duplicate flag" });
    }
  });

  // Task #128 phase 2: duplicate review side-panel data. Returns the flagged
  // entry plus its counterpart (the older record it most likely duplicates).
  // Both shaped with enough detail for the side-by-side panel without the
  // client juggling two separate fetches.
  // Read-only: any authenticated bursar/sub-admin/admin can fetch a pair
  // for the side-by-side review panel. Sub-admin / bursar are restricted to
  // their own school; main admin can see all schools.
  app.get("/api/admin/duplicates/:kind/:id", authenticate, async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      if (!user || (user.role !== 'admin' && user.role !== 'sub-admin' && user.role !== 'bursar')) {
        return res.status(403).json({ error: "Forbidden" });
      }
      const kind = req.params.kind;
      const id = req.params.id;
      if (kind !== 'transaction' && kind !== 'payment') {
        return res.status(400).json({ error: "kind must be 'transaction' or 'payment'" });
      }

      const enforceSchool = user.role !== 'admin';
      const userSchoolId: string | null = user.schoolId ?? null;

      if (kind === 'payment') {
        const primary = await storage.getFeePaymentRecordById(id);
        if (!primary) return res.status(404).json({ error: "Payment record not found" });
        if (enforceSchool && primary.schoolId !== userSchoolId) {
          return res.status(403).json({ error: "Forbidden" });
        }
        let counterpart = null;
        if (primary.duplicateOfPaymentId) {
          const cp = await storage.getFeePaymentRecordById(primary.duplicateOfPaymentId);
          // Hide cross-school counterpart from non-admins (shouldn't normally happen).
          if (cp && (!enforceSchool || cp.schoolId === userSchoolId)) counterpart = cp;
        }
        return res.json({ kind, primary, counterpart });
      }

      // kind === 'transaction'
      const txRows = await db.select().from(bankTransactions).where(eq(bankTransactions.id, id)).limit(1);
      const primary = txRows[0];
      if (!primary) return res.status(404).json({ error: "Bank transaction not found" });
      if (enforceSchool && primary.schoolId !== userSchoolId) {
        return res.status(403).json({ error: "Forbidden" });
      }
      let counterpart: any = null;
      if (primary.duplicateOfTransactionId) {
        const cpRows = await db.select().from(bankTransactions).where(eq(bankTransactions.id, primary.duplicateOfTransactionId)).limit(1);
        const cp = cpRows[0] ?? null;
        if (cp && (!enforceSchool || cp.schoolId === userSchoolId)) counterpart = cp;
      }

      // Enrich both sides with allocation data so the review panel can show
      // which payments (if any) each transaction is already linked to.
      const enrichTxWithAllocations = async (tx: typeof primary | null) => {
        if (!tx) return null;
        const allocs = await db
          .select({
            id: paymentAllocations.id,
            allocatedAmount: paymentAllocations.allocatedAmount,
            paymentRecordId: paymentAllocations.paymentRecordId,
          })
          .from(paymentAllocations)
          .where(eq(paymentAllocations.bankTransactionId, tx.id));
        return { ...tx, allocations: allocs };
      };

      return res.json({
        kind,
        primary: await enrichTxWithAllocations(primary),
        counterpart: await enrichTxWithAllocations(counterpart),
      });
    } catch (error: any) {
      console.error("[GET /api/admin/duplicates/:kind/:id] Error:", error);
      res.status(500).json({ error: error.message || "Failed to fetch duplicate pair" });
    }
  });

  // Task #128 phase 2: re-scan an old statement for similar duplicates.
  // Admin-only. Respects cleared-pair memory. Never overwrites an existing
  // duplicateOfTransactionId. Writes per-flag + summary audit logs.
  app.post("/api/admin/bank-statements/:id/rescan-duplicates", authenticate, requirePermission('finance_bank_reconciliation'), async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      const statementId = req.params.id;
      const stmtRows = await db.select().from(bankStatements).where(eq(bankStatements.id, statementId)).limit(1);
      const stmt = stmtRows[0];
      if (!stmt) return res.status(404).json({ error: "Bank statement not found" });
      if (user.role === 'sub-admin' && stmt.schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Cannot act on statements outside your school" });
      }

      const result = await storage.rescanStatementForDuplicates(statementId);

      for (const txId of result.flaggedTransactionIds) {
        const txRows = await db.select().from(bankTransactions).where(eq(bankTransactions.id, txId)).limit(1);
        const tx = txRows[0];
        if (!tx) continue;
        await storage.createPaymentAuditLog({
          action: 'rescan_flag_transaction',
          entityType: 'bank_transaction',
          entityId: txId,
          userId: user.id,
          schoolId: tx.schoolId || undefined,
          previousData: { possibleDuplicate: false, duplicateOfTransactionId: null },
          newData: { possibleDuplicate: true, duplicateOfTransactionId: tx.duplicateOfTransactionId },
        });
      }

      await storage.createPaymentAuditLog({
        action: 'rescan_statement_duplicates',
        entityType: 'bank_statement',
        entityId: statementId,
        userId: user.id,
        schoolId: stmt.schoolId || undefined,
        previousData: null,
        newData: {
          statementId,
          scanned: result.scanned,
          newlyFlagged: result.newlyFlagged,
          unchanged: result.unchanged,
        },
      });

      res.json({
        scanned: result.scanned,
        newlyFlagged: result.newlyFlagged,
        unchanged: result.unchanged,
      });
    } catch (error: any) {
      console.error("[POST /api/admin/bank-statements/:id/rescan-duplicates] Error:", error);
      res.status(500).json({ error: error.message || "Failed to re-scan statement for duplicates" });
    }
  });

  app.post("/api/admin/bank-transactions/:id/ignore-as-duplicate", authenticate, requirePermission('finance_bank_reconciliation'), async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      const txId = req.params.id;
      const beforeRows = await db.select().from(bankTransactions).where(eq(bankTransactions.id, txId)).limit(1);
      const before = beforeRows[0];
      if (!before) return res.status(404).json({ error: "Bank transaction not found" });
      if (user.role === 'sub-admin' && before.schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Cannot act on transactions outside your school" });
      }
      // "Mark as ignored" is a soft, reversible dismissal.
      // It intentionally does NOT write to cleared_duplicate_pairs so that
      // a subsequent re-scan can re-evaluate the pair fresh.  This is the
      // intended product behaviour: ignored pairs may resurface; only
      // "Not a duplicate" (the clear-duplicate route) permanently suppresses
      // a pair from future re-scan results by writing to cleared_duplicate_pairs.
      const updated = await storage.clearTransactionDuplicateFlag(txId);
      await storage.createPaymentAuditLog({
        action: 'mark_transaction_ignored_duplicate',
        entityType: 'bank_transaction',
        entityId: txId,
        userId: user.id,
        schoolId: before.schoolId || undefined,
        previousData: { possibleDuplicate: before.possibleDuplicate, duplicateOfTransactionId: before.duplicateOfTransactionId },
        newData: { possibleDuplicate: false, duplicateOfTransactionId: null, intent: 'ignored_as_duplicate' },
      });
      res.json(updated);
    } catch (error: any) {
      console.error("[POST /api/admin/bank-transactions/:id/ignore-as-duplicate] Error:", error);
      res.status(500).json({ error: error.message || "Failed to ignore transaction as duplicate" });
    }
  });

  // Allocate single bank transaction to multiple students
  app.post("/api/admin/bank-transactions/:id/allocate", authenticate, requirePermission('finance_bank_reconciliation'), async (req: Request, res: Response) => {
    try {
      const user = (req as any).user;
      const bankTransactionId = req.params.id;
      
      console.log('[POST /api/admin/bank-transactions/:id/allocate] User:', user.id, 'BankTransaction:', bankTransactionId);
      
      // Validate request body
      const validatedData = multiStudentAllocationSchema.parse({
        bankTransactionId,
        allocations: req.body.allocations,
      });

      // Validate that bank transaction exists and is unmatched
      const bankTransaction = await storage.getBankTransactions({ 
        status: 'unmatched'
      }).then(txns => txns.find(t => t.id === bankTransactionId));

      if (!bankTransaction) {
        return res.status(404).json({ error: "Bank transaction not found or already matched" });
      }

      if (user.role === 'sub-admin' && bankTransaction.schoolId !== user.schoolId) {
        return res.status(403).json({ error: "Cannot act on transactions outside your school" });
      }

      // Calculate total allocated amount
      const totalAllocated = validatedData.allocations.reduce((sum, alloc) => sum + alloc.amount, 0);
      
      // Validate that total allocated amount equals bank transaction amount
      const transactionAmount = parseFloat(bankTransaction.amount.toString());
      if (Math.abs(totalAllocated - transactionAmount) > 0.01) { // Allow small rounding differences
        return res.status(400).json({ 
          error: `Total allocated amount (${totalAllocated}) does not match bank transaction amount (${transactionAmount})`
        });
      }

      // Validate all student IDs exist (and, for sub-admins, belong to their school)
      for (const allocation of validatedData.allocations) {
        const student = await storage.getStudent(allocation.studentId);
        if (!student) {
          return res.status(404).json({ error: `Student not found: ${allocation.studentId}` });
        }
        if (user.role === 'sub-admin') {
          const [schoolCheck] = await storage.getStudentSchoolIds([allocation.studentId]);
          if (!schoolCheck || schoolCheck.schoolId !== user.schoolId) {
            return res.status(403).json({ error: `Cannot allocate to student outside your school: ${allocation.studentId}` });
          }
        }
      }

      console.log('[POST /api/admin/bank-transactions/:id/allocate] Creating allocations for', validatedData.allocations.length, 'students');

      // Call storage method to create allocations
      const result = await storage.createMultiStudentAllocation(
        bankTransactionId,
        validatedData.allocations,
        user.id
      );

      // Create audit log entry
      await storage.createPaymentAuditLog({
        action: 'allocate',
        entityType: 'bank_transaction',
        entityId: bankTransactionId,
        userId: user.id,
        schoolId: bankTransaction.schoolId || undefined,
        previousData: { 
          status: bankTransaction.status,
          totalAmount: bankTransaction.amount,
        },
        newData: { 
          status: 'confirmed',
          allocations: validatedData.allocations.length,
          totalAmount: bankTransaction.amount,
        },
      });

      console.log('[POST /api/admin/bank-transactions/:id/allocate] Allocation completed successfully');
      res.json({
        success: true,
        paymentRecords: result.paymentRecords,
        allocations: result.allocations,
        message: `Successfully allocated bank transaction to ${result.paymentRecords.length} students`,
      });
    } catch (error: any) {
      console.error("[POST /api/admin/bank-transactions/:id/allocate] Error:", error);
      
      if (error.name === 'ZodError') {
        return res.status(400).json({ error: "Invalid request data", details: error.errors });
      }
      
      res.status(500).json({ error: error.message || "Failed to allocate payment" });
    }
  });

  // ==================== PUBLIC ROUTES (no auth required) ====================
  
  // Public contact form submission
  app.post("/api/public/contact", async (req: Request, res: Response) => {
    try {
      const validatedData = insertContactSubmissionSchema.parse(req.body);
      
      // Save to database
      const [submission] = await db.insert(contactSubmissions).values(validatedData).returning();
      
      // Send email notification to admins
      try {
        await sendContactFormNotification({
          fullName: validatedData.fullName,
          email: validatedData.email,
          phone: validatedData.phone || undefined,
          inquiryType: validatedData.inquiryType,
          message: validatedData.message,
          preferredContact: validatedData.preferredContact || undefined,
        });
        console.log("Contact form email notification sent successfully");
      } catch (emailError) {
        console.error("Failed to send contact form email notification:", emailError);
        // Don't fail the request if email fails - submission is still saved
      }
      
      res.json({ success: true, message: "Your message has been received. We'll get back to you shortly." });
    } catch (error: any) {
      console.error("Contact form submission error:", error);
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Invalid form data", details: error.errors });
      }
      res.status(500).json({ error: "Failed to submit contact form" });
    }
  });

  // Public admissions application submission
  app.post("/api/public/admissions", async (req: Request, res: Response) => {
    try {
      const validatedData = insertAdmissionsApplicationSchema.parse(req.body);

      const [application] = await db.insert(admissionsApplications).values(validatedData).returning();

      try {
        await sendAdmissionsApplicationNotification({
          studentName: validatedData.studentName,
          dateOfBirth: validatedData.dateOfBirth,
          gender: validatedData.gender,
          level: validatedData.level,
          preferredBranch: validatedData.preferredBranch,
          previousSchool: validatedData.previousSchool || undefined,
          parentName: validatedData.parentName,
          parentPhone: validatedData.parentPhone,
          parentEmail: validatedData.parentEmail || undefined,
          homeAddress: validatedData.homeAddress,
          specialNeeds: validatedData.specialNeeds || undefined,
        });
        console.log("Admissions application email notification sent successfully");
      } catch (emailError) {
        console.error("Failed to send admissions email notification:", emailError);
      }

      res.json({ success: true, message: "Your application has been received. Our admissions team will contact you shortly.", id: application.id });
    } catch (error: any) {
      console.error("Admissions application submission error:", error);
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Invalid form data", details: error.errors });
      }
      res.status(500).json({ error: "Failed to submit application" });
    }
  });

  // Public: list branch names (for careers preferred-branch dropdown)
  app.get("/api/public/branches", async (_req: Request, res: Response) => {
    try {
      const allSchools = await storage.getAllSchools();
      res.json(allSchools.map((s) => ({ id: s.id, name: s.name })));
    } catch (error: any) {
      console.error("List public branches error:", error);
      res.status(500).json({ error: "Failed to fetch branches" });
    }
  });

  // Multer instance for careers uploads (CV / credentials)
  const careersUpload = multer({
    storage: multer.memoryStorage(),
    fileFilter: (_req, file, cb) => {
      const allowed = [
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'image/jpeg',
        'image/png',
      ];
      if (allowed.includes(file.mimetype)) cb(null, true);
      else cb(new Error('Only PDF, Word documents, and JPG/PNG images are allowed'));
    },
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB per file
  });

  // Public teacher job application submission (careers page)
  const careersUploadMiddleware = (req: Request, res: Response, next: NextFunction) => {
    careersUpload.fields([
      { name: 'cv', maxCount: 1 },
      { name: 'credentials', maxCount: 1 },
    ])(req, res, (err: any) => {
      if (err) {
        const msg = err.code === 'LIMIT_FILE_SIZE'
          ? 'Uploaded file is too large (max 5MB)'
          : err.message || 'File upload failed';
        return res.status(400).json({ error: msg });
      }
      next();
    });
  };

  // Only CV upload is accepted after the form simplification
  app.post(
    "/api/public/careers",
    careersUploadMiddleware,
    async (req: Request, res: Response) => {
      try {
        // Honeypot: bots fill the hidden "website" field. Pretend success.
        if (typeof req.body.website === 'string' && req.body.website.trim() !== '') {
          return res.json({ success: true, message: "Your application has been received." });
        }

        // Rate limit by IP: max 5 submissions per hour
        if (!checkRateLimit(`careers:${req.ip}`, 5, 60 * 60 * 1000)) {
          return res.status(429).json({ error: "Too many submissions. Please try again later." });
        }

        // multipart/form-data sends everything as strings; parse subjects JSON
        let subjects: string[] = [];
        if (req.body.subjects) {
          try {
            const parsed = JSON.parse(req.body.subjects);
            if (Array.isArray(parsed)) subjects = parsed.filter((s: any) => typeof s === 'string');
          } catch {
            // ignore malformed subjects; validated below as empty array
          }
        }

        const validatedData = insertTeacherApplicationSchema.parse({
          fullName: req.body.fullName,
          phone: req.body.phone,
          homeAddress: req.body.homeAddress || null,
          position: req.body.position,
          preferredBranch: req.body.preferredBranch,
          subjects,
          otherSubject: req.body.otherSubject || null,
          highestQualification: req.body.highestQualification,
        });

        // Required accuracy confirmation
        if (req.body.confirmAccuracy !== 'true') {
          return res.status(400).json({ error: "You must confirm that the information provided is accurate." });
        }

        // Verify file content matches its claimed type (magic bytes) —
        // client-supplied MIME types alone are not trustworthy.
        const contentMatchesType = (buf: Buffer): boolean => {
          if (buf.length < 4) return false;
          const b = buf.subarray(0, 8);
          if (b.subarray(0, 4).toString('latin1') === '%PDF') return true; // pdf
          if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true; // jpeg
          if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return true; // png
          if (b[0] === 0x50 && b[1] === 0x4b) return true; // zip container (.docx)
          if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return true; // legacy .doc
          return false;
        };

        // Upload optional files to object storage; store paths only
        const files = req.files as { [field: string]: Express.Multer.File[] } | undefined;
        for (const field of ['cv', 'credentials'] as const) {
          const f = files?.[field]?.[0];
          if (f && !contentMatchesType(f.buffer)) {
            return res.status(400).json({ error: `The uploaded ${field === 'cv' ? 'CV' : 'credentials'} file is not a valid PDF, Word document, or image.` });
          }
        }
        const objectStorageService = new ObjectStorageService();
        let cvPath: string | null = null;
        let credentialsPath: string | null = null;
        if (files?.cv?.[0]) {
          cvPath = await objectStorageService.uploadApplicationFile(files.cv[0].buffer, files.cv[0].mimetype);
        }
        if (files?.credentials?.[0]) {
          credentialsPath = await objectStorageService.uploadApplicationFile(files.credentials[0].buffer, files.credentials[0].mimetype);
        }

        const [application] = await db.insert(teacherApplications).values({
          ...validatedData,
          cvPath,
          credentialsPath,
        }).returning();

        res.json({ success: true, message: "Your application has been received. Only shortlisted candidates will be contacted.", id: application.id });
      } catch (error: any) {
        console.error("Teacher application submission error:", error);
        if (error.name === "ZodError") {
          return res.status(400).json({ error: "Invalid form data", details: error.errors });
        }
        if (error.message?.includes('allowed')) {
          return res.status(400).json({ error: error.message });
        }
        res.status(500).json({ error: "Failed to submit application" });
      }
    }
  );

  // Admin: list teacher applications (careers page submissions)
  app.get("/api/admin/teacher-applications", authenticate, requirePermission('tab_inquiries'), async (_req: Request, res: Response) => {
    try {
      const rows = await db.select().from(teacherApplications).orderBy(desc(teacherApplications.createdAt));
      res.json(rows);
    } catch (error: any) {
      console.error("List teacher applications error:", error);
      res.status(500).json({ error: "Failed to fetch teacher applications" });
    }
  });

  // Admin: mark teacher application as read/unread
  app.patch("/api/admin/teacher-applications/:id/read", authenticate, requirePermission('tab_inquiries'), async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const isRead = req.body?.isRead === false ? false : true;
      const [row] = await db.update(teacherApplications)
        .set({ isRead })
        .where(eq(teacherApplications.id, id))
        .returning();
      if (!row) return res.status(404).json({ error: "Not found" });
      res.json(row);
    } catch (error: any) {
      console.error("Mark teacher application read error:", error);
      res.status(500).json({ error: "Failed to update teacher application" });
    }
  });

  // Admin: update hiring status and/or internal notes on a teacher application (Task #222)
  app.patch("/api/admin/teacher-applications/:id", authenticate, requirePermission('tab_inquiries'), async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const schema = z.object({
        status: z.enum(TEACHER_APPLICATION_STATUSES).optional(),
        adminNotes: z.string().max(5000).nullable().optional(),
      }).refine(d => d.status !== undefined || d.adminNotes !== undefined, { message: "Nothing to update" });
      const data = schema.parse(req.body);
      const update: Record<string, any> = {};
      if (data.status !== undefined) update.status = data.status;
      if (data.adminNotes !== undefined) update.adminNotes = data.adminNotes;
      const [row] = await db.update(teacherApplications)
        .set(update)
        .where(eq(teacherApplications.id, id))
        .returning();
      if (!row) return res.status(404).json({ error: "Not found" });
      if (data.status !== undefined) {
        await logActivity(req, { action: 'update_teacher_application_status', entityType: 'teacher_application', entityId: id, newData: { status: data.status } });
      }
      res.json(row);
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors[0]?.message || "Invalid request" });
      }
      console.error("Update teacher application error:", error);
      res.status(500).json({ error: "Failed to update teacher application" });
    }
  });

  // Admin: download an applicant's uploaded CV or credentials file.
  // Streams the object server-side (admin-guarded) so applicant documents
  // never need a public ACL.
  app.get("/api/admin/teacher-applications/:id/file/:kind", authenticate, requirePermission('tab_inquiries'), async (req: Request, res: Response) => {
    try {
      const { id, kind } = req.params;
      if (kind !== 'cv' && kind !== 'credentials') {
        return res.status(400).json({ error: "Invalid file kind" });
      }
      const [row] = await db.select().from(teacherApplications).where(eq(teacherApplications.id, id));
      if (!row) return res.status(404).json({ error: "Application not found" });
      const objectPath = kind === 'cv' ? row.cvPath : row.credentialsPath;
      if (!objectPath) return res.status(404).json({ error: "No file uploaded for this application" });
      const objectStorageService = new ObjectStorageService();
      const file = await objectStorageService.getObjectEntityFile(objectPath);
      objectStorageService.downloadObject(file, res);
    } catch (error: any) {
      console.error("Download teacher application file error:", error);
      if (error instanceof ObjectNotFoundError) {
        return res.status(404).json({ error: "File not found" });
      }
      res.status(500).json({ error: "Failed to download file" });
    }
  });

  // Admin: list contact submissions
  app.get("/api/admin/contact-submissions", authenticate, requirePermission('tab_inquiries'), async (_req: Request, res: Response) => {
    try {
      const rows = await db.select().from(contactSubmissions).orderBy(desc(contactSubmissions.createdAt));
      res.json(rows);
    } catch (error: any) {
      console.error("List contact submissions error:", error);
      res.status(500).json({ error: "Failed to fetch contact submissions" });
    }
  });

  // Admin: mark contact submission as read/unread
  app.patch("/api/admin/contact-submissions/:id/read", authenticate, requirePermission('tab_inquiries'), async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const isRead = req.body?.isRead === false ? false : true;
      const [row] = await db.update(contactSubmissions)
        .set({ isRead })
        .where(eq(contactSubmissions.id, id))
        .returning();
      if (!row) return res.status(404).json({ error: "Not found" });
      res.json(row);
    } catch (error: any) {
      console.error("Mark contact submission read error:", error);
      res.status(500).json({ error: "Failed to update contact submission" });
    }
  });

  // Admin: list admissions applications
  app.get("/api/admin/admissions", authenticate, requirePermission('tab_inquiries'), async (_req: Request, res: Response) => {
    try {
      const rows = await db.select().from(admissionsApplications).orderBy(desc(admissionsApplications.createdAt));
      res.json(rows);
    } catch (error: any) {
      console.error("List admissions applications error:", error);
      res.status(500).json({ error: "Failed to fetch admissions applications" });
    }
  });

  // Admin: mark admissions application as read/unread
  app.patch("/api/admin/admissions/:id/read", authenticate, requirePermission('tab_inquiries'), async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const isRead = req.body?.isRead === false ? false : true;
      const [row] = await db.update(admissionsApplications)
        .set({ isRead })
        .where(eq(admissionsApplications.id, id))
        .returning();
      if (!row) return res.status(404).json({ error: "Not found" });
      res.json(row);
    } catch (error: any) {
      console.error("Mark admissions application read error:", error);
      res.status(500).json({ error: "Failed to update admissions application" });
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
