import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { formatMetric } from "@/lib/analytics-display";
import { generalSchoolViewHref } from "@/lib/admin-pages";
import type { AnalyticsReport } from "@shared/general-school-analytics-contracts";

export function AcademyHomeSummary({ userId }: { userId: string }) {
  const report = useQuery<AnalyticsReport>({
    queryKey: ["/api/admin/analytics/overview", userId, "passThreshold=40"],
    queryFn: () => apiRequest("/api/admin/analytics/overview?passThreshold=40"),
    staleTime: 60000, refetchOnWindowFocus: false, retry: false,
  });
  const r = report.data;
  return <section aria-label="All schools overview" className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">School summary</h2><Button variant="ghost" size="sm" disabled={report.isFetching} onClick={() => void report.refetch()}>Refresh</Button></div>
    <p className="text-xs text-muted-foreground">Each school’s current academic period.</p>
    {report.isPending && <p role="status" className="text-sm text-muted-foreground">Loading school summary…</p>}
    {report.isError && <p role="alert" className="text-sm text-destructive">Could not refresh the school summary. Use Refresh to try again.</p>}
    {r && !report.isError && <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[
        {label:"Students", value:formatMetric(r.population.combined.activeEnrolled)},
        {label:"Confirmed payments", value:formatMetric(r.finance.combined.confirmedRevenue, "money")},
        {label:"Outstanding tuition", value:formatMetric(r.finance.combined.outstandingTuition, "money")},
        {label:"Average score", value:formatMetric(r.academics.averageScore), note:"Provisional"},
      ].map(metric => <Card key={metric.label}><CardContent className="p-3 sm:p-4"><p className="text-sm text-muted-foreground">{metric.label}</p><p className="mt-2 break-words text-xl font-bold tabular-nums">{metric.value}</p>{metric.note && <p className="text-xs text-muted-foreground">{metric.note}</p>}</CardContent></Card>)}
    </div>}
    <Card><CardHeader className="pb-2"><CardTitle className="text-base">Recording progress</CardTitle></CardHeader><CardContent className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted-foreground">Check classes with outstanding scores, attendance or comments.</p><Button asChild variant="outline"><Link href={generalSchoolViewHref("progress")}>View progress</Link></Button></CardContent></Card>
  </section>;
}
