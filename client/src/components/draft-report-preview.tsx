import { useState } from "react";
import { useReportTemplate } from "@/lib/use-report-template";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { generateReportCardHtml, type ReportCardParams } from "@/lib/report-card-template";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { Broadsheet } from "./academic-broadsheet";

export function DraftReportPreview({ classId, term, session, initialStudentId }: {
  classId: string; term: string; session: string; initialStudentId?: string;
}) {
  const reportTemplate = useReportTemplate();
  const enabled = !!classId && !!term && !!session;
  const [chosenId, setChosenId] = useState(initialStudentId || "");
  const roster = useQuery<Broadsheet>({
    queryKey: ["/api/admin/academic-broadsheet", classId, term, session],
    queryFn: () => apiRequest("/api/admin/academic-broadsheet?" + new URLSearchParams({ classId, term, session })),
    enabled, staleTime: 0, refetchOnMount: "always",
  });
  const rows = roster.data?.rows ?? [];
  const student = rows.find(row => row.studentId === chosenId) ?? rows[0];
  const index = rows.findIndex(row => row.studentId === student?.studentId);
  const studentId = student?.studentId || "";
  const preview = useQuery<{ params: ReportCardParams }>({
    queryKey: ["/api/admin/report-card-preview", classId, term, session, studentId],
    queryFn: () => apiRequest("/api/admin/report-card-preview?" + new URLSearchParams({ classId, term, session, studentId })),
    enabled: enabled && !!studentId && !roster.isError && student?.total !== null,
    staleTime: 0, refetchOnMount: "always",
  });
  return <Card>
    <CardHeader><CardTitle>Report card preview</CardTitle>
      <CardDescription>Draft for review only. Uses the official report card template. Does not publish scores or generate an official report.</CardDescription></CardHeader>
    <CardContent className="space-y-3">
      {!enabled ? <p>Choose a class, term and session.</p> : roster.isError ? <div>Could not load class roster. <Button onClick={() => void roster.refetch()} variant="outline">Retry</Button></div> : roster.isLoading ? <p>Loading students…</p> : !student ? <p>No students found for this period.</p> : <>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" disabled={index <= 0} onClick={() => setChosenId(rows[index-1].studentId)}>Previous</Button>
          <select aria-label="Choose student" className="min-w-0 max-w-full flex-1 rounded border bg-background p-2 text-sm" value={studentId} onChange={e => setChosenId(e.target.value)}>
            {rows.map(row => <option key={row.studentId} value={row.studentId}>{row.name} ({row.displayId})</option>)}
          </select>
          <Button variant="outline" disabled={index >= rows.length-1} onClick={() => setChosenId(rows[index+1].studentId)}>Next</Button>
          <span className="text-sm text-muted-foreground">{index+1} / {rows.length}</span>
        </div>
        {student.total === null ? <p className="text-sm text-amber-600">Complete or reconcile the missing subject scores in the broadsheet before viewing this draft.</p> :
          preview.isError ? <div role="alert" className="text-sm">{preview.error instanceof Error ? preview.error.message : "Could not load report preview"} <Button variant="outline" onClick={() => void preview.refetch()}>Retry</Button></div> :
          reportTemplate.isError ? <div>Unable to load report template. <Button onClick={() => void reportTemplate.refetch()}>Retry</Button></div> : preview.isLoading || !preview.data || !reportTemplate.data ? <p>Loading report card…</p> : <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">Draft only. Missing comments, attendance or resumption date may appear blank or TBA.</span>
              <Button variant="outline" size="sm" disabled={preview.isFetching} onClick={() => void preview.refetch()}>Refresh</Button>
            </div>
            <iframe title="Draft student report card" sandbox="" className="w-full h-[78dvh] rounded border bg-white"
              srcDoc={generateReportCardHtml(preview.data.params, reportTemplate.data.template).replace('<button class="print-button" onclick="window.print()">Print Report Card</button>', '')} />
          </>}
      </>}
    </CardContent>
  </Card>;
}
