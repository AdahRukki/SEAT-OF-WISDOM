import { sql } from 'drizzle-orm';
import {
  pgTable,
  bigserial,
  varchar,
  timestamp,
  text,
  integer,
  decimal,
  boolean,
  uuid,
  jsonb,
  unique
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { relations } from "drizzle-orm";
import { lagosPaymentDateKey } from "./payment-input";

// Settings table (for global academy configuration)
export const settings = pgTable("settings", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  key: varchar("key", { length: 100 }).notNull().unique(),
  value: text("value"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Academic sessions and terms
export const academicSessions = pgTable("academic_sessions", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionYear: varchar("session_year", { length: 20 }).notNull().unique(), // e.g., "2024/2025"
  isActive: boolean("is_active").default(false),
  startDate: timestamp("start_date"),
  endDate: timestamp("end_date"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const academicTerms = pgTable("academic_terms", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  termName: varchar("term_name", { length: 20 }).notNull(), // "First Term", "Second Term", "Third Term"
  sessionId: uuid("session_id").notNull().references(() => academicSessions.id, { onDelete: "cascade" }),
  isActive: boolean("is_active").default(false),
  startDate: timestamp("start_date"),
  endDate: timestamp("end_date"),
  resumptionDate: timestamp("resumption_date"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Schools table (for multiple branches)
export const schools = pgTable("schools", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 200 }).notNull(),
  address: text("address"),
  phone: varchar("phone", { length: 20 }),
  email: varchar("email", { length: 255 }),
  logoUrl: varchar("logo_url", { length: 500 }),
  principalSignature: text("principal_signature"), // URL to principal's signature image
  sortOrder: integer("sort_order").default(1), // Ensures consistent ordering
  currentTerm: varchar("current_term", { length: 50 }), // Per-school active term
  currentSession: varchar("current_session", { length: 20 }), // Per-school active session
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Classes table
export const classes = pgTable("classes", {
  id: varchar("id", { length: 50 }).primaryKey(), // Human-readable ID like "SCH1-JSS1"
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
  schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }),
  sortOrder: integer("sort_order").default(0), // Admin-defined academic order (1 = lowest class)
  ignoreAttendance: boolean("ignore_attendance").default(false), // Skip attendance section on report cards
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Subjects table
export const subjects = pgTable("subjects", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 100 }).notNull(),
  code: varchar("code", { length: 10 }).notNull().unique(),
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Class-Subject mapping table
export const classSubjects = pgTable("class_subjects", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  classId: varchar("class_id", { length: 50 }).notNull().references(() => classes.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "cascade" }),
  customName: text("custom_name"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Per-session subject classification. Unlike class_subjects.is_optional, changes
// for one session never rewrite the optional/mandatory rules of past sessions.
// No row means mandatory, so existing subjects require no migration/backfill.
export const classSubjectSessionSettings = pgTable("class_subject_session_settings", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  classId: varchar("class_id", { length: 50 }).notNull().references(() => classes.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "cascade" }),
  session: varchar("session", { length: 20 }).notNull(),
  isOptional: boolean("is_optional").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Users table (for admins, sub-admins, and students)
export const users = pgTable("users", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  email: varchar("email", { length: 255 }).notNull().unique(),
  password: varchar("password", { length: 255 }).notNull(),
  firstName: varchar("first_name", { length: 100 }).notNull(),
  lastName: varchar("last_name", { length: 100 }).notNull(),
  middleName: varchar("middle_name", { length: 100 }),
  role: varchar("role", { length: 20 }).notNull().default("student"), // admin, sub-admin, student
  schoolId: uuid("school_id").references(() => schools.id), // sub-admins, teachers and students are tied to schools
  assignedClassId: varchar("assigned_class_id", { length: 50 }).references(() => classes.id), // legacy primary class
  assignedClassIds: text("assigned_class_ids").array(), // null falls back to legacy assignment
  isActive: boolean("is_active").default(true),
  passwordUpdatedAt: timestamp("password_updated_at").defaultNow(), // For session invalidation after password changes
  // Per-sub-admin tab/feature permission toggles. NULL means "use legacy default permissions"
  // (Students, Scores, Grading, Finance tabs on; everything else off). Ignored for role 'admin'.
  permissions: text("permissions").array(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Password reset tokens table
export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: varchar("token_hash", { length: 255 }).notNull(), // Hashed reset token
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"), // null if unused, timestamp when used
  createdIp: varchar("created_ip", { length: 45 }), // Optional: IP address for audit
  createdAt: timestamp("created_at").defaultNow(),
});



// Students table (extends users with student-specific info)
export const students = pgTable("students", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  classId: varchar("class_id", { length: 50 }).notNull().references(() => classes.id),
  studentId: varchar("student_id", { length: 50 }).notNull().unique(), // e.g., "SOWA/1001"
  dateOfBirth: timestamp("date_of_birth"),
  age: integer("age"), // Student's age
  gender: varchar("gender", { length: 10 }), // Male, Female, Other
  profileImage: text("profile_image"), // URL or path to profile image
  parentWhatsapp: varchar("parent_whatsapp", { length: 20 }).notNull(), // WhatsApp number for parents (required)
  address: text("address"),
  status: varchar("status", { length: 20 }).default("active"), // active, graduated
  statusSession: varchar("status_session", { length: 20 }), // Session when graduated/withdrawn (e.g. "2025/2026")
  statusTerm: varchar("status_term", { length: 50 }), // Term when graduated/withdrawn (e.g. "Third Term")
  discount: decimal("discount", { precision: 10, scale: 2 }).default("0"), // Fixed tuition discount applied every term (Tuition only)
  // 'new' = newly admitted (eligible for new-student tuition rate); auto-flipped to 'returning'
  // after first payment is confirmed. Existing students default to 'returning'.
  studentType: varchar("student_type", { length: 20 }).default("returning"), // 'new' | 'returning'
  // Records which term/session triggered the new→returning flip so that the
  // current term's tuition resolution can still use 'new' even after the flip.
  studentTypeFlippedTerm: varchar("student_type_flipped_term", { length: 50 }),
  studentTypeFlippedSession: varchar("student_type_flipped_session", { length: 20 }),
  clientRequestId: text("client_request_id"), // Idempotency key from client; partial unique index where not null
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Assessments table (First CA, Second CA, Exam)
// Historical facts deliberately have no cascading foreign keys. See the explicit
// Phase 1 SQL migration for append-only guards and student lifecycle triggers.
export const studentStatusEvents = pgTable("student_status_events", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  sequence: bigserial("sequence", { mode: "number" }).notNull().unique(),
  studentId: uuid("student_id").notNull(),
  studentNumber: varchar("student_number", { length: 50 }).notNull(),
  studentName: text("student_name").notNull(),
  schoolId: uuid("school_id"),
  schoolName: text("school_name"),
  classId: varchar("class_id", { length: 50 }),
  className: text("class_name"),
  eventType: varchar("event_type", { length: 30 }).notNull(),
  admissionCategory: varchar("admission_category", { length: 20 }),
  occurredAt: timestamp("occurred_at"),
  term: varchar("term", { length: 50 }),
  session: varchar("session", { length: 20 }),
  dateVerified: boolean("date_verified").notNull().default(false),
  periodVerified: boolean("period_verified").notNull().default(false),
  classVerified: boolean("class_verified").notNull().default(false),
  reason: text("reason"),
  actorId: uuid("actor_id"),
  actorRole: varchar("actor_role", { length: 30 }),
  requestId: text("request_id"),
  source: varchar("source", { length: 30 }).notNull(),
  previousData: jsonb("previous_data"),
  newData: jsonb("new_data").notNull(),
  recordedAt: timestamp("recorded_at").notNull().defaultNow(),
});

export const studentHistoryCommands = pgTable("student_history_commands", {
  actorId: uuid("actor_id").notNull(),
  requestId: text("request_id").notNull(),
  command: jsonb("command").notNull(),
  recordedAt: timestamp("recorded_at").notNull().defaultNow(),
}, table => [unique().on(table.actorId, table.requestId)]);

export type PopulationSnapshotStudent = {
  studentId: string; studentNumber: string; studentName: string;
  classId: string | null; className: string | null;
  historicalClassVerified: boolean;
  status: string | null; accountActive: boolean | null;
  studentType?: string | null; discount?: string | number | null;
};
export const studentPopulationSnapshots = pgTable("student_population_snapshots", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: uuid("school_id").notNull(),
  schoolName: text("school_name").notNull(),
  term: varchar("term", { length: 50 }).notNull(),
  session: varchar("session", { length: 20 }).notNull(),
  snapshotKind: varchar("snapshot_kind", { length: 20 }).notNull(),
  capturedAt: timestamp("captured_at").notNull().defaultNow(),
  capturedBy: uuid("captured_by"),
  coverage: varchar("coverage", { length: 30 }).notNull().default("point_in_time"),
  students: jsonb("students").$type<PopulationSnapshotStudent[]>().notNull(),
}, table => [unique().on(table.schoolId, table.session, table.term, table.snapshotKind)]);
export type StudentStatusEvent = typeof studentStatusEvents.$inferSelect;
export type StudentPopulationSnapshot = typeof studentPopulationSnapshots.$inferSelect;

export const assessments = pgTable("assessments", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "cascade" }),
  classId: varchar("class_id", { length: 50 }).notNull().references(() => classes.id, { onDelete: "cascade" }),
  term: varchar("term", { length: 20 }).notNull(), // "First Term", "Second Term", "Third Term"
  session: varchar("session", { length: 20 }).notNull(), // "2024/2025"
  firstCA: integer("first_ca").default(0),
  secondCA: integer("second_ca").default(0),
  exam: integer("exam").default(0),
  confirmedZeroMask: integer("confirmed_zero_mask"), // explicitly entered zero marks; legacy zeros are ambiguous
  total: integer("total").default(0),
  grade: varchar("grade", { length: 2 }),
  remark: text("remark"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Explicit subject choices for senior students. One registration per student/class/session.
// A missing registration means the subject choice has not yet been confirmed; it
// must never be interpreted as a student taking every subject in the class.
export const studentSubjectRegistrations = pgTable("student_subject_registrations", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  classId: varchar("class_id", { length: 50 }).notNull().references(() => classes.id, { onDelete: "cascade" }),
  session: varchar("session", { length: 20 }).notNull(),
  // Stores only selected OPTIONAL subjects; mandatory subjects come from class_subjects.
  subjectIds: jsonb("subject_ids").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  updatedBy: uuid("updated_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Selected class-teacher and principal remarks for one student/class/term/session.
// Stored by stable comment ID; the issued report snapshot freezes the full text.
export const studentReportComments = pgTable("student_report_comments", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  classId: varchar("class_id", { length: 50 }).notNull().references(() => classes.id, { onDelete: "cascade" }),
  term: varchar("term", { length: 20 }).notNull(),
  session: varchar("session", { length: 20 }).notNull(),
  teacherCommentId: varchar("teacher_comment_id", { length: 20 }),
  principalCommentId: varchar("principal_comment_id", { length: 20 }),
  teacherUpdatedBy: uuid("teacher_updated_by").references(() => users.id),
  principalUpdatedBy: uuid("principal_updated_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Published Scores table (tracks when scores are published for students to view)
export const publishedScores = pgTable("published_scores", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  classId: varchar("class_id", { length: 50 }).notNull().references(() => classes.id, { onDelete: "cascade" }),
  term: varchar("term", { length: 20 }).notNull(), // "First Term", "Second Term", "Third Term"
  session: varchar("session", { length: 20 }).notNull(), // "2024/2025"
  publishedBy: uuid("published_by").notNull().references(() => users.id),
  publishedAt: timestamp("published_at").defaultNow(),
  nextTermResumes: timestamp("next_term_resumes"), // Date when next term starts - required for report cards
});

// Attendance table (total attendance scores per student per term/session)
export const attendance = pgTable("attendance", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  classId: varchar("class_id", { length: 50 }).notNull().references(() => classes.id, { onDelete: "cascade" }),
  term: varchar("term", { length: 20 }).notNull(), // "First Term", "Second Term", "Third Term"
  session: varchar("session", { length: 20 }).notNull(), // "2024/2025"
  totalDays: integer("total_days").notNull().default(0), // Total school days in term
  presentDays: integer("present_days").notNull().default(0), // Days student was present
  absentDays: integer("absent_days").notNull().default(0), // Days student was absent
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Report card templates
export const reportCardTemplates = pgTable("report_card_templates", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 100 }).notNull(),
  schoolName: varchar("school_name", { length: 255 }),
  schoolLogo: text("school_logo"),
  schoolAddress: text("school_address"),
  headerConfig: jsonb("header_config"),
  gradesConfig: jsonb("grades_config"),
  footerConfig: jsonb("footer_config"),
  isDefault: boolean("is_default").default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Non-Academic Ratings table (for behavioral assessments)
export const nonAcademicRatings = pgTable("non_academic_ratings", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  classId: varchar("class_id", { length: 50 }).notNull().references(() => classes.id, { onDelete: "cascade" }),
  term: varchar("term", { length: 20 }).notNull(),
  session: varchar("session", { length: 20 }).notNull(),
  attendancePunctuality: integer("attendance_punctuality").default(3), // 1-5 scale
  neatnessOrganization: integer("neatness_organization").default(3), // 1-5 scale
  respectPoliteness: integer("respect_politeness").default(3), // 1-5 scale
  participationTeamwork: integer("participation_teamwork").default(3), // 1-5 scale
  responsibility: integer("responsibility").default(3), // 1-5 scale
  ratedBy: uuid("rated_by").references(() => users.id), // Teacher who gave the rating
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Academic Calendar Events table
export const calendarEvents = pgTable("calendar_events", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  title: varchar("title", { length: 200 }).notNull(),
  description: text("description"),
  eventDate: timestamp("event_date").notNull(),
  eventType: varchar("event_type", { length: 50 }).notNull(), // term_start, term_end, exam, holiday, etc.
  schoolId: uuid("school_id").references(() => schools.id), // null means all schools
  isSystemWide: boolean("is_system_wide").default(false), // true for events affecting all branches
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// No override means that the original published + issued rule applies.
export const studentReportAccess = pgTable("student_report_access", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  classId: varchar("class_id", { length: 50 }).notNull().references(() => classes.id, { onDelete: "cascade" }),
  term: varchar("term", { length: 20 }).notNull(),
  session: varchar("session", { length: 20 }).notNull(),
  mode: varchar("mode", { length: 10 }).notNull().$type<"online" | "issued" | "hidden">(),
  changedBy: uuid("changed_by").references(() => users.id, { onDelete: "set null" }),
  changedAt: timestamp("changed_at").notNull().defaultNow(),
}, table => [unique().on(table.studentId, table.classId, table.term, table.session)]);

// Generated Report Cards table
export const generatedReportCards = pgTable("generated_report_cards", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  classId: varchar("class_id", { length: 50 }).notNull().references(() => classes.id, { onDelete: "cascade" }),
  term: varchar("term", { length: 50 }).notNull(),
  session: varchar("session", { length: 20 }).notNull(),
  studentName: varchar("student_name", { length: 200 }).notNull(),
  className: varchar("class_name", { length: 100 }).notNull(),
  totalScore: decimal("total_score", { precision: 8, scale: 2 }),
  averageScore: decimal("average_score", { precision: 5, scale: 2 }),
  attendancePercentage: decimal("attendance_percentage", { precision: 5, scale: 2 }),
  attendanceDays: varchar("attendance_days", { length: 20 }), // e.g., "85 out of 90 days"
  nextTermResume: timestamp("next_term_resume"), // Next term resumption date
  generatedBy: uuid("generated_by").notNull().references(() => users.id),
  generatedAt: timestamp("generated_at").defaultNow(),
  isCurrent: boolean("is_current").notNull().default(false),
});

// Immutable official report versions. The snapshot contains the complete
// display-ready report (scores, comments, attendance, behavior, subject stats,
// branding) as issued. Changing live assessments never changes prior versions.
export const reportCardVersions = pgTable("report_card_versions", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  reportCardId: uuid("report_card_id").notNull().references(() => generatedReportCards.id),
  version: integer("version").notNull(),
  isCurrent: boolean("is_current").notNull().default(true),
  reason: text("reason").notNull(),
  snapshot: jsonb("snapshot").notNull().$type<Record<string, unknown>>(),
  issuedBy: uuid("issued_by").notNull().references(() => users.id),
  issuedAt: timestamp("issued_at").defaultNow().notNull(),
});

// Promotion records — audit trail + idempotency guard for third-term promotions.
// One row per promoted/graduated student. A bulk promotion for a school+session
// may only happen once; individual promotions (e.g. previously-skipped students)
// are always allowed and recorded with isBulk=false.
export const promotionRecords = pgTable("promotion_records", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
  session: varchar("session", { length: 20 }).notNull(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  fromClassId: varchar("from_class_id", { length: 50 }).notNull(),
  toClassId: varchar("to_class_id", { length: 50 }).notNull(), // class id or 'graduated'
  isBulk: boolean("is_bulk").notNull().default(true),
  promotedBy: uuid("promoted_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
});

// Fee Types table (different types of fees like tuition, books, etc.)
export const feeTypes = pgTable("fee_types", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
  category: varchar("category", { length: 50 }).notNull(),
  schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  isTuition: boolean("is_tuition").default(false),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const tuitionClassAmounts = pgTable("tuition_class_amounts", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  feeTypeId: uuid("fee_type_id").notNull().references(() => feeTypes.id, { onDelete: "cascade" }),
  classId: varchar("class_id", { length: 50 }).notNull().references(() => classes.id, { onDelete: "cascade" }),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  term: varchar("term", { length: 30 }),
  session: varchar("session", { length: 20 }),
  // NULL = applies to all student types (legacy / universal rate).
  // 'new' | 'returning' = type-specific rate that overrides the universal row.
  studentType: varchar("student_type", { length: 20 }),
  createdAt: timestamp("created_at").defaultNow(),
});

// Allowed values for students.student_type
export const STUDENT_TYPES = ['new', 'returning'] as const;
export type StudentType = typeof STUDENT_TYPES[number];

// Student Name Change Requests table (sub-admin→Main Admin approval workflow)
// When a sub-admin edits a student's first/last/middle name the change is NOT
// applied immediately; instead a pending request is created here for review.
// Main Admins who edit a name bypass this table entirely.
export const studentNameChangeRequests = pgTable("student_name_change_requests", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  schoolId: uuid("school_id").references(() => schools.id),
  requestedBy: uuid("requested_by").notNull().references(() => users.id),
  oldFirstName: varchar("old_first_name", { length: 100 }).notNull(),
  oldLastName: varchar("old_last_name", { length: 100 }).notNull(),
  oldMiddleName: varchar("old_middle_name", { length: 100 }),
  newFirstName: varchar("new_first_name", { length: 100 }).notNull(),
  newLastName: varchar("new_last_name", { length: 100 }).notNull(),
  newMiddleName: varchar("new_middle_name", { length: 100 }),
  // 'pending' = awaiting Main Admin review; 'approved' = applied; 'rejected' = discarded
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  reviewedBy: uuid("reviewed_by").references(() => users.id),
  reviewerNotes: text("reviewer_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  reviewedAt: timestamp("reviewed_at"),
});

// Student Fees table (records fees assigned to students)
export const studentFees = pgTable("student_fees", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  feeTypeId: uuid("fee_type_id").notNull().references(() => feeTypes.id, { onDelete: "cascade" }),
  term: varchar("term", { length: 20 }).notNull(),
  session: varchar("session", { length: 20 }).notNull(),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  dueDate: timestamp("due_date"),
  status: varchar("status", { length: 20 }).default("pending"), // pending, paid, overdue, waived
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Payments table (records when students make payments)
export const payments = pgTable("payments", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  studentFeeId: uuid("student_fee_id").notNull().references(() => studentFees.id, { onDelete: "cascade" }),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
  paymentMethod: varchar("payment_method", { length: 50 }).default("cash"), // cash, bank_transfer, cheque, card
  reference: varchar("reference", { length: 100 }), // receipt number or transaction reference
  paymentDate: timestamp("payment_date").defaultNow(),
  recordedBy: uuid("recorded_by").references(() => users.id),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

// News table (public news articles)
export const news = pgTable("news", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  title: varchar("title", { length: 200 }).notNull(),
  content: text("content").notNull(),
  imageUrl: text("image_url"), // Optional image for the news article
  tag: varchar("tag", { length: 50 }), // Events, Announcements, Academic, etc.
  publishedAt: timestamp("published_at").defaultNow(),
  authorId: uuid("author_id").notNull().references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Notifications table (admin-to-student messages)
export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), // Student who receives this
  message: text("message").notNull(),
  isRead: boolean("is_read").default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

// Contact Form Submissions table (public website inquiries)
export const contactSubmissions = pgTable("contact_submissions", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  fullName: varchar("full_name", { length: 200 }).notNull(),
  email: varchar("email", { length: 255 }).notNull(),
  phone: varchar("phone", { length: 20 }),
  inquiryType: varchar("inquiry_type", { length: 50 }).notNull(),
  message: text("message").notNull(),
  preferredContact: varchar("preferred_contact", { length: 20 }),
  isRead: boolean("is_read").default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

// Admissions Applications table (public website applications)
export const admissionsApplications = pgTable("admissions_applications", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  studentName: varchar("student_name", { length: 200 }).notNull(),
  dateOfBirth: varchar("date_of_birth", { length: 20 }).notNull(),
  gender: varchar("gender", { length: 20 }).notNull(),
  level: varchar("level", { length: 30 }).notNull(),
  preferredBranch: varchar("preferred_branch", { length: 50 }).notNull(),
  previousSchool: varchar("previous_school", { length: 200 }),
  parentName: varchar("parent_name", { length: 200 }).notNull(),
  parentPhone: varchar("parent_phone", { length: 30 }).notNull(),
  parentEmail: varchar("parent_email", { length: 255 }),
  homeAddress: text("home_address").notNull(),
  specialNeeds: text("special_needs"),
  isRead: boolean("is_read").default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

// Teacher Applications table (public careers page submissions)
export const teacherApplications = pgTable("teacher_applications", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  // Personal information
  fullName: varchar("full_name", { length: 200 }).notNull(),
  phone: varchar("phone", { length: 30 }).notNull(),
  homeAddress: text("home_address"),
  // Position details
  position: varchar("position", { length: 50 }).notNull(), // Nursery, Primary, JSS, SS
  preferredBranch: varchar("preferred_branch", { length: 200 }).notNull(),
  subjects: jsonb("subjects").$type<string[]>().default([]), // selected subject checkboxes (JSS/SS only)
  otherSubject: varchar("other_subject", { length: 200 }),
  // Qualifications
  highestQualification: varchar("highest_qualification", { length: 50 }).notNull(),
  cvPath: text("cv_path"), // object storage path, not raw file
  isRead: boolean("is_read").default(false),
  // Hiring workflow
  status: varchar("status", { length: 30 }).notNull().default("New"), // New, Under Review, Shortlisted, Interviewed, Hired, Rejected
  adminNotes: text("admin_notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const TEACHER_APPLICATION_STATUSES = ["New", "Under Review", "Shortlisted", "Interviewed", "Hired", "Rejected"] as const;

// ============================================
// PAYMENT TRACKING & RECONCILIATION SYSTEM
// ============================================

// Bank Statements table (uploaded statement files)
export const bankStatements = pgTable("bank_statements", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  fileName: varchar("file_name", { length: 255 }).notNull(),
  fileType: varchar("file_type", { length: 20 }).notNull(), // pdf, csv, excel
  bankFormat: varchar("bank_format", { length: 20 }), // moniepoint, zenith, access, fidelity, generic
  uploadedBy: uuid("uploaded_by").notNull().references(() => users.id),
  schoolId: uuid("school_id").references(() => schools.id),
  dateRangeStart: timestamp("date_range_start"),
  dateRangeEnd: timestamp("date_range_end"),
  totalTransactions: integer("total_transactions").default(0),
  newTransactions: integer("new_transactions").default(0),
  duplicatesSkipped: integer("duplicates_skipped").default(0),
  processedAt: timestamp("processed_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Bank Transactions table (individual transactions from statements)
export const bankTransactions = pgTable("bank_transactions", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  statementId: uuid("statement_id").references(() => bankStatements.id, { onDelete: "set null" }),
  schoolId: uuid("school_id").references(() => schools.id),
  transactionDate: timestamp("transaction_date").notNull(),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  transactionType: varchar("transaction_type", { length: 10 }).notNull().default("credit"), // credit, debit
  rawDescription: text("raw_description").notNull(), // Original bank description (never modified)
  normalizedDescription: text("normalized_description"), // Cleaned for matching
  reference: varchar("reference", { length: 255 }), // Bank reference code
  fingerprint: varchar("fingerprint", { length: 64 }).notNull().unique(), // Hash for duplicate detection
  status: varchar("status", { length: 30 }).notNull().default("unmatched"), // unmatched, suggested, confirmed, partially_reconciled
  classification: varchar("classification", { length: 30 }).default("unknown"), // named, code_only, unknown
  matchConfidence: integer("match_confidence").default(0), // 0-100
  // Task #128: similar-but-not-identical duplicate flagging.
  // possibleDuplicate is set TRUE at insert time when a same-school, same-day,
  // same-amount, same-normalized-depositor credit already exists. The flag
  // PERSISTS through allocate/confirm so admins always see the warning.
  // duplicateOfTransactionId points to the OLDER transaction it most likely
  // duplicates (informational; not a hard FK so deleting the original never
  // cascades and never blocks).
  possibleDuplicate: boolean("possible_duplicate").default(false).notNull(),
  duplicateOfTransactionId: uuid("duplicate_of_transaction_id"),
  // SMS ingestion: distinguishes a row that arrived via a live bank-alert SMS
  // (forwarded automatically from the school phone) from one parsed out of an
  // uploaded PDF/Excel statement. "statement" (default) | "sms".
  source: varchar("source", { length: 20 }).notNull().default("statement"),
  smsSender: varchar("sms_sender", { length: 100 }), // SMS sender id (e.g. "Zenith")
  smsAccount: varchar("sms_account", { length: 50 }), // Masked account from the SMS (routing key; kept for re-routing)
  smsReceivedAt: timestamp("sms_received_at"), // When the phone received the SMS
  // Email bank-alert ingestion ("email" source rows only).
  emailFrom: varchar("email_from", { length: 255 }), // Sender email address
  emailSubject: varchar("email_subject", { length: 500 }), // Email subject line
  emailReceivedAt: timestamp("email_received_at"), // When the inbox received the email
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// School Bank Accounts table (maps a masked account number to a school so a
// bank-alert SMS forwarded from one phone can be routed to the right school).
export const schoolBankAccounts = pgTable("school_bank_accounts", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
  bankName: varchar("bank_name", { length: 50 }).notNull(), // Zenith, Access, Fidelity, etc.
  maskedAccountNumber: varchar("masked_account_number", { length: 50 }).notNull().unique(), // e.g. 238****209, **0025
  accountLabel: varchar("account_label", { length: 100 }), // free text, e.g. "Tuition"
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

// Email Ingest State table — durable IMAP UID cursor for the email
// bank-alert poller (server/email-ingest.ts). One row per monitored mailbox.
//
// Replaces relying on Gmail's shared \Seen flag as the "what's new" signal:
// if a human ever opens/reads an alert email in the monitored inbox before
// the poller processes it, \Seen-based tracking would silently and
// permanently lose that message. Tracking our own UID cursor instead makes
// ingestion independent of what any other client does to the mailbox.
//
// uidValidity: IMAP's mailbox-identity token. If it changes (e.g. the
// mailbox was recreated), lastProcessedUid from the old validity is
// meaningless and must be reset rather than reused.
export const emailIngestState = pgTable("email_ingest_state", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  mailbox: varchar("mailbox", { length: 255 }).notNull().unique(), // monitored email address
  uidValidity: varchar("uid_validity", { length: 50 }).notNull(), // IMAP UIDVALIDITY, stored as string (can exceed int32)
  lastProcessedUid: integer("last_processed_uid").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Email Review Queue table — one row per email the ingest listener has ever
// seen in the monitored mailbox, persisted regardless of outcome.
//
// Design intent: the code no longer gets to silently decide a message "isn't
// a transaction" and make it disappear. Every message the listener reads
// lands here; a human decides what happens next. `verified` (DKIM/ARC) and
// `likelyTransaction` (a soft "credit" keyword hit) are informational labels
// for sorting/highlighting only — neither one hides a row or blocks it from
// being reviewed.
//
// outcome:
//   'auto_ingested' — verified + parsed + not a duplicate; a bank_transactions
//                      row was created automatically (reviewStatus 'approved').
//   'duplicate'      — parsed fine but this transaction is already recorded
//                      (reviewStatus 'dismissed' automatically — nothing to do).
//   'unverified'     — parsed fine, full detail available, but DKIM/ARC didn't
//                      pass — needs a human Approve/Dismiss decision.
//   'unparsed'       — didn't match a known bank-alert format (or DKIM failed
//                      and the body couldn't be read) — needs a human look;
//                      no pre-filled detail, so Approve isn't offered.
//   'error'          — transient failure (DB/lookup); the ingest listener
//                      will retry this UID automatically on the next pass.
//
// reviewStatus: 'open' (needs attention) | 'approved' | 'dismissed'.
//
// Upserted on (mailbox, uid): a retried message updates its existing row in
// place rather than creating duplicates as the same UID is reprocessed.
export const emailReviewQueue = pgTable("email_review_queue", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  mailbox: varchar("mailbox", { length: 255 }).notNull(),
  uid: integer("uid").notNull(),
  fromAddress: varchar("from_address", { length: 255 }),
  subject: varchar("subject", { length: 500 }),
  detectedBank: varchar("detected_bank", { length: 100 }),
  receivedAt: timestamp("received_at"),
  verified: boolean("verified").notNull().default(false), // DKIM/ARC passed
  likelyTransaction: boolean("likely_transaction").notNull().default(false), // "credit" keyword hit — label only
  parseOk: boolean("parse_ok").notNull().default(false), // full detail below is trustworthy / Approve is offered
  amount: decimal("amount", { precision: 12, scale: 2 }),
  maskedAccount: varchar("masked_account", { length: 50 }),
  // Resolved via the same school_bank_accounts masked-account lookup used at
  // auto-ingest/approval time — a best-effort *preview* of routing, computed
  // as soon as a masked account is parsed (regardless of verified/outcome),
  // so a pending row shows its destination school before it's ever approved.
  // Null when unparsed (no masked account to look up) or unmapped (shown as
  // "Unrouted" in the UI, same as an unrouted bank_transactions row).
  schoolId: uuid("school_id").references(() => schools.id),
  transactionDate: varchar("transaction_date", { length: 20 }), // DD/MM/YYYY, as parsed from the alert
  rawDescription: text("raw_description"),
  reference: varchar("reference", { length: 255 }),
  balanceKey: varchar("balance_key", { length: 100 }),
  fingerprint: varchar("fingerprint", { length: 64 }), // only when parseOk — reused if the item is later approved
  bodySnippet: text("body_snippet"), // extracted plain-text body, for the detail popup
  outcome: varchar("outcome", { length: 20 }).notNull(),
  reason: text("reason").notNull(),
  linkedTransactionId: uuid("linked_transaction_id").references(() => bankTransactions.id, { onDelete: "set null" }),
  reviewStatus: varchar("review_status", { length: 20 }).notNull().default("open"),
  reviewedAt: timestamp("reviewed_at"),
  reviewedBy: uuid("reviewed_by").references(() => users.id),
  processedAt: timestamp("processed_at").defaultNow(),
}, (table) => ({
  mailboxUidUnique: unique("email_review_queue_mailbox_uid_unique").on(table.mailbox, table.uid),
}));

// Fee Payment Records table (payments recorded by bursar/admin)
export const feePaymentRecords = pgTable("fee_payment_records", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  studentId: uuid("student_id").references(() => students.id, { onDelete: "cascade" }),
  schoolId: uuid("school_id").references(() => schools.id),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  paymentMethod: varchar("payment_method", { length: 30 }).notNull(), // transfer, pos, cash
  paymentDate: timestamp("payment_date").notNull(),
  reference: varchar("reference", { length: 255 }), // Optional POS slip code, etc.
  term: varchar("term", { length: 30 }),
  session: varchar("session", { length: 20 }),
  status: varchar("status", { length: 30 }).notNull().default("recorded"), // recorded, confirmed, reversed
  purpose: varchar("purpose", { length: 100 }), // e.g. Tuition Fee, Uniform, Books, Excursion, etc.
  depositorName: varchar("depositor_name", { length: 150 }), // Name of person who made the deposit
  notes: text("notes"),
  recordedBy: uuid("recorded_by").notNull().references(() => users.id),
  confirmedBy: uuid("confirmed_by").references(() => users.id),
  confirmedAt: timestamp("confirmed_at"),
  reversedBy: uuid("reversed_by").references(() => users.id),
  reversedAt: timestamp("reversed_at"),
  reversalReason: text("reversal_reason"),
  clientRequestId: text("client_request_id"), // Idempotency key from client; partial unique index where not null
  // Task #128: similar-but-not-identical duplicate flagging.
  // Set TRUE at record-time when same student + amount + calendar day already
  // has a non-reversed payment. Persists past confirmation. Pointer is the
  // OLDER payment it most likely duplicates (informational, no hard FK).
  possibleDuplicate: boolean("possible_duplicate").default(false).notNull(),
  duplicateOfPaymentId: uuid("duplicate_of_payment_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Payment Allocations table (links payments to bank transactions)
export const paymentAllocations = pgTable("payment_allocations", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  paymentRecordId: uuid("payment_record_id").notNull().references(() => feePaymentRecords.id, { onDelete: "cascade" }),
  bankTransactionId: uuid("bank_transaction_id").notNull().references(() => bankTransactions.id, { onDelete: "cascade" }),
  allocatedAmount: decimal("allocated_amount", { precision: 12, scale: 2 }).notNull(),
  allocatedBy: uuid("allocated_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
});

// Fee Payment Student Splits table (for multi-student payment splitting)
export const feePaymentStudentSplits = pgTable("fee_payment_student_splits", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  paymentRecordId: uuid("payment_record_id").notNull().references(() => feePaymentRecords.id, { onDelete: "cascade" }),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  purpose: varchar("purpose", { length: 100 }), // Null preserves the parent purpose for older splits.
  createdAt: timestamp("created_at").defaultNow(),
});

// Permanent receipt identity and immutable details for a student's payment share.
export const paymentStudentReceipts = pgTable("payment_student_receipts", {
  id: bigserial("id", { mode: "bigint" }).primaryKey(),
  paymentRecordId: uuid("payment_record_id").notNull().references(() => feePaymentRecords.id),
  studentId: uuid("student_id").notNull().references(() => students.id),
  schoolId: uuid("school_id").notNull().references(() => schools.id),
  snapshot: jsonb("snapshot").notNull(),
  issuedBy: uuid("issued_by").notNull().references(() => users.id),
  issuedAt: timestamp("issued_at").notNull().defaultNow(),
}, table => [unique().on(table.paymentRecordId, table.studentId)]);

// Payment Pattern History table (for smart matching)
export const paymentPatternHistory = pgTable("payment_pattern_history", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  descriptionPattern: text("description_pattern").notNull(), // Pattern that matched this student
  amount: decimal("amount", { precision: 12, scale: 2 }),
  paymentMethod: varchar("payment_method", { length: 30 }),
  matchCount: integer("match_count").default(1), // How many times this pattern was confirmed
  lastConfirmedAt: timestamp("last_confirmed_at").defaultNow(),
  createdAt: timestamp("created_at").defaultNow(),
});

// Task #128: remembers admin "Not a duplicate" decisions so a later re-scan
// of an old statement does not re-flag a pair the admin already cleared.
// `entityAId` and `entityBId` are stored canonical (a < b lexicographically)
// to make the unique index symmetric.
export const clearedDuplicatePairs = pgTable("cleared_duplicate_pairs", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  kind: varchar("kind", { length: 20 }).notNull(), // 'transaction' | 'payment'
  entityAId: uuid("entity_a_id").notNull(),
  entityBId: uuid("entity_b_id").notNull(),
  clearedBy: uuid("cleared_by").references(() => users.id),
  clearedAt: timestamp("cleared_at").defaultNow(),
});

// Activity/Audit Logs table (Task #215: generalised from payment-only auditing
// to a full activity log covering scores, students, users, terms, report cards,
// payments and bank statements). The table name is kept as payment_audit_logs
// so no existing data is lost — all legacy payment entries appear in the same
// unified Activity Log view.
export const paymentAuditLogs = pgTable("payment_audit_logs", {
  id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
  action: varchar("action", { length: 50 }).notNull(), // e.g. record_payment, update_scores, withdraw_student, advance_term
  entityType: varchar("entity_type", { length: 50 }).notNull(), // payment_record, bank_transaction, bank_statement, allocation, assessment, student, user, term, report_card
  entityId: uuid("entity_id"), // nullable: bulk/system actions have no single entity
  // Role the actor held at the time of the action (admin/sub-admin/bursar).
  // Legacy rows are null — the viewer falls back to the user's current role.
  actorRole: varchar("actor_role", { length: 30 }),
  // Immutable snapshot of the actor's name so entries survive actor deletion.
  actorName: varchar("actor_name", { length: 200 }),
  // Nullable + ON DELETE SET NULL: audit rows must survive deletion of the actor.
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  schoolId: uuid("school_id").references(() => schools.id),
  previousData: jsonb("previous_data"), // State before change
  newData: jsonb("new_data"), // State after change
  ipAddress: varchar("ip_address", { length: 45 }),
  createdAt: timestamp("created_at").defaultNow(),
});

// Relations
export const schoolsRelations = relations(schools, ({ many }) => ({
  classes: many(classes),
  users: many(users),
}));

export const classesRelations = relations(classes, ({ one, many }) => ({
  school: one(schools, {
    fields: [classes.schoolId],
    references: [schools.id],
  }),
  students: many(students),
  subjects: many(classSubjects),
  assessments: many(assessments),
}));

export const subjectsRelations = relations(subjects, ({ many }) => ({
  classes: many(classSubjects),
  assessments: many(assessments),
}));

export const classSubjectsRelations = relations(classSubjects, ({ one }) => ({
  class: one(classes, {
    fields: [classSubjects.classId],
    references: [classes.id],
  }),
  subject: one(subjects, {
    fields: [classSubjects.subjectId],
    references: [subjects.id],
  }),
}));

export const usersRelations = relations(users, ({ one }) => ({
  school: one(schools, {
    fields: [users.schoolId],
    references: [schools.id],
  }),
  student: one(students),
}));

export const studentsRelations = relations(students, ({ one, many }) => ({
  user: one(users, {
    fields: [students.userId],
    references: [users.id],
  }),
  class: one(classes, {
    fields: [students.classId],
    references: [classes.id],
  }),
  assessments: many(assessments),
  attendance: many(attendance),
}));

export const assessmentsRelations = relations(assessments, ({ one }) => ({
  student: one(students, {
    fields: [assessments.studentId],
    references: [students.id],
  }),
  subject: one(subjects, {
    fields: [assessments.subjectId],
    references: [subjects.id],
  }),
  class: one(classes, {
    fields: [assessments.classId],
    references: [classes.id],
  }),
}));

export const attendanceRelations = relations(attendance, ({ one }) => ({
  student: one(students, {
    fields: [attendance.studentId],
    references: [students.id],
  }),
  class: one(classes, {
    fields: [attendance.classId],
    references: [classes.id],
  }),
}));

export const feeTypesRelations = relations(feeTypes, ({ one, many }) => ({
  school: one(schools, {
    fields: [feeTypes.schoolId],
    references: [schools.id],
  }),
  studentFees: many(studentFees),
}));

export const studentFeesRelations = relations(studentFees, ({ one, many }) => ({
  student: one(students, {
    fields: [studentFees.studentId],
    references: [students.id],
  }),
  feeType: one(feeTypes, {
    fields: [studentFees.feeTypeId],
    references: [feeTypes.id],
  }),
  payments: many(payments),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  student: one(students, {
    fields: [payments.studentId],
    references: [students.id],
  }),
  studentFee: one(studentFees, {
    fields: [payments.studentFeeId],
    references: [studentFees.id],
  }),
  recordedBy: one(users, {
    fields: [payments.recordedBy],
    references: [users.id],
  }),
}));

export const nonAcademicRatingsRelations = relations(nonAcademicRatings, ({ one }) => ({
  student: one(students, {
    fields: [nonAcademicRatings.studentId],
    references: [students.id],
  }),
  class: one(classes, {
    fields: [nonAcademicRatings.classId],
    references: [classes.id],
  }),
  ratedBy: one(users, {
    fields: [nonAcademicRatings.ratedBy],
    references: [users.id],
  }),
}));

export const calendarEventsRelations = relations(calendarEvents, ({ one }) => ({
  school: one(schools, {
    fields: [calendarEvents.schoolId],
    references: [schools.id],
  }),
  createdBy: one(users, {
    fields: [calendarEvents.createdBy],
    references: [users.id],
  }),
}));

export const generatedReportCardsRelations = relations(generatedReportCards, ({ one }) => ({
  student: one(students, {
    fields: [generatedReportCards.studentId],
    references: [students.id],
  }),
  class: one(classes, {
    fields: [generatedReportCards.classId],
    references: [classes.id],
  }),
  generatedBy: one(users, {
    fields: [generatedReportCards.generatedBy],
    references: [users.id],
  }),
}));

export const newsRelations = relations(news, ({ one }) => ({
  author: one(users, {
    fields: [news.authorId],
    references: [users.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, {
    fields: [notifications.userId],
    references: [users.id],
  }),
}));

// Payment Tracking Relations
export const bankStatementsRelations = relations(bankStatements, ({ one, many }) => ({
  uploadedBy: one(users, {
    fields: [bankStatements.uploadedBy],
    references: [users.id],
  }),
  school: one(schools, {
    fields: [bankStatements.schoolId],
    references: [schools.id],
  }),
  transactions: many(bankTransactions),
}));

export const bankTransactionsRelations = relations(bankTransactions, ({ one, many }) => ({
  statement: one(bankStatements, {
    fields: [bankTransactions.statementId],
    references: [bankStatements.id],
  }),
  school: one(schools, {
    fields: [bankTransactions.schoolId],
    references: [schools.id],
  }),
  allocations: many(paymentAllocations),
}));

export const feePaymentRecordsRelations = relations(feePaymentRecords, ({ one, many }) => ({
  student: one(students, {
    fields: [feePaymentRecords.studentId],
    references: [students.id],
  }),
  school: one(schools, {
    fields: [feePaymentRecords.schoolId],
    references: [schools.id],
  }),
  recordedByUser: one(users, {
    fields: [feePaymentRecords.recordedBy],
    references: [users.id],
  }),
  confirmedByUser: one(users, {
    fields: [feePaymentRecords.confirmedBy],
    references: [users.id],
  }),
  allocations: many(paymentAllocations),
  splits: many(feePaymentStudentSplits),
}));

export const feePaymentStudentSplitsRelations = relations(feePaymentStudentSplits, ({ one }) => ({
  paymentRecord: one(feePaymentRecords, {
    fields: [feePaymentStudentSplits.paymentRecordId],
    references: [feePaymentRecords.id],
  }),
  student: one(students, {
    fields: [feePaymentStudentSplits.studentId],
    references: [students.id],
  }),
}));

export const paymentAllocationsRelations = relations(paymentAllocations, ({ one }) => ({
  paymentRecord: one(feePaymentRecords, {
    fields: [paymentAllocations.paymentRecordId],
    references: [feePaymentRecords.id],
  }),
  bankTransaction: one(bankTransactions, {
    fields: [paymentAllocations.bankTransactionId],
    references: [bankTransactions.id],
  }),
  allocatedByUser: one(users, {
    fields: [paymentAllocations.allocatedBy],
    references: [users.id],
  }),
}));

export const paymentPatternHistoryRelations = relations(paymentPatternHistory, ({ one }) => ({
  student: one(students, {
    fields: [paymentPatternHistory.studentId],
    references: [students.id],
  }),
}));

export const paymentAuditLogsRelations = relations(paymentAuditLogs, ({ one }) => ({
  user: one(users, {
    fields: [paymentAuditLogs.userId],
    references: [users.id],
  }),
  school: one(schools, {
    fields: [paymentAuditLogs.schoolId],
    references: [schools.id],
  }),
}));

// Zod schemas
export const insertSchoolSchema = createInsertSchema(schools).omit({ id: true, createdAt: true, updatedAt: true });
export const insertClassSchema = createInsertSchema(classes).omit({ id: true, createdAt: true, updatedAt: true });
export const insertSubjectSchema = createInsertSchema(subjects).omit({ id: true, createdAt: true, updatedAt: true });
export const insertUserSchema = createInsertSchema(users).omit({ id: true, createdAt: true, updatedAt: true, passwordUpdatedAt: true });
export const insertPasswordResetTokenSchema = createInsertSchema(passwordResetTokens).omit({ id: true, createdAt: true });
export const insertStudentSchema = createInsertSchema(students).omit({ id: true, createdAt: true, updatedAt: true }).extend({
  studentId: z.string().optional(), // Optional - auto-generated by backend with gap-filling
  discount: z.coerce.number().min(0, "Discount cannot be negative").optional(),
});
export const insertAssessmentSchema = createInsertSchema(assessments).omit({ id: true, createdAt: true, updatedAt: true });
export const insertReportCardTemplateSchema = createInsertSchema(reportCardTemplates);
export const insertGeneratedReportCardSchema = createInsertSchema(generatedReportCards).omit({ id: true, generatedAt: true });

// Additional validation schemas
export const loginSchema = z.object({
  email: z.string().min(1, "Email or Student ID is required").refine((val) => {
    // Accept either email format or SOWA/#### student ID format (4+ digits)
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const studentIdRegex = /^SOWA\/\d{4,}$/;
    return emailRegex.test(val) || studentIdRegex.test(val);
  }, {
    message: "Please enter a valid email address or student ID (e.g., SOWA/1001)",
  }),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

export const addScoreSchema = z.object({
  studentId: z.string(),
  subjectId: z.string(),
  classId: z.string(),
  term: z.string(),
  session: z.string(),
  firstCA: z.number().min(0).max(20).optional(),
  secondCA: z.number().min(0).max(20).optional(),
  exam: z.number().min(0).max(60).optional(),
  scoreEntryVersion: z.literal(2).optional(),
});

export const insertAttendanceSchema = createInsertSchema(attendance).omit({ id: true, createdAt: true, updatedAt: true });

export const addAttendanceSchema = z.object({
  studentId: z.string(),
  classId: z.string(),
  term: z.string(),
  session: z.string(),
  totalDays: z.number().min(0, "Total days must be positive"),
  presentDays: z.number().min(0, "Present days must be positive"),
  absentDays: z.number().min(0, "Absent days must be positive"),
}).refine((data) => data.presentDays + data.absentDays === data.totalDays, {
  message: "Present days + Absent days must equal Total days",
  path: ["totalDays"],
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z.string().min(6, "New password must be at least 6 characters"),
  confirmPassword: z.string().min(1, "Please confirm your new password"),
}).refine((data) => data.newPassword === data.confirmPassword, {
  message: "New passwords don't match",
  path: ["confirmPassword"],
});

// Financial schemas
export const insertFeeTypeSchema = createInsertSchema(feeTypes).omit({ id: true, createdAt: true, updatedAt: true }).extend({
  amount: z.string()
    .min(1, "Amount is required")
    .transform((val, ctx) => {
      const numericValue = parseFloat(val.replace(/,/g, ''));
      if (isNaN(numericValue) || numericValue < 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Amount must be zero or a positive number" });
        return z.NEVER;
      }
      return numericValue.toString();
    }),
});
export const insertStudentFeeSchema = createInsertSchema(studentFees).omit({ id: true, createdAt: true, updatedAt: true });
export const insertPaymentSchema = createInsertSchema(payments).omit({ id: true, createdAt: true });

export const recordPaymentSchema = z.object({
  studentFeeId: z.string(),
  amount: z.coerce.number().positive("Amount must be positive"),
  paymentMethod: z.string().optional().default("cash"),
  reference: z.string().optional(),
  paymentDate: z.string(),
  notes: z.string().optional(),
});

export const assignFeeSchema = z.object({
  feeTypeId: z.string().min(1, "Fee type is required"),
  classId: z.string().min(1, "Class is required"),
  term: z.string().min(1, "Term is required"),
  session: z.string().min(1, "Session is required"),
  dueDate: z.string().min(1, "Due date is required"),
  notes: z.string().optional(),
});

// Non-academic rating validation
export const insertNonAcademicRatingSchema = createInsertSchema(nonAcademicRatings).omit({ id: true, createdAt: true, updatedAt: true });
export const updateNonAcademicRatingSchema = z.object({
  studentId: z.string(),
  classId: z.string(),
  term: z.string(),
  session: z.string(),
  attendancePunctuality: z.number().int().min(2).max(5),
  neatnessOrganization: z.number().int().min(2).max(5),
  respectPoliteness: z.number().int().min(2).max(5),
  participationTeamwork: z.number().int().min(2).max(5),
  responsibility: z.number().int().min(2).max(5),
});

// Calendar event validation
export const insertCalendarEventSchema = createInsertSchema(calendarEvents).omit({ id: true, createdAt: true, updatedAt: true });
export const createCalendarEventSchema = z.object({
  title: z.string().min(1, "Event title is required"),
  description: z.string().optional(),
  eventDate: z.string().min(1, "Event date is required"),
  eventType: z.string().min(1, "Event type is required"),
  schoolId: z.string().optional(), // Optional - null means all schools
  isSystemWide: z.boolean().default(false),
});

// News validation
export const insertNewsSchema = createInsertSchema(news).omit({ id: true, createdAt: true, updatedAt: true, publishedAt: true });
export const createNewsSchema = z.object({
  title: z.string().min(1, "News title is required"),
  content: z.string().min(1, "News content is required"),
  imageUrl: z.string().optional(),
  tag: z.string().optional(),
});

// Notification validation
export const insertNotificationSchema = createInsertSchema(notifications).omit({ id: true, createdAt: true });
export const createNotificationSchema = z.object({
  message: z.string().min(1, "Notification message is required"),
});

// Published Scores validation
export const insertPublishedScoresSchema = createInsertSchema(publishedScores).omit({ id: true, publishedAt: true });
export const createPublishedScoresSchema = z.object({
  classId: z.string().min(1, "Class is required"),
  term: z.string().min(1, "Term is required"),
  session: z.string().min(1, "Session is required"),
  nextTermResumes: z.string().min(1, "Next term resume date is required"),
});

// Updated grading utility functions
export const calculateGrade = (total: number): { grade: string; remark: string; color: string } => {
  if (total >= 75) return { grade: 'A1', remark: 'Excellent', color: 'bg-green-600' };
  if (total >= 70) return { grade: 'B2', remark: 'Very Good', color: 'bg-green-500' };
  if (total >= 65) return { grade: 'B3', remark: 'Good', color: 'bg-blue-500' };
  if (total >= 60) return { grade: 'C4', remark: 'Credit', color: 'bg-blue-400' };
  if (total >= 55) return { grade: 'C5', remark: 'Credit', color: 'bg-blue-300' };
  if (total >= 50) return { grade: 'C6', remark: 'Credit', color: 'bg-yellow-500' };
  if (total >= 45) return { grade: 'D7', remark: 'Pass', color: 'bg-orange-500' };
  if (total >= 40) return { grade: 'E8', remark: 'Pass', color: 'bg-orange-400' };
  return { grade: 'F9', remark: 'Fail', color: 'bg-red-500' };
};

// Non-academic rating text conversion
export const getRatingText = (rating: number): string => {
  switch (rating) {
    case 5: return 'Excellent';
    case 4: return 'Very Good';
    case 3: return 'Good';
    case 2: return 'Fair';
    case 1: return 'Poor';
    default: return 'Not Rated';
  }
};

// Types
export type School = typeof schools.$inferSelect;
export type InsertSchool = z.infer<typeof insertSchoolSchema>;

export type Class = typeof classes.$inferSelect;
export type InsertClass = z.infer<typeof insertClassSchema>;

export type Subject = typeof subjects.$inferSelect;
export type InsertSubject = z.infer<typeof insertSubjectSchema>;

export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;

export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;
export type InsertPasswordResetToken = z.infer<typeof insertPasswordResetTokenSchema>;

export type Student = typeof students.$inferSelect;
export type InsertStudent = z.infer<typeof insertStudentSchema>;

export type StudentSubjectRegistration = typeof studentSubjectRegistrations.$inferSelect;

export type Assessment = typeof assessments.$inferSelect;
export type InsertAssessment = z.infer<typeof insertAssessmentSchema>;

export type Attendance = typeof attendance.$inferSelect;
export type InsertAttendance = z.infer<typeof insertAttendanceSchema>;
export type AddAttendance = z.infer<typeof addAttendanceSchema>;

export type ReportCardVersion = typeof reportCardVersions.$inferSelect;
export type StudentReportComment = typeof studentReportComments.$inferSelect;
export type GeneratedReportCard = typeof generatedReportCards.$inferSelect;
export type InsertGeneratedReportCard = z.infer<typeof insertGeneratedReportCardSchema>;

export type ReportCardTemplate = typeof reportCardTemplates.$inferSelect;
export type InsertReportCardTemplate = z.infer<typeof insertReportCardTemplateSchema>;

export type LoginData = z.infer<typeof loginSchema>;
export type AddScore = z.infer<typeof addScoreSchema>;

// Financial types
export type FeeType = typeof feeTypes.$inferSelect;
export type InsertFeeType = z.infer<typeof insertFeeTypeSchema>;

export type TuitionClassAmount = typeof tuitionClassAmounts.$inferSelect;

export type StudentFee = typeof studentFees.$inferSelect;
export type InsertStudentFee = z.infer<typeof insertStudentFeeSchema>;

export type Payment = typeof payments.$inferSelect;
export type InsertPayment = z.infer<typeof insertPaymentSchema>;
export type RecordPayment = z.infer<typeof recordPaymentSchema>;
export type RecordPaymentForm = z.infer<typeof recordPaymentSchema>;
export type AssignFeeForm = z.infer<typeof assignFeeSchema>;

// Student with relations
export type StudentWithDetails = Student & {
  user: User;
  class: Class;
  assessments: (Assessment & {
    subject: Subject;
  })[];
};

// Student fee with relations
export type StudentFeeWithDetails = StudentFee & {
  feeType: FeeType;
  student: Student & {
    user: User;
  };
  payments: Payment[];
};

// Payment with relations
export type PaymentWithDetails = Payment & {
  studentFee: StudentFee & {
    feeType: FeeType;
  };
  student: Student & {
    user: User;
  };
  recordedBy?: User;
};

// Settings types
export type Setting = typeof settings.$inferSelect;
export type InsertSetting = typeof settings.$inferInsert;

// Academic Session and Term types
export type AcademicSession = typeof academicSessions.$inferSelect;
export type InsertAcademicSession = typeof academicSessions.$inferInsert;
export type AcademicTerm = typeof academicTerms.$inferSelect;
export type InsertAcademicTerm = typeof academicTerms.$inferInsert;

// Non-academic rating types
export type NonAcademicRating = typeof nonAcademicRatings.$inferSelect;
export type InsertNonAcademicRating = z.infer<typeof insertNonAcademicRatingSchema>;
export type UpdateNonAcademicRating = z.infer<typeof updateNonAcademicRatingSchema>;

// Calendar event types
export type CalendarEvent = typeof calendarEvents.$inferSelect;
export type InsertCalendarEvent = z.infer<typeof insertCalendarEventSchema>;
export type CreateCalendarEvent = z.infer<typeof createCalendarEventSchema>;

// News types
export type News = typeof news.$inferSelect;
export type InsertNews = z.infer<typeof insertNewsSchema>;
export type CreateNews = z.infer<typeof createNewsSchema>;

// Notification types
export type Notification = typeof notifications.$inferSelect;
export type InsertNotification = z.infer<typeof insertNotificationSchema>;
export type CreateNotification = z.infer<typeof createNotificationSchema>;

// Published Scores types
export type PublishedScore = typeof publishedScores.$inferSelect;
export type InsertPublishedScore = z.infer<typeof insertPublishedScoresSchema>;
export type CreatePublishedScore = z.infer<typeof createPublishedScoresSchema>;

// Enhanced student with non-academic ratings
export type StudentWithFullDetails = StudentWithDetails & {
  nonAcademicRating?: NonAcademicRating;
  attendance?: Attendance;
};

// Contact submission schema and types
export const insertContactSubmissionSchema = createInsertSchema(contactSubmissions).omit({
  id: true,
  isRead: true,
  createdAt: true,
});

export type ContactSubmission = typeof contactSubmissions.$inferSelect;
export type InsertContactSubmission = z.infer<typeof insertContactSubmissionSchema>;

// Admissions application schema and types
export const insertAdmissionsApplicationSchema = createInsertSchema(admissionsApplications).omit({
  id: true,
  isRead: true,
  createdAt: true,
});

export type AdmissionsApplication = typeof admissionsApplications.$inferSelect;
export type InsertAdmissionsApplication = z.infer<typeof insertAdmissionsApplicationSchema>;

// Teacher application schema and types (public careers form)
export const insertTeacherApplicationSchema = createInsertSchema(teacherApplications, {
  fullName: z.string().min(2, "Full name is required"),
  phone: z.string().min(7, "Phone number is required"),
  position: z.string().min(1, "Position applied for is required"),
  preferredBranch: z.string().min(1, "Preferred branch is required"),
  highestQualification: z.string().min(1, "Highest qualification is required"),
  subjects: z.array(z.string()).default([]),
}).omit({
  id: true,
  isRead: true,
  status: true,
  adminNotes: true,
  createdAt: true,
  cvPath: true,
});

export type TeacherApplication = typeof teacherApplications.$inferSelect;
export type InsertTeacherApplication = z.infer<typeof insertTeacherApplicationSchema>;

// ============================================
// PAYMENT TRACKING SCHEMAS & TYPES
// ============================================

// Bank Statement schemas
export const insertBankStatementSchema = createInsertSchema(bankStatements).omit({ 
  id: true, 
  createdAt: true,
  processedAt: true,
  totalTransactions: true,
  newTransactions: true,
  duplicatesSkipped: true,
});

// Bank Transaction schemas
export const insertBankTransactionSchema = createInsertSchema(bankTransactions).omit({ 
  id: true, 
  createdAt: true, 
  updatedAt: true 
});

// School Bank Account schemas (masked account number -> school routing)
export const insertSchoolBankAccountSchema = createInsertSchema(schoolBankAccounts).omit({
  id: true,
  createdAt: true,
});

export const upsertSchoolBankAccountSchema = z.object({
  schoolId: z.string().min(1, "School is required"),
  bankName: z.string().min(1, "Bank name is required").max(50),
  maskedAccountNumber: z.string().min(2, "Masked account number is required").max(50).transform((s) => s.trim()),
  accountLabel: z.string().max(100).optional(),
  isActive: z.boolean().optional(),
});

// SMS ingestion webhook payload
export const ingestSmsSchema = z.object({
  sender: z.string().max(100).optional(),
  body: z.string().min(1, "SMS body is required"),
  receivedAt: z.union([z.string(), z.number()]).optional(),
});

// Fee Payment Record schemas (for bursar recording)
export const insertFeePaymentRecordSchema = createInsertSchema(feePaymentRecords).omit({ 
  id: true, 
  createdAt: true, 
  updatedAt: true,
  confirmedBy: true,
  confirmedAt: true,
  reversedBy: true,
  reversedAt: true,
  reversalReason: true,
});

const feePaymentAmountSchema = z.coerce
  .number()
  .finite("Amount must be a valid number")
  .positive("Amount must be positive")
  .max(9_999_999_999.99, "Amount is too large")
  .refine(
    (value) => Number(value.toFixed(2)) === value,
    "Amount can have at most 2 decimal places",
  );

const feePaymentDateSchema = z
  .string()
  .min(1, "Payment date is required")
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Payment date must use YYYY-MM-DD")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "Payment date is invalid")
  .refine(value => value <= lagosPaymentDateKey(), "Payment date cannot be in the future");

export const recordFeePaymentSchema = z.object({
  studentId: z.string().min(1, "Student is required"),
  amount: feePaymentAmountSchema,
  paymentMethod: z.enum(["transfer", "pos", "cash"], { 
    required_error: "Payment method is required" 
  }),
  paymentDate: feePaymentDateSchema,
  purpose: z.string().trim().min(1, "Payment purpose is required").max(100),
  depositorName: z.string().trim().min(1, "Depositor name is required").max(150),
  reference: z.string().trim().max(255).optional(),
  term: z.string().trim().min(1, "Term is required"),
  session: z.string().trim().min(1, "Session is required"),
  notes: z.string().optional(),
  clientRequestId: z.string().min(1).max(80).optional(),
});

// Payment Allocation schemas
export const insertPaymentAllocationSchema = createInsertSchema(paymentAllocations).omit({ 
  id: true, 
  createdAt: true 
});

export const allocatePaymentSchema = z.object({
  paymentRecordId: z.string().min(1, "Payment record is required"),
  bankTransactionId: z.string().min(1, "Bank transaction is required"),
  allocatedAmount: z.coerce.number().positive("Amount must be positive"),
});

// Multi-student allocation schema (for one bank transaction to many students)
export const multiStudentAllocationSchema = z.object({
  bankTransactionId: z.string().min(1, "Bank transaction is required"),
  allocations: z.array(z.object({
    studentId: z.string().min(1, "Student is required"),
    amount: z.coerce.number().positive("Amount must be positive"),
    term: z.string().optional(),
    session: z.string().optional(),
    notes: z.string().optional(),
  })).min(1, "At least one allocation is required"),
});

// Payment confirmation schema
export const confirmPaymentSchema = z.object({
  paymentRecordId: z.string().min(1, "Payment record is required"),
  bankTransactionId: z.string().min(1, "Bank transaction is required"),
});

// Payment reversal schema
export const reversePaymentSchema = z.object({
  paymentRecordId: z.string().min(1, "Payment record is required"),
  reason: z.string().min(1, "Reversal reason is required"),
});

// Payment Audit Log schemas
export const insertPaymentAuditLogSchema = createInsertSchema(paymentAuditLogs).omit({ 
  id: true, 
  createdAt: true 
});

// Bank Statement types
export type BankStatement = typeof bankStatements.$inferSelect;
export type InsertBankStatement = z.infer<typeof insertBankStatementSchema>;

// Bank Transaction types
export type BankTransaction = typeof bankTransactions.$inferSelect & {
  bankFormat?: string | null;
};
export type InsertBankTransaction = z.infer<typeof insertBankTransactionSchema>;

// School Bank Account types
export type SchoolBankAccount = typeof schoolBankAccounts.$inferSelect;
export type InsertSchoolBankAccount = z.infer<typeof insertSchoolBankAccountSchema>;
export type UpsertSchoolBankAccount = z.infer<typeof upsertSchoolBankAccountSchema>;
export type IngestSms = z.infer<typeof ingestSmsSchema>;

// Email Ingest State types (internal server state only — no HTTP schema needed)
export type EmailIngestState = typeof emailIngestState.$inferSelect;
export type InsertEmailIngestState = typeof emailIngestState.$inferInsert;

// Email Review Queue types (internal server state + admin review API)
export type EmailReviewItem = typeof emailReviewQueue.$inferSelect;
export type InsertEmailReviewItem = typeof emailReviewQueue.$inferInsert;

// Fee Payment Record types
export type FeePaymentRecord = typeof feePaymentRecords.$inferSelect;
export type InsertFeePaymentRecord = z.infer<typeof insertFeePaymentRecordSchema>;
export type RecordFeePayment = z.infer<typeof recordFeePaymentSchema>;

// Payment Allocation types
export type PaymentAllocation = typeof paymentAllocations.$inferSelect;
export type InsertPaymentAllocation = z.infer<typeof insertPaymentAllocationSchema>;
export type AllocatePayment = z.infer<typeof allocatePaymentSchema>;
export type MultiStudentAllocation = z.infer<typeof multiStudentAllocationSchema>;

// Payment Pattern History types
export type PaymentPatternHistory = typeof paymentPatternHistory.$inferSelect;

// Payment Audit Log types
export type PaymentAuditLog = typeof paymentAuditLogs.$inferSelect;
export type InsertPaymentAuditLog = z.infer<typeof insertPaymentAuditLogSchema>;

// Confirm and Reverse types
export type ConfirmPayment = z.infer<typeof confirmPaymentSchema>;
export type ReversePayment = z.infer<typeof reversePaymentSchema>;

// Fee Payment Student Split types
export type FeePaymentStudentSplit = typeof feePaymentStudentSplits.$inferSelect;

// Cleared Duplicate Pair types (Task #128)
export type ClearedDuplicatePair = typeof clearedDuplicatePairs.$inferSelect;

// Schema for recording a multi-student payment (single record with per-student splits)
export const recordMultiStudentPaymentSchema = z.object({
  amount: feePaymentAmountSchema,
  paymentMethod: z.enum(["transfer", "pos", "cash"]),
  paymentDate: feePaymentDateSchema,
  purpose: z.string().trim().min(1, "Payment purpose is required").max(100),
  depositorName: z.string().trim().min(1, "Depositor name is required").max(150),
  reference: z.string().trim().max(255).optional(),
  term: z.string().trim().min(1, "Term is required"),
  session: z.string().trim().min(1, "Session is required"),
  notes: z.string().optional(),
  schoolId: z.string().min(1, "School is required"),
  entries: z.array(z.object({
    studentId: z.string().min(1, "Student is required"),
    amount: feePaymentAmountSchema,
  })).min(2, "Multi-student payment requires at least 2 students"),
  clientRequestId: z.string().min(1).max(80).optional(),
});

export type RecordMultiStudentPayment = z.infer<typeof recordMultiStudentPaymentSchema>;

// Fee Payment Record with relations
export type FeePaymentRecordWithDetails = FeePaymentRecord & {
  student?: (Student & {
    user: User;
    class: Class;
  }) | null;
  recordedByUser?: User;
  confirmedByUser?: User;
  reversedByUser?: User;
  allocations?: PaymentAllocation[];
  splits?: (FeePaymentStudentSplit & {
    student?: {
      id: string;
      studentId: string;
      user?: { firstName: string; middleName?: string | null; lastName: string };
    };
  })[];
  splitCount?: number;
  posFee?: number;
  matchedTransaction?: {
    id: string;
    transactionDate: Date | string;
    amount: string;
    reference: string | null;
    rawDescription: string | null;
  };
};

// Bank Transaction with relations
export type BankTransactionWithDetails = BankTransaction & {
  statement?: BankStatement;
  allocations?: (PaymentAllocation & {
    paymentRecord: FeePaymentRecord & {
      student: Student & {
        user: User;
      };
    };
  })[];
};

// Trimmed allocation shape used by the Reconciliation right-column display.
// Selects only the fields needed to render the linked-payment summary, and
// allows `student` to be null because feePaymentRecords.studentId is a
// left-joined nullable relation in our queries.
export type BankTransactionAllocationSummary = PaymentAllocation & {
  paymentRecord: {
    id: string;
    amount: string;
    paymentDate: Date;
    status: string;
    student: {
      id: string;
      studentId: string;
      user: {
        firstName: string; middleName?: string | null;
        lastName: string;
      };
    } | null;
  };
  // For multi-student split payments (paymentRecord.student is null), the
  // per-child split rows so the UI can render real names instead of a
  // "Multi-student / Unassigned" placeholder, and so client-side search can
  // match against any of the involved students.
  splitStudents?: Array<{
    studentDbId: string;
    studentId: string;
    amount: string;
    purpose?: string | null;
    user: { firstName: string; middleName?: string | null; lastName: string };
  }>;
};

export type BankTransactionWithAllocationSummaries = BankTransaction & {
  bankFormat?: string | null;
  allocations: BankTransactionAllocationSummary[];
};
