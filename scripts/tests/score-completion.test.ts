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
