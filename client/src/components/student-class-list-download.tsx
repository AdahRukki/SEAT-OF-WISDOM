import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";
import { schoolQueryUrl } from "@/lib/school-query-url";
import { useToast } from "@/hooks/use-toast";
import { groupStudentClassLists, downloadStudentClassLists } from "@/lib/student-class-list";

type Props = { schoolId: string; schoolName: string; selectedClassId?: string; classes: {id:string;name:string;sortOrder?:number|null}[] };
export function StudentClassListDownload({schoolId,schoolName,selectedClassId,classes}:Props) {
  const [open,setOpen]=useState(false);
  const [selection,setSelection]=useState("all");
  const [busy,setBusy]=useState<"pdf"|"excel"|null>(null);
  const {toast}=useToast();
  const download=async(format:"pdf"|"excel")=>{
    setBusy(format);
    try {
      // A fresh school-scoped response, not a potentially partial search result.
      const roster=await apiRequest(schoolQueryUrl("/api/admin/students",schoolId));
      const currentClasses=await apiRequest(schoolQueryUrl("/api/admin/classes",schoolId));
      if(!Array.isArray(roster)||!Array.isArray(currentClasses))throw new Error("Could not load the complete school roster");
      const groups=groupStudentClassLists(roster,currentClasses,selection);
      await downloadStudentClassLists(schoolName,groups,format);
      toast({title:"Student list downloaded",description:groups.length+" class(es) included"});
      setOpen(false);
    }catch(error){toast({title:"Download failed",description:error instanceof Error?error.message:"Please try again",variant:"destructive"});}
    finally{setBusy(null);}
  };
  return <>
    <Button variant="outline" type="button" disabled={!schoolId||!classes.length} onClick={()=>{setSelection(selectedClassId||"all");setOpen(true);}} data-testid="download-student-class-list"><Download className="h-4 w-4 mr-2"/>Download Student List</Button>
    <Dialog open={open} onOpenChange={value=>{if(!busy)setOpen(value);}}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Download Student List</DialogTitle><DialogDescription>Active students in {schoolName}. Names and student IDs only. Each class has its own PDF pages or Excel sheet.</DialogDescription></DialogHeader>
        <Label htmlFor="student-list-class">Class</Label>
        <select id="student-list-class" className="w-full rounded border bg-background p-2 text-sm" value={selection} disabled={!!busy} onChange={e=>setSelection(e.target.value)}>
          <option value="all">All Classes</option>
          {classes.map(cls=><option key={cls.id} value={cls.id}>{cls.name}</option>)}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <Button disabled={!!busy} onClick={()=>void download("pdf")}>{busy==="pdf"?"Preparing…":"Download PDF"}</Button>
          <Button variant="outline" disabled={!!busy} onClick={()=>void download("excel")}>{busy==="excel"?"Preparing…":"Download Excel"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
