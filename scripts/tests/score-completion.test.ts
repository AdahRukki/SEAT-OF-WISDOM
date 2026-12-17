import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SCORE_FIELDS, isRecordedScore, recordedScoreText, mergeConfirmedZeroMask, completionPercent} from '../../shared/score-completion';

test('legacy zeros and blanks do not inflate progress; explicit zero counts', () => {
  const legacy = {firstCA:15,secondCA:0,exam:null};
  assert.equal(SCORE_FIELDS.filter(f=>isRecordedScore(legacy,f)).length,1);
  assert.equal(recordedScoreText(legacy,'secondCA'),'');
  const confirmed = {...legacy, confirmedZeroMask:mergeConfirmedZeroMask(legacy,{secondCA:0},true)};
  assert.equal(recordedScoreText(confirmed,'secondCA'),'0');
  assert.equal(SCORE_FIELDS.filter(f=>isRecordedScore(confirmed,f)).length,2);
  assert.equal(mergeConfirmedZeroMask(confirmed,{exam:0},false),2);
  assert.equal(mergeConfirmedZeroMask(confirmed,{exam:0},true),6);
  assert.equal(mergeConfirmedZeroMask(confirmed,{secondCA:10},true),0);
  assert.equal(mergeConfirmedZeroMask(confirmed,{},true),2);
  assert.equal(completionPercent(299,300),99);
  assert.equal(completionPercent(300,300),100);
  assert.equal(completionPercent(0,0),0);
});


test('subject picker reuses the saved score component breakdown and handles empty rosters', async () => {
  const { readFileSync } = await import('node:fs');
  const dashboard = readFileSync('client/src/pages/admin-dashboard.tsx', 'utf8');
  const routes = readFileSync('server/routes.ts', 'utf8');
  assert.ok(routes.includes('subjects: subjectsProgress'));
  assert.ok(routes.includes('percent: completionPercent(saved, expected)'));
  assert.ok(dashboard.includes('classScoreProgress?.subjects'));
  assert.ok(dashboard.includes('subjectProgressLabel(subject.id)'));
  assert.ok(dashboard.includes('subjectProgressLabel(scoresSubjectId)'));
  assert.ok(dashboard.includes('progress.expectedRecords > 0'));
  assert.ok(dashboard.includes("invalidateQueries({ queryKey: ['/api/admin/score-entry/class-progress'] })"));
  assert.equal(completionPercent(45, 60), 75);
  assert.equal(completionPercent(60, 60), 100);
});
