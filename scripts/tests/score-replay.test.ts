import { assertAcademicWrite } from "../../server/academic-period-access";
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {sql,and,eq,desc} from 'drizzle-orm';
import {classSubjects,assessments,classes,promotionRecords,calculateGrade} from '../../shared/schema';
import {mergeConfirmedZeroMask, isRecordedScore} from '../../shared/score-completion';

test('actual transactional score replay retains one assessment and preserves omitted scores and explicit zero',async()=>{
  const pg=new PGlite();
  try{
    await pg.exec(`CREATE TABLE class_subjects(id text,class_id text,subject_id text);
      INSERT INTO class_subjects VALUES ('assignment','class','math'),('assignment2','nursery','math');
      CREATE TABLE classes(id text,school_id text);
      INSERT INTO classes VALUES ('class','school1'),('nursery','school1');
      CREATE TABLE assessments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),student_id text,class_id text,subject_id text,
        term text,session text,first_ca integer,second_ca integer,exam integer,confirmed_zero_mask integer,total integer,grade text,remark text,
        created_at timestamp DEFAULT now(),updated_at timestamp DEFAULT now());`);
    const source=fs.readFileSync(new URL('../../server/storage.ts',import.meta.url),'utf8');
    const ast=ts.createSourceFile('storage.ts',source,ts.ScriptTarget.Latest,true);
    const cls=ast.statements.find(node=>ts.isClassDeclaration(node)&&node.name?.text==='DatabaseStorage') as ts.ClassDeclaration;
    const method=cls.members.find(node=>ts.isMethodDeclaration(node)&&node.name.getText(ast)==='createOrUpdateAssessment')!;
    const code=ts.transpileModule('class Storage {'+method.getText(ast)+'}',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
    const Storage=new Function('db','sql','and','eq','desc','classSubjects','assessments','classes','promotionRecords','calculateGrade','mergeConfirmedZeroMask','assertAcademicWrite',code+';return Storage;')(drizzle(pg),sql,and,eq,desc,classSubjects,assessments,classes,promotionRecords,calculateGrade,mergeConfirmedZeroMask,assertAcademicWrite);
    const store=new Storage();store.getScoreSubjectRegistration=async()=>({isOptional:false,studentIds:[]});
    store.getCurrentAcademicInfo=async()=>({currentSession:'2026/2027',currentTerm:'First Term'});
    const entry={studentId:'student',classId:'class',subjectId:'math',term:'First Term',session:'2026/2027',firstCA:10,secondCA:11,exam:40};
    const admin = { role:"admin" };
    const saved=await store.createOrUpdateAssessment(entry,admin);
    await Promise.all([store.createOrUpdateAssessment(entry,admin),store.createOrUpdateAssessment(entry,admin)]);
    const zero = await store.createOrUpdateAssessment({...entry,firstCA:0,secondCA:undefined,exam:undefined},admin, true);
    assert.equal(isRecordedScore(zero, "firstCA"), true);
    const rows=await pg.query<any>('SELECT * FROM assessments');
    assert.equal(rows.rows.length,1);assert.equal(rows.rows[0].id,saved.id);
    assert.equal(rows.rows[0].first_ca,0);assert.equal(rows.rows[0].second_ca,11);assert.equal(rows.rows[0].exam,40);
    await assert.rejects(store.createOrUpdateAssessment({...entry,exam:99},admin));
    assert.equal((await pg.query<any>('SELECT total FROM assessments')).rows[0].total,51);
    // School 1 KG1 -> Nursery: same subject, term and session, independent marks.
    const moved=await store.createOrUpdateAssessment({...entry,classId:'nursery',firstCA:18,secondCA:undefined,exam:undefined},admin,true);
    assert.notEqual(moved.id,saved.id);
    assert.equal(moved.classId,'nursery');assert.equal(moved.firstCA,18);
    assert.equal(moved.secondCA,null);assert.equal(moved.exam,null);
    await store.createOrUpdateAssessment({...entry,classId:'nursery',firstCA:undefined,secondCA:16,exam:50},admin,true);
    const afterMove=(await pg.query<any>('SELECT class_id,first_ca,second_ca,exam,total FROM assessments ORDER BY class_id')).rows;
    assert.deepEqual(afterMove,[
      {class_id:'class',first_ca:0,second_ca:11,exam:40,total:51},
      {class_id:'nursery',first_ca:18,second_ca:16,exam:50,total:84},
    ]);
    store.getCurrentAcademicInfo=async()=>({currentSession:'2026/2027',currentTerm:'Second Term'});
    await pg.exec("DELETE FROM assessments WHERE class_id='nursery'");
    await assert.rejects(store.createOrUpdateAssessment({...entry,classId:'nursery'},admin),/historical period/);
    await pg.exec(`CREATE TABLE schools(id text, current_term text, current_session text);
      INSERT INTO schools VALUES ('school1','Second Term','2026/2027');
      CREATE TABLE promotion_records(school_id text, session text, is_bulk boolean);`);
    for (const role of ['teacher','sub-admin']) {
      await assert.rejects(store.createOrUpdateAssessment(entry,{role,schoolId:'school1'}),/Read only/);
    }
    assert.equal((await pg.query<any>("SELECT total FROM assessments WHERE class_id='class'")).rows[0].total,51);
    assert.equal((await pg.query<any>('SELECT count(*)::int AS count FROM assessments')).rows[0].count,1);
  }finally{await pg.close();}
});
