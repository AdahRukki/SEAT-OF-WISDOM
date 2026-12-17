import { z } from "zod";

export const REPORT_CONTACT_SETTING_KEY = "academy_report_contact";
const phone = z.string().trim().max(32).refine(value => !value || (/^\+?[0-9 ()-]+$/.test(value) && value.replace(/\D/g, "").length >= 7 && value.replace(/\D/g, "").length <= 15), "Enter a valid phone number");
const website = z.string().trim().max(150).refine(value => {
  if (!value) return true;
  if (/\s|[<>"'\\]/.test(value)) return false;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password &&
      /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i.test(url.hostname);
  } catch { return false; }
}, "Enter a valid website (e.g. www.example.com)");
export const reportContactSchema = z.object({
  address: z.string().trim().min(1, "Enter the school address").max(150),
  phone1: phone,
  phone2: phone,
  website,
  email: z.string().trim().max(150).refine(value => !value || z.string().email().safeParse(value).success, "Enter a valid email address"),
}).strict();
export type ReportContact = z.infer<typeof reportContactSchema>;
export const DEFAULT_REPORT_CONTACT: Readonly<ReportContact> = Object.freeze({
  address: "Asaba, Delta State",
  phone1: "07062492861",
  phone2: "07030029151",
  website: "www.southwesternacademy.com",
  email: "",
});
export function readReportContact(value?: string | null): ReportContact {
  try {
    if (value) {
      const parsed = reportContactSchema.safeParse(JSON.parse(value));
      if (parsed.success) return parsed.data;
    }
  } catch { /* Use the original academy details for missing or invalid settings. */ }
  return { ...DEFAULT_REPORT_CONTACT };
}
