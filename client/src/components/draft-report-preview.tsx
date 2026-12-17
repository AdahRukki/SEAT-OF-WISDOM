import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { ReportCardParams } from "@/lib/report-card-template";
import { REPORT_TEMPLATES, reportTemplateId } from "@shared/report-templates";
import { ReportPreviewFrame } from "./report-preview-frame";
import { ReportPreviewNavigator, ReportPreviewActions } from "./report-preview-controls";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { saveOfficialReportsAsA4Pdf } from "@/lib/bulk-report-pdf";
import { useToast } from "@/hooks/use-toast";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { Broadsheet } from "./academic-broadsheet";

export function DraftReportPreview({ classId, term, session, initialStudentId }: {
  classId: string; term: string; session: string; initialStudentId?: string;
}) {
  const { toast } = useToast();
  const [focused, setFocused] = useState(false);
  const [downloading, setDownloading] = useState(false);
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
  const downloadDraft = async () => {
    if (!student || !preview.data || preview.isFetching || downloading) return;
    setDownloading(true);
    try {
      const params = preview.data.params;
      const result = await saveOfficialReportsAsA4Pdf([{
        reportId: studentId, studentName: params.studentName, className: params.className,
        term: params.term, session: params.session, version: 0, params,
      }], "Draft_Report_" + params.studentName + "_" + params.term + "_" + params.session, undefined, reportTemplateId(params.templateId));
      if (result.smallPrint.length) toast({ title: "Review print readability", description: "This draft fits one A4 page, but some text may be below 8 pt." });
    } catch (error: any) {
      toast({ title: "PDF download failed", description: error?.message || "Try again", variant: "destructive" });
    } finally { setDownloading(false); }
  };

  const previewBody = <div className={focused ? "flex h-full min-h-0 flex-col gap-3" : "space-y-3"}>
    {!enabled ? <p>Choose a class, term and session.</p> : roster.isError ? <div>Could not load class roster. <Button onClick={() => void roster.refetch()} variant="outline">Retry</Button></div> : roster.isLoading ? <p>Loading students…</p> : !student ? <p>No students found for this period.</p> : <>
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
        <ReportPreviewNavigator students={rows.map(row => ({id: row.studentId, label: row.name + " (" + row.displayId + ")"}))} selectedId={studentId} onSelect={setChosenId} disabled={downloading} />
        <ReportPreviewActions focused={focused} onToggleFocus={() => setFocused(!focused)} onDownload={() => void downloadDraft()} downloading={downloading} downloadDisabled={student.total === null || !preview.data || preview.isFetching || preview.isError} />
      </div>
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">Draft preview only — downloading does not publish or generate an official report. {preview.data?.params.templateId && "Template: " + REPORT_TEMPLATES.find(t => t.id === preview.data?.params.templateId)?.name}</span>
        <Button variant="outline" size="sm" disabled={preview.isFetching || downloading || student.total === null} onClick={() => void preview.refetch()}>Refresh</Button>
      </div>
      {student.total === null ? <p className="text-sm text-amber-600">Complete or reconcile the missing subject scores in the broadsheet before viewing this draft.</p> :
        preview.isError ? <div role="alert" className="text-sm">{preview.error instanceof Error ? preview.error.message : "Could not load report preview"} <Button variant="outline" onClick={() => void preview.refetch()}>Retry</Button></div> :
        preview.isLoading || !preview.data ? <p>Loading report card…</p> :
        <ReportPreviewFrame title="Draft student report card" params={preview.data.params} template={reportTemplateId(preview.data.params.templateId)} className={focused ? "w-full min-h-0 flex-1 rounded border bg-white" : "w-full h-[78dvh] rounded border bg-white"} />}
    </>}
  </div>;

  return <Card>
    <CardHeader><CardTitle>Report card preview</CardTitle>
      <CardDescription>Draft for review only. Uses the academy's selected report template.</CardDescription></CardHeader>
    <CardContent>{focused ? <p className="text-sm text-muted-foreground">Full-page preview is open.</p> : previewBody}</CardContent>
    <Dialog open={focused} onOpenChange={open => { if (!downloading) setFocused(open); }}>
      <DialogContent className="flex h-[100dvh] max-h-none w-[100vw] max-w-none flex-col gap-2 overflow-hidden rounded-none p-3 sm:rounded-none sm:p-4">
        <div className="shrink-0 pr-9"><DialogTitle>Report card preview</DialogTitle><DialogDescription>Review and navigate the current class without leaving full-page mode.</DialogDescription></div>
        <div className="flex-1 min-h-0">{focused && previewBody}</div>
      </DialogContent>
    </Dialog>
  </Card>;
}
