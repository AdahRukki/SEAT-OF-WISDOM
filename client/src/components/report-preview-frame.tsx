import { REPORT_CONTACT_QUERY, loadReportContact } from "@/lib/report-contact-query";
import { useQuery } from "@tanstack/react-query";
import type { ReportCardParams, ReportTemplateId } from "@/lib/report-card-template";
import { renderReportPage, printRenderedReportPage } from "@/lib/report-page-renderer";
import { Button } from "@/components/ui/button";
import { Printer } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

export function ReportPreviewFrame({ params, template, className, title }: {
  params: ReportCardParams; template: ReportTemplateId; className?: string; title: string;
}) {
  const { toast } = useToast();
  const contact = useQuery({ queryKey: REPORT_CONTACT_QUERY, queryFn: loadReportContact, staleTime: 15000, refetchInterval: 15000, refetchOnWindowFocus: true });
  const page = useQuery({
    queryKey: ["a4-report-preview", params, template, contact.data],
    queryFn: () => {
      if (!contact.data) throw new Error("School contact details are unavailable");
      return renderReportPage({ ...params, reportContact: contact.data }, template);
    },
    enabled: !!contact.data && !contact.isError,
    staleTime: 60_000, gcTime: 0, retry: false,
  });
  return <div className={(className || "") + " flex flex-col overflow-hidden"}>
    <div className="shrink-0 flex items-center justify-between gap-2 border-b p-2 bg-background">
      <span className="text-xs text-muted-foreground">A4 portrait · 210 × 297 mm · 8 mm margins</span>
      <Button size="sm" variant="outline" disabled={!page.data || page.isFetching || contact.isError || contact.isFetching} onClick={() => {
        if (page.data && !printRenderedReportPage(page.data)) toast({ title: "Allow pop-ups to print this report", description: "Or use Download PDF and print at actual size.", variant: "destructive" });
      }}><Printer className="h-4 w-4" /> Print report</Button>
    </div>
    {contact.isError ? <div className="p-3 text-sm" role="alert">Unable to load school contact details. <Button variant="outline" onClick={() => void contact.refetch()}>Retry</Button></div> : page.isError ? <div className="p-3 text-sm" role="alert">Unable to render the A4 report. <Button variant="outline" onClick={() => void page.refetch()}>Retry</Button></div> :
      !page.data ? <div className="flex-1 grid place-items-center text-sm text-muted-foreground" role="status">Preparing A4 report…</div> :
      <div className="flex-1 min-h-0 overflow-auto bg-muted p-2 sm:p-4">
        {page.data.belowTargetFontSize && <p className="mx-auto mb-2 max-w-[794px] text-xs text-amber-700" role="status">This report has extra content and has been scaled to one A4 page. Some text may print below 8 pt; review before printing.</p>}
        <img src={page.data.dataUrl} alt={title} className="block w-full max-w-[794px] h-auto mx-auto bg-white shadow-sm" style={{ aspectRatio: "210 / 297" }} />
      </div>}
  </div>;
}
