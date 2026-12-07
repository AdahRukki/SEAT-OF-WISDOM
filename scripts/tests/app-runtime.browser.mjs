// Production bundles + the actual Express static handler; no database or poller.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import express from 'express';
import {chromium} from 'playwright';
let server,browser,base;
before(async()=>{
  const app=express();
  app.get('/api/firebase-config',(_,res)=>res.json({apiKey:'fixture',projectId:'fixture',appId:'fixture'}));
  app.get('/api/news',(_,res)=>res.json([]));
  app.use('/api',(_,res)=>res.status(503).json({error:'No live database in production smoke test'}));
  const source=fs.readFileSync(new URL('../../server/vite.ts',import.meta.url),'utf8');
  const ast=ts.createSourceFile('vite.ts',source,ts.ScriptTarget.Latest,true);
  const fn=ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='serveStatic');
  const text=fn.getText(ast).replace('export function','function').replace('import.meta.dirname',JSON.stringify(path.resolve('dist')));
  const code=ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('express','fs','path',code+';return serveStatic;')(express,fs,path)(app);
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  base=`http://127.0.0.1:${server.address().port}`;browser=await chromium.launch();
});
after(async()=>{await browser?.close();await new Promise(resolve=>server?.close(resolve));});

test('production entry assets have correct MIME/cache headers; missing bundles return 404, never HTML',async()=>{
  const shell=await fetch(base+'/portal/login');assert.match(shell.headers.get('cache-control'),/no-store/);
  const html=await shell.text();const assets=[...html.matchAll(/(?:src|href)="(\/assets\/[^\"]+)"/g)].map(match=>match[1]);assert.ok(assets.length>=2);
  for(const asset of assets){const response=await fetch(base+asset);assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/immutable/);assert.match(response.headers.get('content-type'),asset.endsWith('.js')?/javascript/:/css/);}
  const missing=await fetch(base+'/assets/missing-release.js');assert.equal(missing.status,404);assert.doesNotMatch(missing.headers.get('content-type'),/text\/html/);
  const sw=await fetch(base+'/service-worker.js');assert.equal(sw.status,200);assert.match(sw.headers.get('cache-control'),/no-store/);assert.doesNotMatch(await sw.text(),/__SW_/);
  const script=assets.find(asset=>asset.endsWith('.js'));
  assert.ok(fs.statSync(path.resolve('dist/public',script.slice(1))).size<600000,'Homepage entry must not include management/reporting bundles');
  const manifest=JSON.parse(fs.readFileSync('dist/public/.vite/manifest.json','utf8'));
  const login=Object.entries(manifest).find(([key])=>key.endsWith('src/pages/login.tsx'))[1];
  const worker=await(await fetch(base+'/service-worker.js')).text();
  assert.ok(worker.includes('/'+login.file),'Lazy login bundle must be precached for offline use');
  const portal=Object.entries(manifest).find(([key,value])=>key.endsWith('src/portal-app.tsx') || value.src?.endsWith('src/portal-app.tsx') || /^assets\/portal-app-[^/]+\.js$/.test(value.file))[1];
  assert.ok(worker.includes('/'+portal.file),'Portal shell must be precached for offline login');
  assert.match(worker,/const OPTIONAL_ASSETS = \[\];/,'No bulk download of unused route chunks');
});

test('public homepage renders without portal bundles or Firebase, and login renders even if Firebase stalls',async()=>{
  const context=await browser.newContext({serviceWorkers:'block'});const page=await context.newPage();const requested=[];const errors=[];
  page.on('request',request=>requested.push(new URL(request.url()).pathname));
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/firebase-config',()=>{});
  try{
    await page.goto(base+'/',{waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'Nurturing Minds, Building Futures',exact:true}).waitFor({timeout:5000});
    assert.equal(requested.includes('/api/firebase-config'),false);
    assert.equal(requested.some(url=>/admin-dashboard|xlsx|html2canvas/.test(url)),false);
    await page.goto(base+'/portal/login',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Sign In',exact:true}).waitFor({timeout:5000});
    assert.equal(await page.evaluate(()=>window.__APP_BOOTED__),true);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('fresh production browser boots login without runtime errors and retains offline login shell after reload',async()=>{
  const context=await browser.newContext();const page=await context.newPage();const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  try{
    await page.goto(base+'/portal/login');await page.getByRole('button',{name:'Sign In',exact:true}).waitFor();
    await page.waitForFunction(()=>window.__APP_BOOTED__===true);
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;localStorage.setItem('sowa_offline_queue','[{"id":"preserve-me"}]');});
    await page.reload();await page.getByRole('button',{name:'Sign In',exact:true}).waitFor();
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await context.setOffline(true);await page.reload();await page.getByRole('button',{name:'Sign In',exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>localStorage.getItem('sowa_offline_queue')),'[{"id":"preserve-me"}]');
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('public website does not start portal services even with a saved login token',async()=>{
  const context=await browser.newContext();
  const page=await context.newPage();
  const apiRequests=[]; const errors=[];
  await context.addInitScript(()=>{if(location.pathname==='/') localStorage.setItem('auth_token','existing-session-fixture');});
  await page.route('https://www.googletagmanager.com/**',route=>route.abort());
  page.on('request',request=>{
    const url=new URL(request.url());
    if(url.pathname.startsWith('/api/')) apiRequests.push({path:url.pathname+url.search,auth:request.headers()['authorization']});
  });
  page.on('pageerror',error=>errors.push(error.message));
  try{
    const response=page.waitForResponse(res=>res.url().endsWith('/api/news?limit=6'));
    await page.goto(base+'/',{waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'Nurturing Minds, Building Futures',exact:true}).waitFor();
    assert.equal((await response).status(),200);
    assert.deepEqual(apiRequests,[{path:'/api/news?limit=6',auth:undefined}]);
    assert.equal(await page.evaluate(async()=>(await navigator.serviceWorker.getRegistrations()).length),0);
    assert.equal(await page.evaluate(()=>localStorage.getItem('auth_token')),'existing-session-fixture');
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('failed session read stays local to login and retries without health probes',async()=>{
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage();
  const apiRequests=[];
  let sessionAttempts=0;
  await context.addInitScript(()=>{
    localStorage.setItem('auth_token','header.'+btoa(JSON.stringify({userId:'fixture-user'}))+'.signature');
  });
  page.on('request',request=>{
    const url=new URL(request.url());
    if(url.pathname.startsWith('/api/')) apiRequests.push(url.pathname);
  });
  await page.route('**/api/auth/me',async route=>{
    sessionAttempts++;
    await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Temporary failure'})});
  });
  try{
    await page.goto(base+'/portal/login',{waitUntil:'domcontentloaded'});
    await page.getByText('Your saved session could not be verified. Retry or sign in.').waitFor({timeout:10000});
    await page.getByRole('button',{name:'Sign In',exact:true}).waitFor();
    assert.equal(sessionAttempts,2,'Only one automatic retry');
    assert.equal(await page.getByTestId('offline-banner').count(),0);
    // The previous error can remain visible while React Query retries.
    // Wait for the actual fourth response, not the already-visible error text.
    const retryFinished=page.waitForResponse(response=>
      new URL(response.url()).pathname==='/api/auth/me' && sessionAttempts===4,
      {timeout:10000});
    await page.getByRole('button',{name:'Retry',exact:true}).click();
    await retryFinished;
    await page.getByText('Your saved session could not be verified. Retry or sign in.').waitFor({timeout:10000});
    assert.equal(sessionAttempts,4,'Manual retry targets the failed session request');
    assert.equal(apiRequests.includes('/api/health'),false);
    assert.equal(await page.getByText('Unable to reach server',{exact:false}).count(),0);
  }finally{await context.close();}
});

test('a cold school Students page loads names from its own school-scoped roster',async()=>{
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage();
  const school={id:'school-fixture',name:'Fixture School',currentTerm:'First Term',currentSession:'2026/2027'};
  const cls={id:'fixture-class',schoolId:school.id,name:'JSS 1',order:1};
  const person={id:'fixture-student',studentId:'SOWA/TEST',classId:cls.id,user:{id:'fixture-student-user',firstName:'Ada',lastName:'Fixture',isActive:true},class:cls,assessments:[]};
  const requests=[];
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await context.addInitScript(()=>localStorage.setItem('auth_token','header.'+btoa(JSON.stringify({userId:'fixture-admin'}))+'.signature'));
  await page.route('**/api/**',async route=>{
    const url=new URL(route.request().url());
    requests.push(url.pathname+url.search);
    let body=[];
    if(url.pathname==='/api/auth/me') body={id:'fixture-admin',role:'admin',firstName:'Fixture',lastName:'Admin',email:'fixture@example.invalid',permissions:null};
    if(url.pathname==='/api/admin/schools') body=[school];
    if(url.pathname==='/api/admin/classes') body=[cls];
    if(url.pathname==='/api/current-academic-info') body={currentTerm:school.currentTerm,currentSession:school.currentSession};
    if(url.pathname==='/api/admin/academic-sessions') body=[{id:'fixture-session',sessionYear:school.currentSession,isActive:true}];
    if(url.pathname==='/api/admin/students' && url.searchParams.get('schoolId')===school.id) body=[person];
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  });
  try {
    await page.goto(base+'/portal/admin/school/'+school.id+'?tab=students',{waitUntil:'domcontentloaded'});
    const search=page.getByTestId('input-search-students');
    await search.waitFor({timeout:15000});
    await search.fill('Ada');
    await page.getByTestId('global-student-search-results').getByText('Ada Fixture',{exact:true}).waitFor({timeout:10000});
    assert.ok(requests.includes('/api/admin/students?schoolId='+school.id));
    assert.equal(requests.some(url=>url.startsWith('/api/admin/students'+school.id)),false);
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('cold score-entry page loads a class roster without opening Students first',async()=>{
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage();
  const school={id:'score-school',name:'Score Fixture School',currentTerm:'First Term',currentSession:'2026/2027'};
  const cls={id:'score-class',schoolId:school.id,name:'JSS 1',order:1};
  const subject={id:'math-fixture',name:'Mathematics',isOptional:false};
  const student={id:'score-student',studentId:'SOWA/SCORE',schoolId:school.id,classId:cls.id,user:{id:'score-student-user',firstName:'Ada',lastName:'Scores',isActive:true},class:cls,assessments:[]};
  const requests=[];
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await context.addInitScript(()=>localStorage.setItem('auth_token','header.'+btoa(JSON.stringify({userId:'score-admin'}))+'.signature'));
  await page.route('**/api/**',async route=>{
    const url=new URL(route.request().url());
    requests.push(url.pathname+url.search);
    let body=[];
    if(url.pathname==='/api/auth/me') body={id:'score-admin',role:'admin',firstName:'Fixture',lastName:'Admin',permissions:null};
    if(url.pathname==='/api/admin/schools') body=[school];
    if(url.pathname==='/api/admin/classes') body=[cls];
    if(url.pathname==='/api/current-academic-info') body={currentTerm:school.currentTerm,currentSession:school.currentSession};
    if(url.pathname==='/api/admin/academic-sessions') body=[{id:'score-session',sessionYear:school.currentSession,isActive:true}];
    if(url.pathname==='/api/admin/subjects' || url.pathname==='/api/admin/classes/'+cls.id+'/subjects') body=[subject];
    if(url.pathname==='/api/admin/students/by-class/'+cls.id) body=[student];
    if(url.pathname==='/api/admin/score-entry/roster') body={isOptional:false,registeredStudentIds:[],needsRegistrationIds:[]};
    if(url.pathname==='/api/admin/score-entry/classes-progress') body={classes:[]};
    if(url.pathname==='/api/admin/score-entry/class-progress') body={classId:cls.id,percent:0,historical:false};
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  });
  try {
    await page.goto(base+'/portal/admin/school/'+school.id+'?tab=scores',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Download Printable Score Sheet (PDF)'}).waitFor({timeout:15000});
    await page.getByRole('combobox').filter({hasText:/^Select class$/}).click();
    await page.getByRole('option').filter({hasText:cls.name}).click();
    await page.getByRole('combobox').filter({hasText:/^Select subject$/}).click();
    await page.getByRole('option',{name:'MATHEMATICS',exact:true}).click();
    await page.getByText(/(?:Ada Scores|Scores Ada)/).first().waitFor({timeout:10000});
    assert.ok(requests.includes('/api/admin/students/by-class/'+cls.id));
    assert.equal(requests.some(url=>url.startsWith('/api/admin/students?')),false);
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('teacher can log out from Scores using the shared session cleanup',async()=>{
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
  const page=await context.newPage();
  const schoolId='teacher-school';
  const cls={id:'teacher-class',name:'JSS 1'};
  let logoutCalls=0;
  await context.addInitScript(()=>{
    if(!localStorage.getItem('teacher-fixture-initialized')){
      localStorage.setItem('auth_token','header.'+btoa(JSON.stringify({userId:'teacher-fixture'}))+'.signature');
      localStorage.setItem('teacher-fixture-initialized','true');
    }
  });
  await page.route('**/api/**',async route=>{
    const url=new URL(route.request().url());
    let body=[];
    if(url.pathname==='/api/auth/me') body={id:'teacher-fixture',role:'teacher',firstName:'Fixture',lastName:'Teacher',schoolId,permissions:null};
    if(url.pathname==='/api/current-academic-info') body={currentTerm:'First Term',currentSession:'2026/2027'};
    if(url.pathname==='/api/teacher/class') body=cls;
    if(url.pathname==='/api/logout'){
      assert.equal(route.request().method(),'POST');
      assert.match(route.request().headers().authorization || '',/^Bearer /);
      logoutCalls++;
      body={success:true};
    }
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  });
  try {
    await page.goto(base+'/portal/scores',{waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'Scores',exact:true}).waitFor({timeout:15000});
    await page.getByTestId('teacher-logout').click();
    await page.waitForURL('**/portal/login?**');
    await page.getByRole('button',{name:'Sign In',exact:true}).waitFor();
    assert.equal(logoutCalls,1);
    assert.equal(await page.evaluate(()=>localStorage.getItem('auth_token')),null);
  } finally {await context.close();}
});
