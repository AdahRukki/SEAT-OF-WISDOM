import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
import {QueryClient,dehydrate,hydrate,defaultShouldDehydrateQuery} from '@tanstack/react-query';
class Storage {
  data=new Map<string,string>();
  getItem(key:string){return this.data.get(key)??null;}
  setItem(key:string,value:string){this.data.set(key,value);}
  removeItem(key:string){this.data.delete(key);}
}
test('persisted read caches isolate users and app builds without removing queued work',()=>{
  const source=fs.readFileSync(new URL('../../client/src/lib/query-persistence.ts',import.meta.url),'utf8');
  const code=ts.transpileModule(source.replace(/^import .*$/m,'').replace('import.meta.env.VITE_APP_BUILD_ID','"test-build"'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const storage=new Storage(); const window=new EventTarget(); const exported:any={};
  new Function('exports','dehydrate','hydrate','defaultShouldDehydrateQuery','localStorage','window',code)(exported,dehydrate,hydrate,defaultShouldDehydrateQuery,storage,window);
  const client=new QueryClient();storage.setItem('sowa_offline_queue','pending');storage.setItem('sowa_query_cache','old shared cache');
  const setUser=exported.bindUserQueryCache(client,'a');
  client.setQueryData(['/api/students'],['a-private']);client.setQueryData(['/api/auth/me'],{id:'a'});
  setUser('b');assert.equal(client.getQueryData(['/api/students']),undefined);
  client.setQueryData(['/api/students'],['b-private']);setUser('a');
  assert.deepEqual(client.getQueryData(['/api/students']),['a-private']);
  assert.equal(client.getQueryData(['/api/auth/me']),undefined);
  assert.equal(storage.getItem('sowa_query_cache'),null);assert.equal(storage.getItem('sowa_offline_queue'),'pending');
  setUser(null);assert.equal(client.getQueryData(['/api/students']),undefined);
  const saved=JSON.parse(storage.getItem('sowa-private-v4:a')!);saved.build='old-build';storage.setItem('sowa-private-v4:a',JSON.stringify(saved));
  setUser('a');assert.equal(client.getQueryData(['/api/students']),undefined);setUser(null);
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
