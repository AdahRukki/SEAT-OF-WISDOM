import type { Express, Request, Response, RequestHandler } from "express";
import { randomBytes, createHash } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { pool } from "./db";
import { ObjectStorageService } from "./objectStorage";

const inquirySchema = z.object({
  kind: z.enum(["contact", "admissions", "careers"]),
  id: z.string().uuid(),
});
type Inquiry = z.infer<typeof inquirySchema>;
const tokenSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const key = (kind: Inquiry["kind"], id: string) => kind + ":" + id.toLowerCase();

export async function ensureInquiryShareTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS inquiry_share_links (
      share_key TEXT PRIMARY KEY,
      inquiry_kind VARCHAR(20) NOT NULL,
      inquiry_id UUID NOT NULL,
      token_hash VARCHAR(64) NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      include_cv BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

type SharedInquiry = {
  title: string;
  fields: { label: string; value: string }[];
  cvPath?: string | null;
};

async function readInquiry(kind: Inquiry["kind"], id: string): Promise<SharedInquiry | null> {
  const field = (label: string, value: unknown) => ({ label, value: String(value ?? "—") });
  if (kind === "careers") {
    const result = await pool.query(
      "SELECT full_name, phone, position, preferred_branch, highest_qualification, cv_path FROM teacher_applications WHERE id = $1", [id],
    );
    const r = result.rows[0];
    return r ? { title: "Teaching application", fields: [
      field("Full name", r.full_name), field("Phone", r.phone),
      field("Position", r.position), field("Preferred work location", r.preferred_branch),
      field("Highest qualification", r.highest_qualification),
    ], cvPath: r.cv_path } : null;
  }
  if (kind === "contact") {
    const result = await pool.query(
      "SELECT full_name, email, phone, inquiry_type, message, preferred_contact FROM contact_submissions WHERE id = $1", [id],
    );
    const r = result.rows[0];
    return r ? { title: "Contact enquiry", fields: [
      field("Full name", r.full_name), field("Email", r.email), field("Phone", r.phone),
      field("Enquiry type", r.inquiry_type), field("Preferred contact", r.preferred_contact),
      field("Message", r.message),
    ] } : null;
  }
  // Do not reveal children's identities, birth dates, home addresses, school history or medical details.
  const result = await pool.query(
    "SELECT level, preferred_branch, parent_name, parent_phone, parent_email FROM admissions_applications WHERE id = $1", [id],
  );
  const r = result.rows[0];
  return r ? { title: "Admissions enquiry", fields: [
    field("Applying for level", r.level), field("Preferred branch", r.preferred_branch),
    field("Parent / guardian", r.parent_name), field("Phone", r.parent_phone), field("Email", r.parent_email),
  ] } : null;
}

async function resolveToken(req: Request) {
  const parsed = tokenSchema.safeParse(req.body);
  if (!parsed.success) return null;
  const result = await pool.query(
    "SELECT inquiry_kind, inquiry_id, include_cv, expires_at FROM inquiry_share_links WHERE token_hash = $1 AND expires_at > NOW()",
    [hash(parsed.data.token)],
  );
  const row = result.rows[0];
  if (!row) return null;
  const inquiry = inquirySchema.safeParse({ kind: row.inquiry_kind, id: row.inquiry_id });
  if (!inquiry.success) return null;
  const record = await readInquiry(inquiry.data.kind, inquiry.data.id);
  return record ? { record, includeCv: row.include_cv === true, expiresAt: row.expires_at } : null;
}

const mainAdmin: RequestHandler = (req, res, next) => {
  if ((req as any).user?.role !== "admin") {
    res.status(403).json({ error: "Only main admins can manage share links" });
    return;
  }
  next();
};

export function registerInquiryShareRoutes(app: Express, authenticate: RequestHandler, rateLimit: (key: string, max: number, ms: number) => boolean) {
  // No tokens in paths or request URLs; the public page uses a fragment and POST body.
  const privateResponse: RequestHandler = (_req, res, next) => {
    res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow, noarchive", "X-Content-Type-Options": "nosniff" });
    next();
  };
  app.use("/inquiry", privateResponse);
  app.use("/api/admin/inquiry-shares", privateResponse);
  app.use("/api/public/inquiry-shares", privateResponse);

  app.post("/api/admin/inquiry-shares/status", authenticate, mainAdmin, async (req, res) => {
    const parsed = inquirySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid inquiry" });
    try {
      const { kind, id } = parsed.data;
      const result = await pool.query(
        "SELECT expires_at, include_cv FROM inquiry_share_links WHERE share_key = $1 AND expires_at > NOW()",
        [key(kind, id)],
      );
      const row = result.rows[0];
      res.json({ active: !!row, expiresAt: row?.expires_at ?? null, includeCv: row?.include_cv ?? false });
    } catch { res.status(503).json({ error: "Share links are unavailable" }); }
  });

  app.post("/api/admin/inquiry-shares/create", authenticate, mainAdmin, async (req, res) => {
    const parsed = inquirySchema.extend({ includeCv: z.boolean().optional() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid inquiry" });
    try {
      const { kind, id, includeCv } = parsed.data;
      const record = await readInquiry(kind, id);
      if (!record) return res.status(404).json({ error: "Inquiry not found" });
      const token = randomBytes(32).toString("base64url");
      const allowCv = kind === "careers" && includeCv === true && !!record.cvPath;
      const result = await pool.query(`
        INSERT INTO inquiry_share_links (share_key, inquiry_kind, inquiry_id, token_hash, expires_at, include_cv)
        VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days', $5)
        ON CONFLICT (share_key) DO UPDATE SET token_hash = EXCLUDED.token_hash,
          expires_at = EXCLUDED.expires_at, include_cv = EXCLUDED.include_cv, created_at = NOW()
        RETURNING expires_at, include_cv
      `, [key(kind, id), kind, id, hash(token), allowCv]);
      res.json({ token, expiresAt: result.rows[0].expires_at, includeCv: result.rows[0].include_cv });
    } catch { res.status(503).json({ error: "Could not create share link" }); }
  });

  app.post("/api/admin/inquiry-shares/revoke", authenticate, mainAdmin, async (req, res) => {
    const parsed = inquirySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid inquiry" });
    try {
      const { kind, id } = parsed.data;
      await pool.query("DELETE FROM inquiry_share_links WHERE share_key = $1", [key(kind, id)]);
      res.json({ success: true });
    } catch { res.status(503).json({ error: "Could not revoke link" }); }
  });

  const limit: RequestHandler = (req, res, next) => {
    if (!rateLimit("inquiry-share:" + req.ip, 60, 60_000)) {
      res.status(429).json({ error: "Too many requests; try again shortly" });
      return;
    }
    next();
  };

  app.post("/api/public/inquiry-shares/view", limit, async (req, res) => {
    try {
      const shared = await resolveToken(req);
      if (!shared) return res.status(404).json({ error: "This link is invalid, expired or revoked" });
      res.json({
        title: shared.record.title, fields: shared.record.fields, expiresAt: shared.expiresAt,
        hasCv: shared.includeCv && !!shared.record.cvPath,
      });
    } catch { res.status(503).json({ error: "This inquiry is temporarily unavailable" }); }
  });

  app.post("/api/public/inquiry-shares/cv", limit, async (req, res) => {
    try {
      const shared = await resolveToken(req);
      if (!shared?.includeCv || !shared.record.cvPath) return res.status(404).json({ error: "File unavailable" });
      const file = await new ObjectStorageService().getObjectEntityFile(shared.record.cvPath);
      const [metadata] = await file.getMetadata();
      const extensions: Record<string, string> = {
        "application/pdf": ".pdf", "application/msword": ".doc",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
        "image/jpeg": ".jpg", "image/png": ".png",
      };
      const ext = extensions[metadata.contentType || ""] || "";
      res.set({ "Content-Type": "application/octet-stream", "Content-Disposition": 'attachment; filename="application-cv' + ext + '"', "Cache-Control": "private, no-store" });
      await pipeline(file.createReadStream(), res);
    } catch {
      if (!res.headersSent) res.status(404).json({ error: "File unavailable" });
    }
  });
}
