import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
function harness({network=async()=>{throw Error('offline')}, hits={}, keys=[], requiredFailure=false}={}){
 const handlers={}, deleted=[], puts=[], precached=[]; let skipped=0;
 const caches={keys:async()=>keys,delete:async k=>{deleted.push(k);return true},match:async k=>hits[typeof k==='string'?k:k.url],open:async()=>({put:async(k,r)=>puts.push([k,r]),addAll:async rs=>{if(requiredFailure)throw Error('required asset missing');precached.push(...rs.map(r=>r.url))},add:async r=>precached.push(r.url)})};
 const self={location:{origin:'https://example.test'},registration:{scope:'https://example.test/WTW/'},clients:{claim:async()=>{}},skipWaiting:async()=>{skipped++},addEventListener:(k,v)=>handlers[k]=v};
 vm.runInNewContext(source,{self,caches,fetch:network,URL,Request,Response,console});
 return {deleted,puts,precached,skipped:()=>skipped,install(){let p;handlers.install({waitUntil:x=>p=x});return p},activate(){let p;handlers.activate({waitUntil:x=>p=x});return p},request(url,html=false){let p;handlers.fetch({request:{url,method:'GET',mode:html?'navigate':'cors',headers:new Headers()},respondWith:x=>p=x});return p}};
}
test('activation removes only outdated WTW caches',async()=>{
 const h=harness({keys:['other-app','wtw-v30-core','wtw-v31-1-runtime','wtw-v31-2-core','wtw-v31-3-core','wtw-v31-4-core','wtw-v31-4-runtime']});
 await h.activate();assert.deepEqual(h.deleted,['wtw-v30-core','wtw-v31-1-runtime','wtw-v31-2-core','wtw-v31-3-core']);
});
test('requests outside app scope are not intercepted',()=>{
 const h=harness();assert.equal(h.request('https://example.test/other/index.html',true),undefined);assert.equal(h.request('https://ntfy.sh/example'),undefined);
});
test('HTTP errors never replace cached app shell',async()=>{
 const h=harness({network:async()=>new Response('not found',{status:404,headers:{'content-type':'text/html'}})});
 const res=await h.request('https://example.test/WTW/',true);assert.equal(res.status,404);assert.equal(h.puts.length,0);
});
test('valid app shell is cached',async()=>{
 const h=harness({network:async()=>new Response('app',{headers:{'content-type':'text/html'}})});
 assert.equal(await (await h.request('https://example.test/WTW/',true)).text(),'app');assert.equal(h.puts.length,1);
});
test('offline shell uses existing cache',async()=>{
 const h=harness({hits:{'./index.html':new Response('offline shell')}});
 assert.equal(await (await h.request('https://example.test/WTW/',true)).text(),'offline shell');
});
test('offline missing asset yields explicit error response',async()=>{
 const h=harness();assert.equal((await h.request('https://example.test/WTW/launch.js')).type,'error');
});

test('failed required precache cannot activate replacement worker',async()=>{
 const h=harness({requiredFailure:true});await assert.rejects(h.install(),/required asset missing/);assert.equal(h.skipped(),0);
});
test('successful install caches required shell before activation',async()=>{
 const h=harness();await h.install();assert.equal(h.skipped(),1);assert.deepEqual(h.precached.slice(0,3),['https://example.test/WTW/index.html','https://example.test/WTW/launch.js','https://example.test/WTW/launch.css']);
});
test('non-shell HTML inside WTW scope is not intercepted',()=>{
 const h=harness();assert.equal(h.request('https://example.test/WTW/other.html',true),undefined);
});
