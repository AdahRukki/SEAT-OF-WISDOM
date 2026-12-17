import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { groupStudentClassLists, createStudentClassListFile, type ClassListStudent } from "@/lib/student-class-list";

type Props = { schoolId: string; schoolName: string; selectedClassId?: string; classes: {id:string;name:string;sortOrder?:number|null}[]; students: ClassListStudent[]; ready: boolean; loading: boolean };
export function StudentClassListDownload({schoolId,schoolName,selectedClassId,classes,students,ready,loading}:Props) {
  const [open,setOpen]=useState(false);
  const [selection,setSelection]=useState("all");
  const [file,setFile]=useState<{url:string;filename:string}|null>(null);
  const [error,setError]=useState("");
  const {toast}=useToast();
  // Keep the file available until the dialog is closed or a new file is generated.
  useEffect(()=>()=>{if(file)URL.revokeObjectURL(file.url);},[file]);
  const groups=groupStudentClassLists(students,classes,selection);
  const total=groups.reduce((count,group)=>count+group.students.length,0);
  const preview=groups.flatMap(group=>group.students.slice(0,3).map(student=>({...student,className:group.className}))).slice(0,3);
  const download=(format:"pdf"|"excel")=>{
    setError("");
    setFile(null);
    try {
      if(!ready)throw new Error("The school roster has not finished loading. Retry loading students first.");
      if(!groups.length)throw new Error("No classes available. Choose a class or All Classes.");
      // Use the complete, already loaded Students tab roster. No duplicate
      // network requests or dynamic imports after the user's download click.
      const result=createStudentClassListFile(schoolName,groups,format);
      if(!result.blob.size)throw new Error("The generated file is empty.");
      const url=URL.createObjectURL(result.blob);
      setFile({url,filename:result.filename});
      const link=document.createElement("a");
      link.href=url;link.download=result.filename;
      document.body.appendChild(link);
      try{link.click();}finally{link.remove();}
    }catch(err){
      const message=err instanceof Error?err.message:"Unable to generate the student list";
      setError(message);
      toast({title:"Student list download failed",description:message,variant:"destructive"});
    }
  };
  return <>
    <Button variant="outline" type="button" disabled={!schoolId||!classes.length} onClick={()=>{setSelection(classes.some(cls=>cls.id===selectedClassId)?selectedClassId!:"all");setError("");setFile(null);setOpen(true);}} data-testid="download-student-class-list"><Download className="h-4 w-4 mr-2"/>Download Student List</Button>
    <Dialog open={open} onOpenChange={value=>{setOpen(value);if(!value){setFile(null);setError("");}}}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Download Student List</DialogTitle><DialogDescription>Active students in {schoolName}. Names are displayed surname first (Last Name, First Name, Middle Name), followed by student ID. Each class has its own PDF pages or Excel sheet.</DialogDescription></DialogHeader>
        <Label htmlFor="student-list-class">Class</Label>
        <select id="student-list-class" className="w-full rounded border bg-background p-2 text-sm" value={selection} onChange={e=>{setSelection(e.target.value);setFile(null);setError("");}}>
          <option value="all">All Classes</option>
          {classes.map(cls=><option key={cls.id} value={cls.id}>{cls.name}</option>)}
        </select>
        <p className="text-sm text-muted-foreground" role="status">{loading?"Loading the school roster…":!ready?"Student data unavailable. Close this dialog and retry loading the Students tab.":total+" active students · "+groups.length+" class(es)"}</p>
        {ready && preview.length>0 && <div className="rounded-md border overflow-hidden text-sm" data-testid="student-list-name-preview">
          <p className="px-3 py-2 font-medium bg-muted/50">Preview · Surname first</p>
          <table className="w-full text-xs"><thead><tr className="border-b"><th className="text-left px-3 py-2">Student name</th><th className="text-left px-3 py-2">Student ID</th></tr></thead><tbody>
            {preview.map((student,i)=><tr key={student.studentId+"-"+i} className="border-b last:border-0"><td className="px-3 py-2 break-words">{student.name}</td><td className="px-3 py-2 break-all">{student.studentId}</td></tr>)}
          </tbody></table>
        </div>}
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" disabled={!ready||!groups.length} onClick={()=>download("pdf")}>Download PDF</Button>
          <Button type="button" variant="outline" disabled={!ready||!groups.length} onClick={()=>download("excel")}>Download Excel</Button>
        </div>
        {error&&<p role="alert" className="text-sm text-destructive break-words">{error}</p>}
        {file&&<div className="rounded-md border p-3 space-y-2 text-sm">
          <p className="font-medium">File ready</p>
          <p className="text-xs text-muted-foreground break-all">{file.filename}</p>
          <a href={file.url} download={file.filename} className="inline-flex items-center gap-2 font-semibold text-primary underline" data-testid="student-list-download-link"><Download className="h-4 w-4"/>Tap to save file</a>
          <p className="text-xs text-muted-foreground">Use this link if the automatic download did not start.</p>
          {file.filename.endsWith(".pdf")&&<a href={file.url} target="_blank" rel="noopener noreferrer" className="block text-primary underline">Open PDF</a>}
        </div>}
      </DialogContent>
    </Dialog>
  </>;
}
