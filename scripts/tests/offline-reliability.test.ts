import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { fetchWithTimeout } from '../../client/src/lib/request';
import { clearSessionCredentials } from '../../client/src/lib/offline-session';

class MemoryStorage {
  data = new Map<string,string>();
  getItem(key:string) { return this.data.get(key) ?? null; }
  setItem(key:string,value:string) { this.data.set(key,String(value)); }
  removeItem(key:string) { this.data.delete(key); }
}
const token = (id:string) => 'header.'+Buffer.from(JSON.stringify({userId:id})).toString('base64url')+'.signature';
let fixtureId=0;
async function fixture() {
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:new MemoryStorage()});
  Object.defineProperty(globalThis,'window',{configurable:true,value:new EventTarget()});
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});
  localStorage.setItem('auth_token',token('a'));
  const queue = await import(`../../client/src/lib/offline-queue.ts?fixture=${fixtureId++}`);
  return queue;
}
const payment = (id:string) => ({clientRequestId:id,studentId:'s',amount:100});
const score = (id:string) => ({studentId:id,classId:'c',subjectId:'math',term:'First Term',session:'2026/2027',firstCA:10});

test('replay prioritizes scores/payments, batches compatible scores and preserves payment order and IDs',async()=>{
  const q=await fixture();const sent:any[]=[];
  q.enqueueOperation('/api/other','POST',{x:1});
  q.enqueueOperation('/api/admin/scores/bulk-update','POST',{scores:[score('s1')]},'save-scores');
  q.enqueueOperation('/api/admin/scores/bulk-update','POST',{scores:[score('s2')]},'save-scores');
  q.enqueueOperation('/api/payments/record','POST',payment('p1'),'payment');
  q.enqueueOperation('/api/payments/record','POST',payment('p2'),'payment');
  globalThis.fetch=async(input,init)=>{sent.push({url:input,body:JSON.parse(String(init?.body))});return Response.json({});};
  await q.processOfflineQueue();
  assert.deepEqual(sent.map(x=>x.url),['/api/admin/scores/bulk-update','/api/payments/record','/api/payments/record','/api/other']);
  assert.deepEqual(sent[0].body.scores.map((s:any)=>s.studentId),['s1','s2']);
  assert.deepEqual(sent.slice(1,3).map(x=>x.body.clientRequestId),['p1','p2']);
  assert.equal(q.getPendingCount(),0);
});
test('work queued while syncing survives; duplicate payment enqueue is suppressed',async()=>{
  const q=await fixture();q.enqueueOperation('/api/payments/record','POST',payment('p'),'payment');
  q.enqueueOperation('/api/payments/record','POST',payment('p'),'payment');
  assert.equal(q.getPendingCount(),1);
  globalThis.fetch=async()=>{q.enqueueOperation('/api/payments/record','POST',payment('new'),'payment');return Response.json({});};
  await q.processOfflineQueue();assert.equal(q.getPendingCount(),1);
  assert.deepEqual([...q.getQueuedClientRequestIds()],['new']);
});
test('new online payments join older pending payments instead of overtaking them',async()=>{
  const q=await fixture();q.enqueueOperation('/api/payments/record','POST',payment('first'),'payment');
  const sent:string[]=[];globalThis.fetch=async(_,init)=>{sent.push(JSON.parse(String(init?.body)).clientRequestId);return Response.json({});};
  const result=await q.queuedApiRequest('/api/payments/record',{method:'POST',body:payment('second')},'payment');
  assert.equal(result.queued,true);assert.deepEqual(sent,[]);
  await q.processOfflineQueue();assert.deepEqual(sent,['first','second']);
});
test('authentication failures and repeated server failures preserve work and do not overtake payments',async()=>{
  const q=await fixture();q.enqueueOperation('/api/payments/record','POST',payment('first'),'payment');q.enqueueOperation('/api/payments/record','POST',payment('second'),'payment');
  let calls=0;globalThis.fetch=async()=>{calls++;return new Response('',{status:401});};
  await q.processOfflineQueue();assert.equal(calls,1);assert.equal(q.getPendingCount(),2);
  clearSessionCredentials();assert.equal(JSON.parse(localStorage.getItem('sowa_offline_queue')!).length,2);
  localStorage.setItem('auth_token',token('a'));
  globalThis.fetch=async()=>new Response('',{status:500});
  for(let i=0;i<7;i++)await q.processOfflineQueue();
  assert.equal(q.getPendingCount(),2);
  globalThis.fetch=async()=>Response.json({});await q.processOfflineQueue();assert.equal(q.getPendingCount(),0);
});
test('partial score success and 404 writes stay queued; repeated edits are not merged',async()=>{
  const q=await fixture();q.enqueueOperation('/api/admin/scores/bulk-update','POST',{scores:[score('s')]},'save-scores');
  q.enqueueOperation('/api/admin/scores/bulk-update','POST',{scores:[{...score('s'),firstCA:20}]},'save-scores');
  let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({errors:[{studentId:'s'}]},{status:207});};
  await q.processOfflineQueue();assert.equal(q.getPendingCount(),2);assert.equal(calls,1);
  globalThis.fetch=async()=>new Response('',{status:404});await q.processOfflineQueue();assert.equal(q.getPendingCount(),2);
  const values:number[]=[];globalThis.fetch=async(_,init)=>{values.push(JSON.parse(String(init?.body)).scores[0].firstCA);return Response.json({});};
  await q.processOfflineQueue();assert.deepEqual(values,[10,20]);
});
test('another user cannot replay or see previous user pending work',async()=>{
  const q=await fixture();q.enqueueOperation('/api/payments/record','POST',payment('a'),'payment');
  localStorage.setItem('auth_token',token('b'));let calls=0;
  globalThis.fetch=async()=>{calls++;return Response.json({});};
  assert.equal(q.getPendingCount(),0);await q.processOfflineQueue();assert.equal(calls,0);
  localStorage.setItem('auth_token',token('a'));assert.equal(q.getPendingCount(),1);
});
test('timeouts release stalled requests and replay lock; offline stub mutations remain queued',async()=>{
  await fixture();globalThis.fetch=(_,init)=>new Promise((_,reject)=>init?.signal?.addEventListener('abort',()=>reject(new DOMException('timed out','AbortError'))));
  await assert.rejects(fetchWithTimeout('/api/test',{},10),{name:'AbortError'});
  const q=await fixture();globalThis.fetch=async()=>Response.json({offline:true},{status:503});
  const result=await q.queuedApiRequest('/api/payments/record',{method:'POST',body:payment('timeout')},'payment');
  assert.equal(result.queued,true);await q.processOfflineQueue();assert.equal(q.getPendingCount(),1);
  globalThis.fetch=async()=>Response.json({});await q.processOfflineQueue();assert.equal(q.getPendingCount(),0);
});

test('idle login does not refetch data, successful queued score replay refreshes only related queries',async()=>{
  await fixture();
  const queue=await import('../../client/src/lib/offline-queue');
  const {startBackgroundSync}=await import('../../client/src/lib/background-sync');
  const calls:string[][]=[];
  const keys=['/api/admin/score-entry/class-progress','/api/admin/assessments','/api/payments/records','/api/auth/me'];
  const stop=startBackgroundSync({invalidateQueries:async(options:any)=>{
    calls.push(keys.filter(key=>options.predicate({queryKey:[key]})));
  }} as any);
  try{
    await new Promise(resolve=>setTimeout(resolve,20));
    assert.deepEqual(calls,[]);
    window.dispatchEvent(new Event('app:api-online'));
    assert.deepEqual(calls,[]);
    globalThis.fetch=async()=>Response.json({});
    queue.enqueueOperation('/api/admin/scores/bulk-update','POST',{scores:[score('s1')]},'save-scores');
    window.dispatchEvent(new Event('online'));
    await new Promise(resolve=>setTimeout(resolve,40));
    assert.equal(queue.getPendingCount(),0);
    assert.deepEqual(calls,[['/api/admin/score-entry/class-progress','/api/admin/assessments']]);
  }finally{stop();}
});

test('background prefetch never enumerates other schools on reconnect',async()=>{
  await fixture();const selected='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
  Object.assign(window,{location:{pathname:`/portal/admin/school/${selected}`}});
  const client=new QueryClient();const calls:string[]=[];
  for(const school of [selected,other]){
    const key=['/api/admin/students',school];
    await client.fetchQuery({queryKey:key,queryFn:async()=>{calls.push(school);return [];}});
    client.setQueryData(key,[],{updatedAt:Date.now()-60000});
  }
  calls.length=0;const {prefetchAllData}=await import('../../client/src/lib/prefetch-data');
  await prefetchAllData(client,{role:'admin'});
  assert.deepEqual(calls,[selected]);client.clear();
});
