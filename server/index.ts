import { migrateSubjectManagement } from "./subject-migrations";
import 'dotenv/config';
import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { pool } from "./db";
import { startEmailPoller } from "./email-ingest";

async function runMigrations() {
  try {
    await pool.query(`
      ALTER TABLE schools ADD COLUMN IF NOT EXISTS current_term VARCHAR(50);
      ALTER TABLE schools ADD COLUMN IF NOT EXISTS current_session VARCHAR(20);
      ALTER TABLE fee_payment_records ADD COLUMN IF NOT EXISTS purpose VARCHAR(100);
      ALTER TABLE fee_payment_records ADD COLUMN IF NOT EXISTS depositor_name VARCHAR(150);
      ALTER TABLE fee_payment_records ADD COLUMN IF NOT EXISTS client_request_id TEXT;
      ALTER TABLE students ADD COLUMN IF NOT EXISTS client_request_id TEXT;
      ALTER TABLE students ADD COLUMN IF NOT EXISTS discount NUMERIC(10,2) DEFAULT 0;
      CREATE UNIQUE INDEX IF NOT EXISTS uniq_fee_payment_records_client_request_id
        ON fee_payment_records (client_request_id) WHERE client_request_id IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS uniq_students_client_request_id
        ON students (client_request_id) WHERE client_request_id IS NOT NULL;
      ALTER TABLE fee_types ADD COLUMN IF NOT EXISTS is_tuition BOOLEAN DEFAULT FALSE;
      ALTER TABLE bank_statements ADD COLUMN IF NOT EXISTS bank_format VARCHAR(20);
      -- Task #128: similar-but-not-identical duplicate flagging.
      ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS possible_duplicate BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS duplicate_of_transaction_id UUID;
      ALTER TABLE fee_payment_records ADD COLUMN IF NOT EXISTS possible_duplicate BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE fee_payment_records ADD COLUMN IF NOT EXISTS duplicate_of_payment_id UUID;
      CREATE INDEX IF NOT EXISTS idx_bank_transactions_possible_duplicate
        ON bank_transactions (school_id) WHERE possible_duplicate = TRUE;
      CREATE INDEX IF NOT EXISTS idx_fee_payment_records_possible_duplicate
        ON fee_payment_records (school_id) WHERE possible_duplicate = TRUE;
      -- Duplicate-payment matching now includes payment purpose. Repair legacy
      -- false-positive flags created when same-student/same-day/same-amount
      -- payments had different purposes (for example Tuition vs Books).
      UPDATE fee_payment_records newer
         SET possible_duplicate = FALSE,
             duplicate_of_payment_id = NULL,
             updated_at = NOW()
        FROM fee_payment_records older
       WHERE newer.possible_duplicate = TRUE
         AND newer.duplicate_of_payment_id = older.id
         AND newer.purpose IS DISTINCT FROM older.purpose;
      -- Task #128 phase 2: remember admin "Not a duplicate" decisions so a
      -- later statement re-scan respects them.
      CREATE TABLE IF NOT EXISTS cleared_duplicate_pairs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        kind VARCHAR(20) NOT NULL,
        entity_a_id UUID NOT NULL,
        entity_b_id UUID NOT NULL,
        cleared_by UUID REFERENCES users(id),
        cleared_at TIMESTAMP DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uniq_cleared_duplicate_pairs
        ON cleared_duplicate_pairs (kind, entity_a_id, entity_b_id);
      CREATE TABLE IF NOT EXISTS tuition_class_amounts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        fee_type_id UUID NOT NULL REFERENCES fee_types(id) ON DELETE CASCADE,
        class_id VARCHAR(50) NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
        amount DECIMAL(10,2) NOT NULL,
        term VARCHAR(30),
        session VARCHAR(20),
        created_at TIMESTAMP DEFAULT NOW()
      );
      ALTER TABLE fee_payment_records ALTER COLUMN student_id DROP NOT NULL;
      CREATE TABLE IF NOT EXISTS fee_payment_student_splits (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        payment_record_id UUID NOT NULL REFERENCES fee_payment_records(id) ON DELETE CASCADE,
        student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        amount DECIMAL(12,2) NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      );
      ALTER TABLE fee_payment_student_splits ADD COLUMN IF NOT EXISTS purpose VARCHAR(100);
      CREATE TABLE IF NOT EXISTS payment_student_receipts (
        id BIGSERIAL PRIMARY KEY,
        payment_record_id UUID NOT NULL REFERENCES fee_payment_records(id),
        student_id UUID NOT NULL REFERENCES students(id),
        school_id UUID NOT NULL REFERENCES schools(id),
        snapshot JSONB NOT NULL,
        issued_by UUID NOT NULL REFERENCES users(id),
        issued_at TIMESTAMP NOT NULL DEFAULT NOW(),
        UNIQUE(payment_record_id,student_id)
      );
      -- SMS bank-alert ingestion: source tracking + masked-account -> school routing.
      ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS source VARCHAR(20) NOT NULL DEFAULT 'statement';
      ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS sms_sender VARCHAR(100);
      ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS sms_account VARCHAR(50);
      ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS sms_received_at TIMESTAMP;
      -- Email bank-alert ingestion: additional columns for email-sourced transactions.
      ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS email_from VARCHAR(255);
      ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS email_subject VARCHAR(500);
      ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS email_received_at TIMESTAMP;
      CREATE TABLE IF NOT EXISTS school_bank_accounts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        bank_name VARCHAR(50) NOT NULL,
        masked_account_number VARCHAR(50) NOT NULL UNIQUE,
        account_label VARCHAR(100),
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT NOW()
      );
      -- Admin-settable class sort order + graduation/withdrawal tracking.
      ALTER TABLE classes ADD COLUMN IF NOT EXISTS sort_order INTEGER DEFAULT 0;
      ALTER TABLE students ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'active';
      ALTER TABLE students ADD COLUMN IF NOT EXISTS status_session VARCHAR(20);
      ALTER TABLE students ADD COLUMN IF NOT EXISTS status_term VARCHAR(50);
      -- Task #152: per-sub-admin tab/feature permission toggles.
      ALTER TABLE users ADD COLUMN IF NOT EXISTS permissions TEXT[];
      ALTER TABLE users ADD COLUMN IF NOT EXISTS assigned_class_id VARCHAR(50) REFERENCES classes(id);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS assigned_class_ids TEXT[];
      ALTER TABLE password_reset_tokens ADD COLUMN IF NOT EXISTS used_at TIMESTAMP;
      ALTER TABLE class_subjects ADD COLUMN IF NOT EXISTS custom_name TEXT;
      ALTER TABLE classes ADD COLUMN IF NOT EXISTS ignore_attendance BOOLEAN DEFAULT FALSE;
      -- Seed default sort order for existing classes (one-time; only when unset).
      UPDATE classes SET sort_order = 1 WHERE (sort_order IS NULL OR sort_order = 0) AND name = 'J.S.S 1';
      UPDATE classes SET sort_order = 2 WHERE (sort_order IS NULL OR sort_order = 0) AND name = 'J.S.S 2';
      UPDATE classes SET sort_order = 3 WHERE (sort_order IS NULL OR sort_order = 0) AND name = 'J.S.S 3';
      UPDATE classes SET sort_order = 4 WHERE (sort_order IS NULL OR sort_order = 0) AND name = 'S.S.S 1';
      UPDATE classes SET sort_order = 5 WHERE (sort_order IS NULL OR sort_order = 0) AND name = 'S.S.S 2';
      UPDATE classes SET sort_order = 6 WHERE (sort_order IS NULL OR sort_order = 0) AND name = 'S.S.S 3';
      -- Task #198: promotion ledger (idempotency guard + audit for third-term promotions)
      CREATE TABLE IF NOT EXISTS promotion_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
        session VARCHAR(20) NOT NULL,
        student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        from_class_id VARCHAR(50) NOT NULL,
        to_class_id VARCHAR(50) NOT NULL,
        is_bulk BOOLEAN NOT NULL DEFAULT TRUE,
        promoted_by UUID REFERENCES users(id),
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_promotion_records_school_session ON promotion_records (school_id, session);
      -- DB-level guard: a student can only appear in ONE bulk promotion per school+session.
      -- Two concurrent bulk runs insert the same students -> the second transaction fails and rolls back.
      CREATE UNIQUE INDEX IF NOT EXISTS uq_promotion_records_bulk_student
        ON promotion_records (school_id, session, student_id) WHERE is_bulk;
      CREATE TABLE IF NOT EXISTS admissions_applications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_name VARCHAR(200) NOT NULL,
        date_of_birth VARCHAR(20) NOT NULL,
        gender VARCHAR(20) NOT NULL,
        level VARCHAR(30) NOT NULL,
        preferred_branch VARCHAR(50) NOT NULL,
        previous_school VARCHAR(200),
        parent_name VARCHAR(200) NOT NULL,
        parent_phone VARCHAR(30) NOT NULL,
        parent_email VARCHAR(255),
        home_address TEXT NOT NULL,
        special_needs TEXT,
        is_read BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS teacher_applications (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        full_name VARCHAR(200) NOT NULL,
        phone VARCHAR(30) NOT NULL,
        email VARCHAR(255) NOT NULL,
        date_of_birth VARCHAR(20),
        gender VARCHAR(20),
        home_address TEXT,
        position VARCHAR(50) NOT NULL,
        preferred_branch VARCHAR(200) NOT NULL,
        subjects JSONB DEFAULT '[]'::jsonb,
        other_subject VARCHAR(200),
        years_of_experience INTEGER,
        availability_date VARCHAR(20),
        highest_qualification VARCHAR(50) NOT NULL,
        institution VARCHAR(200),
        teaching_certification VARCHAR(200),
        cv_path TEXT,
        credentials_path TEXT,
        taught_before VARCHAR(10),
        teaching_philosophy TEXT,
        motivation TEXT,
        reference_name VARCHAR(200) NOT NULL,
        reference_phone VARCHAR(30) NOT NULL,
        reference_relationship VARCHAR(100) NOT NULL,
        is_read BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW()
      );
      -- Task #222: teacher-application hiring workflow fields.
      ALTER TABLE teacher_applications ADD COLUMN IF NOT EXISTS status VARCHAR(30) NOT NULL DEFAULT 'New';
      ALTER TABLE teacher_applications ADD COLUMN IF NOT EXISTS admin_notes TEXT;
      -- Simplified careers form: drop removed fields (safe — data already migrated or not collected).
      ALTER TABLE teacher_applications DROP COLUMN IF EXISTS email;
      ALTER TABLE teacher_applications DROP COLUMN IF EXISTS date_of_birth;
      ALTER TABLE teacher_applications DROP COLUMN IF EXISTS gender;
      ALTER TABLE teacher_applications DROP COLUMN IF EXISTS years_of_experience;
      ALTER TABLE teacher_applications DROP COLUMN IF EXISTS availability_date;
      ALTER TABLE teacher_applications DROP COLUMN IF EXISTS institution;
      ALTER TABLE teacher_applications DROP COLUMN IF EXISTS teaching_certification;
      ALTER TABLE teacher_applications DROP COLUMN IF EXISTS credentials_path;
      ALTER TABLE teacher_applications DROP COLUMN IF EXISTS taught_before;
      ALTER TABLE teacher_applications DROP COLUMN IF EXISTS teaching_philosophy;
      ALTER TABLE teacher_applications DROP COLUMN IF EXISTS motivation;
      ALTER TABLE teacher_applications DROP COLUMN IF EXISTS reference_name;
      ALTER TABLE teacher_applications DROP COLUMN IF EXISTS reference_phone;
      ALTER TABLE teacher_applications DROP COLUMN IF EXISTS reference_relationship;
      -- Task #215: generalise payment_audit_logs into the full Activity Log.
      ALTER TABLE payment_audit_logs ADD COLUMN IF NOT EXISTS actor_role VARCHAR(30);
      ALTER TABLE payment_audit_logs ADD COLUMN IF NOT EXISTS actor_name VARCHAR(200);
      ALTER TABLE payment_audit_logs ALTER COLUMN entity_id DROP NOT NULL;
      ALTER TABLE payment_audit_logs ALTER COLUMN user_id DROP NOT NULL;
      -- Audit rows must survive actor deletion: replace the restrictive FK
      -- with ON DELETE SET NULL (actor identity is preserved in actor_name/actor_role).
      DO $$
      DECLARE fk record;
      BEGIN
        FOR fk IN
          SELECT conname FROM pg_constraint
          WHERE conrelid = 'payment_audit_logs'::regclass
            AND contype = 'f'
            AND confrelid = 'users'::regclass
            AND confdeltype <> 'n'
        LOOP
          EXECUTE format('ALTER TABLE payment_audit_logs DROP CONSTRAINT %I', fk.conname);
          EXECUTE 'ALTER TABLE payment_audit_logs ADD CONSTRAINT payment_audit_logs_user_id_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL';
        END LOOP;
      END $$;
      CREATE INDEX IF NOT EXISTS idx_payment_audit_logs_created_at ON payment_audit_logs (created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_payment_audit_logs_school_id ON payment_audit_logs (school_id);
      CREATE INDEX IF NOT EXISTS idx_payment_audit_logs_user_id ON payment_audit_logs (user_id);
      CREATE INDEX IF NOT EXISTS idx_payment_audit_logs_entity_type ON payment_audit_logs (entity_type);
      -- Task #232: student_type column + per-type tuition rates.
      -- Existing students get 'returning'; new registrations default to 'new' (set by the INSERT).
      ALTER TABLE students ADD COLUMN IF NOT EXISTS student_type VARCHAR(20) DEFAULT 'returning';
      -- NULL student_type = universal rate (existing rows); 'new'/'returning' = type-specific override.
      ALTER TABLE tuition_class_amounts ADD COLUMN IF NOT EXISTS student_type VARCHAR(20);
      -- Track which term/session triggered the new→returning flip so ledger queries
      -- can apply the 'new' rate for that term even after the flip has occurred.
      ALTER TABLE students ADD COLUMN IF NOT EXISTS student_type_flipped_term VARCHAR(50);
      ALTER TABLE students ADD COLUMN IF NOT EXISTS student_type_flipped_session VARCHAR(20);
      -- Mark one active report per student/class/term/session; do NOT delete older records.
      ALTER TABLE generated_report_cards ADD COLUMN IF NOT EXISTS is_current BOOLEAN NOT NULL DEFAULT FALSE;
      WITH ordered AS (
        SELECT id, ROW_NUMBER() OVER (
          PARTITION BY student_id, class_id, term, session
          ORDER BY generated_at DESC NULLS LAST, id DESC
        ) AS rn FROM generated_report_cards
      )
      UPDATE generated_report_cards AS report
        SET is_current = (ordered.rn = 1)
        FROM ordered WHERE report.id = ordered.id AND report.is_current IS DISTINCT FROM (ordered.rn = 1);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_one_current_generated_report
        ON generated_report_cards (student_id, class_id, term, session) WHERE is_current = TRUE;

      -- Subject totals may exceed 999.99. Widen only the old two-decimal field.
      DO $report_total$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
            AND table_name = 'generated_report_cards' AND column_name = 'total_score'
            AND numeric_precision = 5 AND numeric_scale = 2
        ) THEN
          ALTER TABLE generated_report_cards ALTER COLUMN total_score TYPE NUMERIC(8,2);
        END IF;
      END $report_total$;

      -- An explicit release is independent of PDF exports and class-wide score publication.
      CREATE TABLE IF NOT EXISTS student_report_access (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        class_id VARCHAR(50) NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
        term VARCHAR(20) NOT NULL,
        session VARCHAR(20) NOT NULL,
        mode VARCHAR(10) NOT NULL CHECK (mode IN ('online','issued','hidden')),
        changed_by UUID REFERENCES users(id) ON DELETE SET NULL,
        changed_at TIMESTAMP NOT NULL DEFAULT NOW(),
        UNIQUE(student_id, class_id, term, session)
      );
      CREATE INDEX IF NOT EXISTS student_report_access_period
        ON student_report_access(class_id,term,session);

      -- Selected comments are kept separate from mutable assessments and are
      -- copied as full text into immutable report snapshots at issue/revision.
      CREATE TABLE IF NOT EXISTS student_report_comments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        class_id VARCHAR(50) NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
        term VARCHAR(20) NOT NULL,
        session VARCHAR(20) NOT NULL,
        teacher_comment_id VARCHAR(20),
        principal_comment_id VARCHAR(20),
        teacher_updated_by UUID REFERENCES users(id),
        principal_updated_by UUID REFERENCES users(id),
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_student_report_comment_period
        ON student_report_comments (student_id, class_id, term, session);
      -- Official issued reports: store immutable versioned copies of what students saw.
      -- Existing generated reports remain legacy records and are not silently
      -- backfilled with today's grades (which might differ from original grades).
      CREATE TABLE IF NOT EXISTS report_card_versions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        report_card_id UUID NOT NULL REFERENCES generated_report_cards(id),
        version INTEGER NOT NULL CHECK (version >= 1),
        is_current BOOLEAN NOT NULL DEFAULT TRUE,
        reason TEXT NOT NULL,
        snapshot JSONB NOT NULL,
        issued_by UUID NOT NULL REFERENCES users(id),
        issued_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_report_card_versions_report_version
        ON report_card_versions (report_card_id, version);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_report_card_versions_current
        ON report_card_versions (report_card_id) WHERE is_current = TRUE;
      CREATE OR REPLACE FUNCTION prevent_report_card_version_edits() RETURNS TRIGGER
        LANGUAGE plpgsql AS $report_audit$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Issued report versions cannot be deleted';
        END IF;
        IF NEW.report_card_id IS DISTINCT FROM OLD.report_card_id
          OR NEW.version IS DISTINCT FROM OLD.version
          OR NEW.reason IS DISTINCT FROM OLD.reason
          OR NEW.snapshot IS DISTINCT FROM OLD.snapshot
          OR NEW.issued_by IS DISTINCT FROM OLD.issued_by
          OR NEW.issued_at IS DISTINCT FROM OLD.issued_at
          OR (OLD.is_current = FALSE AND NEW.is_current = TRUE)
        THEN
          RAISE EXCEPTION 'Issued report version contents are immutable';
        END IF;
        RETURN NEW;
      END;
      $report_audit$;
      DROP TRIGGER IF EXISTS trg_report_card_versions_immutable ON report_card_versions;
      CREATE TRIGGER trg_report_card_versions_immutable
        BEFORE UPDATE OR DELETE ON report_card_versions
        FOR EACH ROW EXECUTE FUNCTION prevent_report_card_version_edits();

      -- Session-specific subject classification: changing 2026/2027 must not affect 2025/2026.
      CREATE TABLE IF NOT EXISTS class_subject_session_settings (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        class_id VARCHAR(50) NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
        subject_id UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
        session VARCHAR(20) NOT NULL,
        is_optional BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_class_subject_session_settings
        ON class_subject_session_settings (class_id, subject_id, session);
      -- Only optional subjects are held in student_subject_registrations.subject_ids.
      -- Mandatory subjects are automatically required for all SS2/SS3 students.
      -- Report integrity: explicit per-student subject registration for SS2/SS3.
      -- Idempotent and non-destructive; existing assessments/reports remain untouched.
      CREATE TABLE IF NOT EXISTS student_subject_registrations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        class_id VARCHAR(50) NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
        session VARCHAR(20) NOT NULL,
        subject_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        updated_by UUID REFERENCES users(id),
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_student_subject_registrations_student_class_session
        ON student_subject_registrations (student_id, class_id, session);
            -- Task #234: sub-admin name-change approval workflow.
      -- Sub-admins cannot apply name edits directly; requests queue here for Main Admin review.
      CREATE TABLE IF NOT EXISTS student_name_change_requests (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
        school_id UUID REFERENCES schools(id),
        requested_by UUID NOT NULL REFERENCES users(id),
        old_first_name VARCHAR(100) NOT NULL,
        old_last_name VARCHAR(100) NOT NULL,
        old_middle_name VARCHAR(100),
        new_first_name VARCHAR(100) NOT NULL,
        new_last_name VARCHAR(100) NOT NULL,
        new_middle_name VARCHAR(100),
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        reviewed_by UUID REFERENCES users(id),
        reviewer_notes TEXT,
        created_at TIMESTAMP DEFAULT NOW(),
        reviewed_at TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_student_name_change_requests_status
        ON student_name_change_requests (status);
      CREATE INDEX IF NOT EXISTS idx_student_name_change_requests_school_id
        ON student_name_change_requests (school_id);
    `);

    // Self-heal Task #123: any bank_transactions row whose status is not
    // 'unmatched' but has zero linked payment_allocations is an orphan from
    // legacy data (pre Task #94/#95) or external SQL writes. Reset it so the
    // bank credit can be re-allocated.
    const healed = await pool.query(`
      UPDATE bank_transactions bt
         SET status = 'unmatched',
             match_confidence = 0,
             updated_at = NOW()
       WHERE bt.status IN ('confirmed','matched','suggested','partially_reconciled')
         AND NOT EXISTS (
           SELECT 1 FROM payment_allocations pa
            WHERE pa.bank_transaction_id = bt.id
         )
      RETURNING bt.id;
    `);
    if (healed.rowCount && healed.rowCount > 0) {
      log(`Self-healed ${healed.rowCount} orphan bank transaction(s) back to unmatched`);
    }

    // Seed the masked-account -> school routing map for the known accounts so
    // SMS ingestion routes correctly out of the box. Idempotent: skips any
    // masked number already present, and only seeds when the school is found.
    // Admins can edit/add more in the Bank Accounts screen.
    const seedAccounts: Array<{ masked: string; bank: string; nameLike: string; label: string }> = [
      { masked: "238****209", bank: "Zenith", nameLike: "%ikpoto%", label: "Main" },
      { masked: "217****822", bank: "Zenith", nameLike: "%akwuose%", label: "Main" },
      { masked: "192****748", bank: "Access", nameLike: "%akwuofor%", label: "Main" },
      { masked: "**0025", bank: "Fidelity", nameLike: "%bonsa%", label: "Main" },
    ];
    for (const acct of seedAccounts) {
      // Values are hardcoded constants (no user input), inlined to match the
      // single-argument pool.query() style used by the migrations above.
      await pool.query(`
        INSERT INTO school_bank_accounts (school_id, bank_name, masked_account_number, account_label)
        SELECT s.id, '${acct.bank}', '${acct.masked}', '${acct.label}'
          FROM schools s WHERE s.name ILIKE '${acct.nameLike}' LIMIT 1
        ON CONFLICT (masked_account_number) DO NOTHING
      `);
    }

    log("Database migrations applied successfully");
  } catch (err) {
    console.error("Migration error:", err);
  }
}

const app = express();
app.use(express.json({ limit: '50mb' })); // Increased limit for image uploads
app.use(express.urlencoded({ extended: false, limit: '50mb' }));

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

// Prevent browsers and intermediate caches from serving stale API responses.
// Without this, browsers heuristically cache /api/* GETs (which have no
// Cache-Control) and serve stale bodies — even back to the service worker —
// so users see deleted records and miss new ones until they clear site data.
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// Reachability only: no database queries, authentication, or private data.
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'sowa' });
});

(async () => {
  await runMigrations();
  try {
    await migrateSubjectManagement();
  } catch (error) {
    console.error("Subject management migration failed", error);
    process.exitCode = 1;
    await pool.end();
    return;
  }

  // Start the IMAP email bank-alert poller (no-op if env vars are absent).
  startEmailPoller();

  const server = await registerRoutes(app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    throw err;
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '5000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
    reusePort: true,
  }, () => {
    log(`serving on port ${port}`);
  });
})();
