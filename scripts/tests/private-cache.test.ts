import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {QueryClient} from '@tanstack/react-query';
import {bindUserQueryCache} from '../../client/src/lib/query-persistence';
test('memory cache clears on account switch/logout without reading or mutating durable storage',()=>{
  const storage=new Map([['sowa_offline_queue','pending'],['sowa-private-v4:a','old snapshot']]);
  let storageCalls=0;
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:(key:string)=>{storageCalls++;return storage.get(key)??null;},
    setItem:(key:string,value:string)=>{storageCalls++;storage.set(key,value);},
    removeItem:(key:string)=>{storageCalls++;storage.delete(key);}
  }});
  const client=new QueryClient();
  const setUser=bindUserQueryCache(client,'a');
  client.setQueryData(['/api/students'],['a-private']);
  client.setQueryData(['/api/auth/me'],{id:'a'});
  setUser('b');
  assert.equal(client.getQueryData(['/api/students']),undefined);
  assert.equal(client.getQueryData(['/api/auth/me']),undefined);
  client.setQueryData(['/api/students'],['b-private']);
  setUser('a');
  assert.equal(client.getQueryData(['/api/students']),undefined,'No old user snapshot is restored');
  setUser(null);
  assert.equal(storageCalls,0);
  assert.equal(storage.get('sowa_offline_queue'),'pending');
  assert.equal(storage.get('sowa-private-v4:a'),'old snapshot');
  client.clear();
});

function worker(storageUnavailable = false) {
  const events:Record<string,Function>={}; const cachesByName=new Map<string,Map<string,Response>>();let online=true;
  const cacheStorage={keys:async()=>[...cachesByName.keys()],delete:async(key:string)=>cachesByName.delete(key),open:async(name:string)=>{
    if(storageUnavailable)throw Error('Cache storage unavailable');
    if(!cachesByName.has(name))cachesByName.set(name,new Map());const cache=cachesByName.get(name)!;
    return {put:async(request:Request,response:Response)=>{cache.set(request.url,response.clone());},match:async(request:Request)=>cache.get(request.url)?.clone()};
  }};
  const source=fs.readFileSync(new URL('../../client/public/service-worker.js',import.meta.url),'utf8').replace('__SW_CACHE_VERSION__','sowa-test').replace('__SW_CRITICAL_ASSETS__','[]').replace('__SW_OPTIONAL_ASSETS__','[]');
  vm.runInNewContext(source,{self:{addEventListener:(name:string,fn:Function)=>events[name]=fn,location:{origin:'https://school.test'},clients:{claim(){}}},caches:cacheStorage,Request,Response,Headers,URL,atob,setTimeout,clearTimeout,
    fetch:async(request:Request)=>{if(!online)throw Error('offline');return Response.json({authorization:request.headers.get('Authorization')});}});
  const request=async(user:string)=>{
    const token='header.'+Buffer.from(JSON.stringify({userId:user})).toString('base64url')+'.signature';let response:Promise<Response>;
    const work:Promise<unknown>[]=[];
    events.fetch({request:new Request('https://school.test/api/students',{headers:{Authorization:`Bearer ${token}`}}),respondWith:(p:Promise<Response>)=>response=p,waitUntil:(p:Promise<unknown>)=>work.push(p)});
    const result=await response!;await Promise.all(work);return result;
  };
  return {request,setOnline:(value:boolean)=>online=value,cachesByName};
}
test('service worker never serves another authenticated user cached private responses',async()=>{
  const w=worker();const a=await(await w.request('a')).json();w.setOnline(false);
  assert.equal((await w.request('b')).status,503);
  const cached = await w.request('a');
  assert.equal(cached.headers.get('X-SOWA-Cached'), '1');
  assert.deepEqual(await cached.json(),a);
  assert.equal(w.cachesByName.has('sowa-test-private-a'),true);
});

test('cache storage failures never turn successful network responses into loading errors',async()=>{
  const w=worker(true);
  assert.equal((await w.request('a')).status,200);
});
