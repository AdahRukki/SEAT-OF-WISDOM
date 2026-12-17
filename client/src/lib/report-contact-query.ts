import { apiRequest } from "./queryClient";
import { reportContactSchema, type ReportContact } from "@shared/report-contact";

export const REPORT_CONTACT_QUERY = ["/api/report-contact"] as const;
export async function loadReportContact(): Promise<ReportContact> {
  return reportContactSchema.parse(await apiRequest("/api/report-contact"));
}
