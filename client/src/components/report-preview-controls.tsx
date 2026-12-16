import { ChevronLeft, ChevronRight, Download, Maximize2, Minimize2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ReportPreviewNavigator({ students, selectedId, onSelect, disabled }: {
  students: { id: string; label: string }[];
  selectedId: string; onSelect: (id: string) => void; disabled?: boolean;
}) {
  const index = students.findIndex(student => student.id === selectedId);
  if (index < 0) return null;
  return <div className="flex flex-wrap items-center gap-2 min-w-0" data-testid="report-preview-navigation">
    <Button size="sm" variant="outline" aria-label="Previous student" disabled={disabled || index === 0} onClick={() => onSelect(students[index - 1].id)}><ChevronLeft className="h-4 w-4" /><span className="hidden sm:inline">Previous</span></Button>
    <select aria-label="Choose student report" disabled={disabled} className="min-w-0 flex-1 max-w-full rounded border bg-background p-2 text-sm" value={selectedId} onChange={event => onSelect(event.target.value)}>
      {students.map(student => <option key={student.id} value={student.id}>{student.label}</option>)}
    </select>
    <Button size="sm" variant="outline" aria-label="Next student" disabled={disabled || index >= students.length - 1} onClick={() => onSelect(students[index + 1].id)}><span className="hidden sm:inline">Next</span><ChevronRight className="h-4 w-4" /></Button>
    <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">{index + 1} / {students.length}</span>
  </div>;
}

export function ReportPreviewActions({ focused, onToggleFocus, onDownload, downloading, downloadDisabled, focusDisabled }: {
  focused: boolean; onToggleFocus: () => void; onDownload: () => void; downloading?: boolean; downloadDisabled?: boolean; focusDisabled?: boolean;
}) {
  return <div className="flex flex-wrap items-center gap-2 shrink-0">
    <Button size="sm" variant="outline" disabled={focusDisabled} onClick={onToggleFocus} data-testid="report-preview-focus">
      {focused ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
      {focused ? "Exit full page" : "Full page"}
    </Button>
    <Button size="sm" disabled={downloadDisabled || downloading} onClick={onDownload} data-testid="report-preview-download">
      <Download className="h-4 w-4" />{downloading ? "Preparing PDF…" : "Download PDF"}
    </Button>
  </div>;
}
