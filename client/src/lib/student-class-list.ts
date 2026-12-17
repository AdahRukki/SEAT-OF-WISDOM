import { jsPDF } from "jspdf";
import * as XLSX from "xlsx";

type NameFields = { firstName?: string | null; middleName?: string | null; lastName?: string | null };
export type ClassListStudent = NameFields & { id: string; studentId: string; classId: string | null; user?: (NameFields & { isActive?: boolean | null }) | null; status?: string | null };

// Keep the export independent of any other display-name formatter in the
// production branch. The stored lastName field is the surname, not a token
// guessed from a previously formatted full name.
export function formatClassListName(student: ClassListStudent): string {
  const field = (key: keyof NameFields) => student.user?.[key]?.trim() || student[key]?.trim() || "";
  return [field("lastName"), field("firstName"), field("middleName")].filter(Boolean).join(" ") || "Name not recorded";
}
type Class = { id: string; name: string; sortOrder?: number | null };
export type ClassListGroup = { classId: string; className: string; students: { name: string; studentId: string }[] };

export function groupStudentClassLists(students: ClassListStudent[], classes: Class[], selectedClass: string): ClassListGroup[] {
  const selected = classes.filter(cls => selectedClass === "all" || cls.id === selectedClass)
    .sort((a,b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));
  const unique = [...new Map(students.filter(student => student.user?.isActive !== false && (!student.status || student.status === "active")).map(student => [student.id,student])).values()];
  return selected.map(cls => ({
    classId: cls.id, className: cls.name,
    students: unique.filter(student => student.classId === cls.id).map(student => ({
      name: formatClassListName(student), studentId: student.studentId,
    })).sort((a,b) => a.studentId.localeCompare(b.studentId, undefined, {numeric:true}) || a.name.localeCompare(b.name)),
  }));
}

function filename(school: string, groups: ClassListGroup[]) {
  return (school + "_" + (groups.length === 1 ? groups[0].className : "All_Classes") + "_Student_List").replace(/[^A-Za-z0-9_-]+/g, "_");
}

export function createStudentClassListFile(school: string, groups: ClassListGroup[], format: "pdf" | "excel"): { blob: Blob; filename: string } {
  if (!groups.length) throw new Error("No classes available for this selection");
  if (format === "excel") {
    const book = XLSX.utils.book_new();
    for (const group of groups) {
      const sheet = XLSX.utils.aoa_to_sheet([
        ["SEAT OF WISDOM ACADEMY"], [school], [group.className], ["Total students", group.students.length], [],
        ["S/N","Student Name","Student ID"],
        ...group.students.map((student,i) => [i+1,student.name,student.studentId]),
      ]);
      sheet["!cols"] = [{wch:7},{wch:45},{wch:24}];
      const base = group.className.replace(/[\\/:?*\[\]]/g,"_").slice(0,31) || "Class";
      let name = base, suffix = 2;
      while (book.SheetNames.includes(name)) { const tail = "_" + suffix++; name = base.slice(0,31-tail.length) + tail; }
      XLSX.utils.book_append_sheet(book,sheet,name);
    }
    const bytes = XLSX.write(book,{bookType:"xlsx",type:"array"}) as ArrayBuffer;
    return {blob:new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),filename:filename(school,groups)+".xlsx"};
  }
  const doc = new jsPDF({orientation:"portrait",unit:"mm",format:"a4"});
  const left=12, right=198, bottom=282, cols=[left,left+12,right-48,right];
  let pages=0;
  for (const group of groups) {
    let y=0;
    const newPage = () => {
      if (pages++) doc.addPage("a4","portrait");
      doc.setFont("helvetica","bold"); doc.setFontSize(14);
      doc.text("SEAT OF WISDOM ACADEMY",105,17,{align:"center"});
      doc.setFont("helvetica","normal"); doc.setFontSize(10);
      doc.text(school,105,23,{align:"center"});
      doc.setFont("helvetica","bold"); doc.setFontSize(11);
      doc.text(group.className + " — STUDENT LIST",105,29,{align:"center"});
      doc.setFont("helvetica","normal"); doc.setFontSize(9);
      doc.text("Total students: "+group.students.length,left,35);
      y=39;
      doc.setFillColor(235);doc.setDrawColor(65);doc.setLineWidth(.2);
      doc.rect(left,y,right-left,8,"FD");
      for(const x of cols.slice(1,-1))doc.line(x,y,x,y+8);
      doc.setFont("helvetica","bold");doc.setFontSize(10);
      ["S/N","STUDENT NAME","STUDENT ID"].forEach((label,i)=>doc.text(label,cols[i]+2,y+5.2));
      y+=8;
    };
    newPage();
    doc.setFont("helvetica","normal");
    if (!group.students.length) { doc.text("No active students",left+2,y+6); continue; }
    group.students.forEach((student,i)=>{
      doc.setFont("helvetica","normal");doc.setFontSize(10);
      const nameLines:string[]=doc.splitTextToSize(student.name,cols[2]-cols[1]-4);
      const idLines:string[]=doc.splitTextToSize(student.studentId,cols[3]-cols[2]-4);
      const height=Math.max(6.5,Math.max(nameLines.length,idLines.length)*4.5+2.5);
      if(y+height>bottom){newPage();doc.setFont("helvetica","normal");doc.setFontSize(10);}
      doc.rect(left,y,right-left,height);
      for(const x of cols.slice(1,-1))doc.line(x,y,x,y+height);
      doc.text(String(i+1),cols[0]+2,y+4.6);
      doc.text(nameLines,cols[1]+2,y+4.6,{lineHeightFactor:1.25});
      doc.text(idLines,cols[2]+2,y+4.6,{lineHeightFactor:1.25});
      y+=height;
    });
  }
  const total=doc.getNumberOfPages();
  for(let i=1;i<=total;i++){doc.setPage(i);doc.setFont("helvetica","normal");doc.setFontSize(8);doc.text("Page "+i+" of "+total,105,290,{align:"center"});}
  return {blob:doc.output("blob"),filename:filename(school,groups)+".pdf"};
}
