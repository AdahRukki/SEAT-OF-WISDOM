import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {sql,and,eq} from 'drizzle-orm';
import {classSubjects,assessments,classes,promotionRecords,calculateGrade} from '../../shared/schema';

test('actual transactional score replay retains one assessment and preserves omitted scores and explicit zero',async()=>{
  const pg=new PGlite();
  try{
    await pg.exec(`CREATE TABLE class_subjects(id text,class_id text,subject_id text);
      INSERT INTO class_subjects VALUES ('assignment','class','math');
      CREATE TABLE assessments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),student_id text,class_id text,subject_id text,
        term text,session text,first_ca integer,second_ca integer,exam integer,total integer,grade text,remark text,
        created_at timestamp DEFAULT now(),updated_at timestamp DEFAULT now());`);
    const source=fs.readFileSync(new URL('../../server/storage.ts',import.meta.url),'utf8');
    const ast=ts.createSourceFile('storage.ts',source,ts.ScriptTarget.Latest,true);
    const cls=ast.statements.find(node=>ts.isClassDeclaration(node)&&node.name?.text==='DatabaseStorage') as ts.ClassDeclaration;
    const method=cls.members.find(node=>ts.isMethodDeclaration(node)&&node.name.getText(ast)==='createOrUpdateAssessment')!;
    const code=ts.transpileModule('class Storage {'+method.getText(ast)+'}',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
    const Storage=new Function('db','sql','and','eq','classSubjects','assessments','classes','promotionRecords','calculateGrade',code+';return Storage;')(drizzle(pg),sql,and,eq,classSubjects,assessments,classes,promotionRecords,calculateGrade);
    const store=new Storage();store.getScoreSubjectRegistration=async()=>({isOptional:false,studentIds:[]});
    const entry={studentId:'student',classId:'class',subjectId:'math',term:'First Term',session:'2026/2027',firstCA:10,secondCA:11,exam:40};
    const saved=await store.createOrUpdateAssessment(entry);
    await Promise.all([store.createOrUpdateAssessment(entry),store.createOrUpdateAssessment(entry)]);
    await store.createOrUpdateAssessment({...entry,firstCA:0,secondCA:undefined,exam:undefined});
    const rows=await pg.query<any>('SELECT * FROM assessments');
    assert.equal(rows.rows.length,1);assert.equal(rows.rows[0].id,saved.id);
    assert.equal(rows.rows[0].first_ca,0);assert.equal(rows.rows[0].second_ca,11);assert.equal(rows.rows[0].exam,40);
    await assert.rejects(store.createOrUpdateAssessment({...entry,exam:99}));
    assert.equal((await pg.query<any>('SELECT total FROM assessments')).rows[0].total,51);
  }finally{await pg.close();}
});
