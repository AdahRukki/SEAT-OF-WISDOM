import { eq } from "drizzle-orm";
import type { Response } from "express";
import { pipeline } from "node:stream/promises";
import { teacherApplications, teacherApplicationCvs, type InsertTeacherApplication } from "@shared/schema";
import { db } from "./db";
import { ObjectNotFoundError, ObjectStorageService } from "./objectStorage";

const DATABASE_CV = "postgres:cv";
const cvFormats = new Map<string, { ext: string; signature: number[] }>([
  ["application/pdf", { ext: "pdf", signature: [0x25, 0x50, 0x44, 0x46] }],
  ["application/msword", { ext: "doc", signature: [0xd0, 0xcf, 0x11, 0xe0] }],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", { ext: "docx", signature: [0x50, 0x4b, 0x03, 0x04] }],
  ["image/jpeg", { ext: "jpg", signature: [0xff, 0xd8, 0xff] }],
  ["image/png", { ext: "png", signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] }],
]);

type CvUpload = Pick<Express.Multer.File, "buffer" | "mimetype">;

export function acceptsCvType(type: string) {
  return cvFormats.has(type);
}

export function matchesCvHeader(cv: CvUpload) {
  const format = cvFormats.get(cv.mimetype);
  return !!format && cv.buffer.length >= 4 && format.signature.every((value, i) => cv.buffer[i] === value);
}

export async function saveTeacherApplication(data: InsertTeacherApplication, cv?: CvUpload) {
  if (!cv) {
    const [application] = await db.insert(teacherApplications).values({ ...data, cvPath: null })
      .returning({ id: teacherApplications.id });
    return application;
  }

  // A transaction keeps the application and its private attachment together.
  // The VPS needs no Replit credentials to accept new CVs.
  return db.transaction(async (tx) => {
    const [application] = await tx.insert(teacherApplications).values({ ...data, cvPath: DATABASE_CV })
      .returning({ id: teacherApplications.id });
    await tx.insert(teacherApplicationCvs).values({
      applicationId: application.id,
      contentType: cv.mimetype,
      content: cv.buffer,
    });
    return application;
  });
}

// Call only after checking admin permissions or an active share with CV access.
// Never accept a file path supplied by a download request.
export async function sendApplicationCv(res: Response, applicationId: string, cvPath: string, shared = false) {
  function setHeaders(type: string) {
    const format = cvFormats.get(type);
    res.set({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Type": shared || !format ? "application/octet-stream" : type,
      "Content-Disposition": 'attachment; filename="application-cv' + (format ? "." + format.ext : "") + '"',
    });
  }

  if (cvPath === DATABASE_CV) {
    const [cv] = await db.select().from(teacherApplicationCvs)
      .where(eq(teacherApplicationCvs.applicationId, applicationId));
    if (!cv) throw new ObjectNotFoundError();
    setHeaders(cv.contentType);
    res.send(cv.content);
    return;
  }

  // Older applications still point at the original object store.
  const file = await new ObjectStorageService().getObjectEntityFile(cvPath);
  const [metadata] = await file.getMetadata();
  setHeaders(metadata.contentType || "");
  await pipeline(file.createReadStream(), res);
}
