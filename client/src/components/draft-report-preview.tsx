import { useRef, useState } from "react";
import { draftPrintKey, type DraftPrintEntry } from "@shared/report-print-queue";
import { ReportPrintQueue } from "./report-print-queue";
import { compareStudentIdNumbers } from "@shared/student-id-order";
import { matchesStudentDisplayNameOrId } from "@shared/student-name";
import { Input } from "@/components/ui/input";
import { Search, Printer } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { ReportCardParams } from "@/lib/report-card-template";
import { REPORT_TEMPLATES, reportTemplateId } from "@shared/report-templates";
import { ReportPreviewFrame } from "./report-preview-frame";
import { ReportPreviewNavigator, ReportPreviewActions } from "./report-preview-controls";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { openBatchReportPrintWindow, saveOfficialReportsAsA4Pdf, exportReportBatches, type OfficialReportExport } from "@/lib/bulk-report-pdf";
import { requestReportExport } from "@/lib/report-export-request";
import { tryServerReportPdf } from "@/lib/server-report-pdf";
import { mapReportGroups, orderReportBatch, streamReportBatches } from "@shared/report-export-batches";
import { useToast } from "@/hooks/use-toast";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { Broadsheet } from "./academic-broadsheet";

export function DraftReportPreview({ classId, term, session, initialStudentId, selectedRows, updateQueue, clearQueue, onBusyChange }: {
  classId: string; term: string; session: string; initialStudentId?: string;
  selectedRows: DraftPrintEntry[];
  updateQueue: (entries: DraftPrintEntry[], checked: boolean) => void;
  clearQueue: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const { toast } = useToast();
  const [focused, setFocused] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [batchOpen, setBatchOpen] = useState(selectedRows.length > 0);
  const [batchSearch, setBatchSearch] = useState("");
  const batchSelection = new Set(selectedRows.map(draftPrintKey));
  const [batchProgress, setBatchProgress] = useState("");
  const exportLock = useRef(false);
  const enabled = !!classId && !!term && !!session;
  const [chosenId, setChosenId] = useState(initialStudentId || "");
  const roster = useQuery<Broadsheet>({
    queryKey: ["/api/admin/academic-broadsheet", classId, term, session],
    queryFn: () => apiRequest("/api/admin/academic-broadsheet?" + new URLSearchParams({ classId, term, session })),
    enabled, staleTime: 0, refetchOnMount: "always",
  });
  const rows = [...(roster.data?.rows ?? [])].sort((a,b) => compareStudentIdNumbers(a.displayId,b.displayId) || a.name.localeCompare(b.name) || a.studentId.localeCompare(b.studentId));
  const visibleRows = rows.filter(row => matchesStudentDisplayNameOrId(row.name, row.displayId, batchSearch));
  const visibleReadyRows = visibleRows.filter(row => row.total !== null);
  const toEntry = (row: Broadsheet["rows"][number]): DraftPrintEntry => ({
    studentId:row.studentId, displayId:row.displayId, name:row.name, classId,
    className:roster.data?.className || classId,
  });
  const toggleBatch = (row: Broadsheet["rows"][number], checked:boolean) => updateQueue([toEntry(row)],checked);
  const currentClassCount = selectedRows.filter(row => row.classId === classId).length;
  const student = rows.find(row => row.studentId === chosenId) ?? rows[0];
  const studentId = student?.studentId || "";
  const preview = useQuery<{ params: ReportCardParams }>({
    queryKey: ["/api/admin/report-card-preview", classId, term, session, studentId],
    queryFn: () => apiRequest("/api/admin/report-card-preview?" + new URLSearchParams({ classId, term, session, studentId })),
    enabled: enabled && !!studentId && !roster.isError && student?.total !== null,
    staleTime: 0, refetchOnMount: "always",
  });
  const downloadDraft = async () => {
    if (!student || !preview.data || preview.isFetching || exportLock.current) return;
    exportLock.current = true;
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
    } finally { exportLock.current = false; setDownloading(false); }
  };

  const downloadSelectedDrafts = async (print = false) => {
    if (!term || !session || !selectedRows.length || exportLock.current) return;
    exportLock.current = true;
    setDownloading(true);
    onBusyChange(true);
    setBatchProgress("Preparing selected reports…");
    let printWindow: Window | undefined;
    try {
      if (print) printWindow = openBatchReportPrintWindow();
      const batches = streamReportBatches(selectedRows, async rows => {
        const grouped = new Map<string, DraftPrintEntry[]>();
        for (const row of rows) {
          const group = grouped.get(row.classId) ?? [];
          group.push(row);
          grouped.set(row.classId, group);
        }
        const groups = await mapReportGroups([...grouped.entries()], async ([classId, group]) => {
          const response = await requestReportExport<{ reports: { studentId: string; params: ReportCardParams }[] }>(
            "/api/admin/report-card-preview-batch?" + new URLSearchParams({ classId, term, session, studentIds: group.map(row => row.studentId).join(",") })
          );
          const ordered = orderReportBatch(group.map(row => row.studentId), response.reports ?? [], report => report.studentId);
          return ordered.map((report, index): OfficialReportExport => {
            const params = report.params;
            if (!params || !Array.isArray(params.subjects)) throw new Error("Report is unavailable for " + group[index].name);
            return { reportId: draftPrintKey(group[index]), studentName: params.studentName, className: params.className, term: params.term, session: params.session, version: 0, params };
          });
        });
        return orderReportBatch(rows.map(draftPrintKey), groups.flat(), report => report.reportId);
      });
      const filename = "Draft_Reports_" + (new Set(selectedRows.map(row=>row.classId)).size===1 ? selectedRows[0].className : "Multiple_Classes") + "_" + term + "_" + session;
      const fast = await tryServerReportPdf({kind:"draft",term,session,students:selectedRows.map(({classId,studentId})=>({classId,studentId}))},
        {filename,count:selectedRows.length,printWindow,onProgress:setBatchProgress});
      const smallPrintCount = fast ? fast.smallPrintCount : (await exportReportBatches(batches, selectedRows.length, filename,
        { onProgress: setBatchProgress, useReportTemplates: true, printWindow })).smallPrint.length;
      toast({ title: print ? "Selected reports ready to print" : "Selected reports downloaded", description: `${selectedRows.length} A4 pages. ${print ? (fast ? "Print all pages from the combined PDF viewer." : "Use the browser print dialog or the Print reports button in the new window.") : "Open the PDF and print all pages together."}${smallPrintCount ? " Review small text on " + smallPrintCount + " report(s)." : ""}` });
    } catch (error: any) {
      if (printWindow && !printWindow.closed) printWindow.close();
      toast({ title: print ? "Batch printing failed" : "Batch download failed", description: (error?.message || "Try again") + ". No partial batch was prepared.", variant: "destructive" });
    } finally { exportLock.current = false; setDownloading(false); setBatchProgress(""); onBusyChange(false); }
  };

  const batchPanel = (
      <div className="shrink-0 rounded-md border p-2 space-y-2" data-testid="draft-batch-print">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" size="sm" variant="outline" disabled={downloading} onClick={() => setBatchOpen(!batchOpen)} aria-expanded={batchOpen}>{batchOpen ? "Hide selection" : "Select reports for batch printing"}</Button>
          <span className="text-xs text-muted-foreground" aria-live="polite">{selectedRows.length} queued · {currentClassCount} in this class</span>
          <Button type="button" size="sm" variant="outline" disabled={downloading || !selectedRows.length} onClick={() => void downloadSelectedDrafts()}>{batchProgress || `Download selected A4 PDF (${selectedRows.length})`}</Button>
          <Button type="button" size="sm" data-testid="draft-print-selected" disabled={downloading || !selectedRows.length} onClick={() => void downloadSelectedDrafts(true)}><Printer className="mr-1.5 h-4 w-4" />Print Selected ({selectedRows.length})</Button>
        </div>
        <ReportPrintQueue items={selectedRows.map(row=>({id:draftPrintKey(row),name:row.name,displayId:row.displayId,classId:row.classId,className:row.className}))} disabled={downloading} onRemove={id=>updateQueue(selectedRows.filter(row=>draftPrintKey(row)===id),false)} />
        {batchOpen && <>
          <div className="flex items-center gap-2"><div className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input type="search" className="pl-9 min-h-10" placeholder="Search by name or student ID…" aria-label="Search students for batch printing" data-testid="draft-batch-search" value={batchSearch} onChange={event => setBatchSearch(event.target.value)} disabled={downloading} /></div>{batchSearch && <Button type="button" size="sm" variant="ghost" disabled={downloading} onClick={() => setBatchSearch("")}>Clear search</Button>}</div>
          <div className="flex flex-wrap items-center gap-2"><Button type="button" size="sm" variant="outline" disabled={downloading || roster.isFetching || roster.isError || !visibleReadyRows.length} onClick={() => updateQueue(visibleReadyRows.map(toEntry),true)}>{batchSearch.trim() ? "Select all matching ready" : "Select all ready"}</Button><Button type="button" size="sm" variant="ghost" disabled={downloading || !batchSelection.size} onClick={clearQueue}>Clear selection</Button><span className="text-xs text-muted-foreground" aria-live="polite">{visibleRows.length} of {rows.length} students</span></div>
          <div className="max-h-[25vh] overflow-y-auto divide-y" aria-label="Choose reports to print">{!enabled ? <p className="py-3 text-sm text-muted-foreground">Choose a class to add students.</p> : roster.isFetching ? <p className="py-3 text-sm text-muted-foreground">Loading class students…</p> : roster.isError ? <p className="py-3 text-sm text-destructive">Class roster unavailable.</p> : visibleRows.length === 0 && <p className="py-3 text-sm text-muted-foreground">No students match your search.</p>}{visibleRows.map(row => <label key={row.studentId} className="flex items-center gap-2 py-2 text-sm"><input type="checkbox" className="h-4 w-4 shrink-0" checked={batchSelection.has(draftPrintKey(toEntry(row)))} disabled={downloading || roster.isFetching || roster.isError || (row.total === null && !batchSelection.has(draftPrintKey(toEntry(row))))} onChange={event => toggleBatch(row,event.target.checked)} /><span className="min-w-0 flex-1 break-words">{row.displayId} — {row.name}</span>{row.total === null && <span className="text-xs text-amber-600">Incomplete</span>}</label>)}</div>
          <p className="text-xs text-muted-foreground">Switch classes or search again to add to this queue. One A4 page per selected report, in ID order. Incomplete reports cannot be added. No reports are generated or published.</p>
        </>}
      </div>
  );
  const previewBody = <div className={focused ? "flex h-full min-h-0 flex-col gap-3" : "space-y-3"}>
    {batchPanel}
    {!enabled ? <p>Choose a class, term and session.</p> : roster.isError ? <div>Could not load class roster. <Button onClick={() => void roster.refetch()} variant="outline">Retry</Button></div> : roster.isLoading ? <p>Loading students…</p> : !student ? <p>No students found for this period.</p> : <>
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
        <ReportPreviewNavigator students={rows.map(row => ({id: row.studentId, label: row.displayId + " — " + row.name}))} selectedId={studentId} onSelect={setChosenId} disabled={downloading} />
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
