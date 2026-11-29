import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
function harness({network=async()=>{throw Error('offline')}, hits={}, keys=[]}={}){
 const handlers={}, deleted=[], puts=[];
 const caches={keys:async()=>keys,delete:async k=>{deleted.push(k);return true},match:async k=>hits[typeof k==='string'?k:k.url],open:async()=>({put:async(k,r)=>puts.push([k,r])})};
 const self={location:{origin:'https://example.test'},registration:{scope:'https://example.test/WTW/'},clients:{claim:async()=>{}},addEventListener:(k,v)=>handlers[k]=v};
 vm.runInNewContext(source,{self,caches,fetch:network,URL,Request,Response,console});
 return {deleted,puts,activate(){let p;handlers.activate({waitUntil:x=>p=x});return p},request(url,html=false){let p;handlers.fetch({request:{url,method:'GET',mode:html?'navigate':'cors',headers:new Headers()},respondWith:x=>p=x});return p}};
}
test('activation removes only outdated WTW caches',async()=>{
 const h=harness({keys:['other-app','wtw-v30-core','wtw-v31-1-runtime','wtw-v31-2-core','wtw-v31-2-runtime']});
 await h.activate();assert.deepEqual(h.deleted,['wtw-v30-core','wtw-v31-1-runtime']);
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
