import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { ReportTemplateId } from "./report-card-template";
export function useReportTemplate() {
  return useQuery<{template: ReportTemplateId}>({
    queryKey: ["/api/report-template/selection"],
    queryFn: () => apiRequest("/api/report-template/selection"),
    staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: "always", refetchInterval: 15000,
  });
}
