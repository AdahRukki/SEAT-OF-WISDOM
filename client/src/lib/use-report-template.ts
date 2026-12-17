import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { SectionReportTemplates } from "@shared/report-templates";
export const SECTION_REPORT_TEMPLATE_QUERY = ["/api/report-template/selection"] as const;
export function useReportTemplate() {
  return useQuery<SectionReportTemplates>({
    queryKey: SECTION_REPORT_TEMPLATE_QUERY,
    queryFn: () => apiRequest("/api/report-template/selection"),
    staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: "always", refetchInterval: 15000,
  });
}
