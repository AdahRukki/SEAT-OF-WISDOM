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
    {id:"1",studentId:"SOWA/26/10",classId:"a",user:{firstName:"Ada",lastName:"Okeke",isActive:true}},
    {id:"2",studentId:"SOWA/26/2",classId:"a",user:{firstName:"John",lastName:"Obi",isActive:true}},
    {id:"3",studentId:"SOWA/26/3",classId:"b",user:{isActive:false}},
  ];
  const result=groupStudentClassLists(students,classes,"all");
  assert.deepEqual(result.map(g=>g.classId),["a","b"]);
  assert.deepEqual(result[0].students.map(s=>s.studentId),["SOWA/26/2","SOWA/26/10"]);
  assert.equal(result[1].students.length,0);
  assert.equal(groupStudentClassLists(students,classes,"a").length,1);
});
