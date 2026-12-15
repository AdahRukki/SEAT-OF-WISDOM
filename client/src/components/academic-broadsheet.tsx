import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Cell = { subjectId: string; state: "complete" | "missing" | "not-registered" | "review"; total: number | null };
export type Broadsheet = { className: string; term: string; session: string; historical: boolean;
  subjects: { id: string; name: string; optional: boolean }[];
  rows: { studentId: string; displayId: string; name: string; cells: Cell[]; total: number | null; average: number | null; generated: boolean }[] };

export function AcademicBroadsheet({ classId, term, session, onPreview }: { classId: string; term: string; session: string; onPreview?: (id: string) => void }) {
  const [search, setSearch] = useState("");
  const [incompleteOnly, setIncompleteOnly] = useState(false);
  const enabled = !!classId && !!term && !!session;
  const query = useQuery<Broadsheet>({
    queryKey: ["/api/admin/academic-broadsheet", classId, term, session],
    queryFn: () => apiRequest("/api/admin/academic-broadsheet?" + new URLSearchParams({ classId, term, session })),
    enabled, staleTime: 0, refetchOnMount: "always",
  });
  const data = query.data;
  const rows = (data?.rows ?? []).filter(row =>
    (!incompleteOnly || row.total === null) &&
    (row.name + " " + row.displayId).toLowerCase().includes(search.trim().toLowerCase()));
  const complete = data?.rows.filter(r => r.total !== null).length ?? 0;
  const textForCell = (cell: Cell | undefined): string | number =>
    cell?.state === "complete" ? cell.total ?? "Missing" : cell?.state === "not-registered" ? "N/A" : cell?.state === "review" ? "Review" : "Missing";

  const exportExcel = async () => {
    if (!data || !rows.length) return;
    const XLSX = await import("xlsx");
    const sheet = XLSX.utils.aoa_to_sheet([
      ["SEAT OF WISDOM ACADEMY", data.className, data.term, data.session],
      ["Recorded scores – review only; not an issued report"],
      ["No.", "Student name", "Student ID", ...data.subjects.map(s => s.name), "Total", "Average (%)", "Report"],
      ...rows.map((row, i) => [i + 1, row.name, row.displayId,
        ...data.subjects.map(s => textForCell(row.cells.find(c => c.subjectId === s.id))),
        row.total ?? "", row.average ?? "", row.generated ? "Generated" : "Not generated"]),
    ]);
    sheet["!cols"] = [{ wch: 6 }, { wch: 32 }, { wch: 18 }, ...data.subjects.map(() => ({ wch: 18 })), { wch: 12 }, { wch: 14 }, { wch: 18 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "Broadsheet");
    XLSX.writeFile(workbook, ["Broadsheet", data.className, data.term, data.session].join("_").replace(/[^a-zA-Z0-9_-]/g, "_") + ".xlsx");
  };

  return <Card>
    <CardHeader className="pb-3">
      <CardTitle className="text-base">Academic broadsheet</CardTitle>
      <CardDescription>Review recorded subject totals before generating reports. No records are changed.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      {!enabled ? <p className="text-sm text-muted-foreground">Select one class, term and session above.</p> :
        query.isError ? <div role="alert" className="text-sm">Could not load results. <Button variant="outline" size="sm" onClick={() => void query.refetch()}>Retry</Button></div> :
        query.isLoading || !data ? <p className="text-sm">Loading broadsheet…</p> : <>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="font-medium">{data.className} · {data.term} · {data.session}</span>
            <span className="text-green-700 dark:text-green-400">{complete} / {data.rows.length} students with complete scores</span>
            <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>Refresh</Button>
          </div>
          {data.historical && <p className="text-xs text-muted-foreground">Historical roster is reconstructed from available records; students without historical evidence may be absent.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Input className="max-w-xs" placeholder="Search student name or ID" value={search} onChange={e => setSearch(e.target.value)} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={incompleteOnly} onChange={e => setIncompleteOnly(e.target.checked)} /> Incomplete only</label>
            <Button size="sm" variant="outline" disabled={!rows.length || query.isFetching} onClick={() => void exportExcel()}>Download Excel</Button>
          </div>
          <p className="text-xs text-muted-foreground">Missing = incomplete score; N/A = optional subject not registered; Review = unregistered subject with recorded marks. Totals and averages are shown only when all required scores are complete.</p>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-xs whitespace-nowrap">
              <thead className="bg-muted/70"><tr>
                <th className="p-2 text-left">No.</th><th className="p-2 text-left sticky left-0 bg-muted">Student</th>
                {data.subjects.map(s => <th key={s.id} className="p-2 text-center">{s.name}</th>)}
                <th className="p-2">Total</th><th className="p-2">Average %</th><th className="p-2">Report</th>
              </tr></thead>
              <tbody>{rows.map((row,i) => <tr key={row.studentId} className="border-t">
                <td className="p-2">{i+1}</td><td className="p-2 sticky left-0 bg-background">{onPreview ? <button type="button" className="font-medium text-primary text-left underline" onClick={() => onPreview(row.studentId)}>{row.name}</button> : <div className="font-medium">{row.name}</div>}<div className="text-muted-foreground">{row.displayId}</div></td>
                {data.subjects.map(s => { const cell = row.cells.find(c => c.subjectId === s.id); return <td key={s.id} className={"p-2 text-center tabular-nums " + (cell?.state === "missing" || cell?.state === "review" ? "text-amber-600" : "")}>{textForCell(cell)}</td>; })}
                <td className="p-2 text-center font-medium">{row.total ?? "—"}</td><td className="p-2 text-center">{row.average === null ? "—" : row.average.toFixed(2)}</td><td className="p-2 text-center">{row.generated ? "Generated" : "Pending"}</td>
              </tr>)}</tbody>
            </table>
            {!rows.length && <p className="p-6 text-center text-sm text-muted-foreground">No students match this selection.</p>}
          </div>
        </>}
    </CardContent>
  </Card>;
}
