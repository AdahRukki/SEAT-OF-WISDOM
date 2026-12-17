import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formatStudentName} from '../../shared/student-name';
test('student names retain all parts, accents and hyphens in surname-first order',()=>{
 assert.equal(formatStudentName({firstName:' Ada ',middleName:' Chidinma-Grace ',lastName:' Éze '}),'Éze Ada Chidinma-Grace');
});
test('legacy students without middle names and unavailable profiles remain readable',()=>{
 assert.equal(formatStudentName({firstName:'Ada',lastName:'Eze',middleName:null}),'Eze Ada');
 assert.equal(formatStudentName({firstName:'Ada',lastName:'Eze',middleName:'  '}),'Eze Ada');
 assert.equal(formatStudentName(null),'');
});

test("finance search accepts first-name or surname order and public ID", async () => {
  const { matchesStudentNameOrId } = await import("../../shared/student-name");
  const person = {firstName:"Ada",middleName:"Grace",lastName:"Okeke"};
  for(const query of ["Ada Okeke","Okeke Ada"," grace ADA ","SOWA/26/1234",""]) assert.ok(matchesStudentNameOrId(person,"SOWA/26/1234",query));
  assert.ok(!matchesStudentNameOrId(person,"SOWA/26/1234","John"));
});
test("student list groups active students by class and sorts by student ID", async () => {
  const { groupStudentClassLists } = await import("../../client/src/lib/student-class-list");
  const classes=[{id:"b",name:"Basic 2",sortOrder:2},{id:"a",name:"Basic 1",sortOrder:1}];
  const students=[
    {id:"1",studentId:"SOWA/26/10",classId:"a",user:{firstName:"Ada",middleName:"Grace",lastName:"Okeke",isActive:true}},
    {id:"2",studentId:"SOWA/26/2",classId:"a",user:{firstName:"John",lastName:"Obi",isActive:true}},
    {id:"3",studentId:"SOWA/26/3",classId:"b",user:{isActive:false}},
  ];
  const result=groupStudentClassLists(students,classes,"all");
  assert.deepEqual(result.map(g=>g.classId),["a","b"]);
  assert.deepEqual(result[0].students.map(s=>s.studentId),["SOWA/26/2","SOWA/26/10"]);
  assert.deepEqual(result[0].students.map(s=>s.name),["Obi John","Okeke Ada Grace"]);
  assert.equal(result[1].students.length,0);
  assert.equal(groupStudentClassLists(students,classes,"a").length,1);
});

test("student class list creates real PDF and XLSX blobs for one and multiple classes", async () => {
  const { createStudentClassListFile } = await import("../../client/src/lib/student-class-list");
  const groups = [{classId:"a",className:"Basic 1",students:[{name:"Okeke Ada",studentId:"SOWA/26/2"}]},{classId:"b",className:"Basic 2",students:[]}];
  for (const selected of [groups.slice(0,1),groups]) {
    const pdf=createStudentClassListFile("School 1",selected,"pdf");
    assert.ok(pdf.blob.size>100);
    assert.equal((await pdf.blob.text()).slice(0,4),"%PDF");
    const excel=createStudentClassListFile("School 1",selected,"excel");
    const bytes=new Uint8Array(await excel.blob.arrayBuffer());
    assert.equal(bytes[0],0x50);assert.equal(bytes[1],0x4b);
    const XLSX=await import("xlsx");
    const workbook=XLSX.read(bytes,{type:"array"});
    assert.equal(workbook.SheetNames.length,selected.length);
    const rows=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]],{header:1});
    assert.deepEqual(rows[6],[1,"Okeke Ada","SOWA/26/2"]);
  }
});

test("download uses the actual surname field first for nested and legacy flat student records", async () => {
  const { formatClassListName, groupStudentClassLists, createStudentClassListFile } = await import("../../client/src/lib/student-class-list");
  const nested={id:"1",classId:"a",studentId:"SOWA/26/1",user:{firstName:"Chidinma",middleName:"Grace",lastName:"Okafor"}};
  const flat={id:"2",classId:"a",studentId:"SOWA/26/2",firstName:"John",middleName:"David",lastName:"Eze"};
  assert.equal(formatClassListName(nested),"Okafor Chidinma Grace");
  assert.equal(formatClassListName(flat),"Eze John David");
  const groups=groupStudentClassLists([nested,flat],[{id:"a",name:"KG1"}],"all");
  const pdf=await createStudentClassListFile("School 1",groups,"pdf").blob.text();
  assert.ok(pdf.includes("Okafor Chidinma Grace"));
  const XLSX=await import("xlsx");
  const book=XLSX.read(await createStudentClassListFile("School 1",groups,"excel").blob.arrayBuffer(),{type:"array"});
  const rows=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1});
  assert.deepEqual(rows[6],[1,"Okafor Chidinma Grace","SOWA/26/1"]);
  assert.deepEqual(rows[7],[2,"Eze John David","SOWA/26/2"]);
});
