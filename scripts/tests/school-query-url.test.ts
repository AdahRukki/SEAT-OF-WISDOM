import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultQueryUrl,schoolQueryUrl} from '../../client/src/lib/school-query-url';
test('school-scoped cache keys resolve to the actual API endpoint even with an empty cache',()=>{
  for(const endpoint of ['/api/admin/students','/api/admin/classes','/api/admin/fee-types','/api/current-academic-info']){
    assert.equal(defaultQueryUrl([endpoint,'school-2']),endpoint+'?schoolId=school-2');
    assert.equal(defaultQueryUrl([endpoint,undefined]),endpoint);
    assert.equal(schoolQueryUrl(endpoint,'a/b & c'),endpoint+'?schoolId=a%2Fb+%26+c');
  }
  assert.equal(defaultQueryUrl(['/api/admin/students/by-class/class-2']),'/api/admin/students/by-class/class-2');
});
