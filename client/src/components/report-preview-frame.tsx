import { useQuery } from "@tanstack/react-query";
import { generateReportCardHtml, type ReportCardParams, type ReportTemplateId } from "@/lib/report-card-template";
import { resolveReportLogo } from "@/lib/report-card-assets";

export function ReportPreviewFrame({ params, template, className, title }: {
  params: ReportCardParams; template: ReportTemplateId; className?: string; title: string;
}) {
  const logo = useQuery({
    queryKey: ["report-preview-logo", params.logoUrl || ""],
    queryFn: () => resolveReportLogo(params.logoUrl),
    staleTime: 60_000, retry: false,
  });
  if (logo.isLoading || !logo.data) return <div className={className + " grid place-items-center text-sm text-muted-foreground"} role="status">Preparing report preview…</div>;
  return <iframe title={title} sandbox="" className={className} srcDoc={
    generateReportCardHtml({ ...params, logoUrl: logo.data }, template)
      .replace('<button class="print-button" onclick="window.print()">Print Report Card</button>', '')
  } />;
}
