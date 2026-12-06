import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {summarizeTuition,summarizeTuitionByClass} from '../../shared/tuition-summary';
const source=fs.readFileSync(new URL('../../client/src/lib/ledger-query.ts',import.meta.url),'utf8');
const ast=ts.createSourceFile('ledger.ts',source,ts.ScriptTarget.Latest,true);
const fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='normalizeLedgerResponse')!;
const code=ts.transpileModule(fn.getText(ast).replace('export function','function'),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const normalize=new Function('summarizeTuition','summarizeTuitionByClass',code+';return normalizeLedgerResponse;')(summarizeTuition,summarizeTuitionByClass);
test('older ledger responses cannot crash Finance when summary or type breakdown is absent',()=>{
  const entries=[{studentDbId:'s',classId:'c',className:'BASIC 1',studentType:'returning',tuitionAssigned:33000,tuitionPaid:42000,tuitionKnown:true}];
  for(const data of [entries,{entries},{entries,summary:{totalFees:33000}}]){
    const normalized=normalize(data);
    assert.equal(normalized.summary.totalFees,33000);
    assert.equal(normalized.summary.typeBreakdown.returning.totalFees,33000);
    assert.equal(normalized.classBreakdown.length,1);
  }
  assert.throws(()=>normalize({error:'not a ledger'}),/incompatible response/);
});
