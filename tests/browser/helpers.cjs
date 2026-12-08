'use strict';
const fs=require('node:fs'),path=require('node:path'),{ROOT,storageMessage}=require('../helpers/runtime.cjs');
const K='course-rmp-helper-v2:';
async function mockPage(browser,file,seed={},html,origin="https://sfu-helper.test"){
 const page=await browser.newPage({viewport:{width:1366,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript({content:`(${boot.toString()})((${storageMessage.toString()}),${JSON.stringify(seed)});`});
 function boot(storageMessage, seed) {
  const data=structuredClone(seed),listeners=[];window.__store=data;window.__messages=[];
  const done=(value,cb)=>{cb?.(value);return Promise.resolve(value)};
  window.chrome={storage:{local:{get:(keys,cb)=>done(keys==null?structuredClone(data):Object.fromEntries((typeof keys==='string'?[keys]:Array.isArray(keys)?keys:Object.keys(keys)).map(k=>[k,structuredClone(data[k])])),cb),set:(update,cb)=>{const changes=Object.fromEntries(Object.entries(update).map(([k,newValue])=>[k,{oldValue:data[k],newValue}]));Object.assign(data,structuredClone(update));for(const fn of listeners)fn(changes,'local');return done(undefined,cb);},remove:(keys,cb)=>{for(const k of Array.isArray(keys)?keys:[keys])delete data[k];return done(undefined,cb);}},onChanged:{addListener:fn=>listeners.push(fn)}},runtime:{getManifest:()=>({version:'3.16.1'}),getURL:p=>location.origin+'/'+p,onMessage:{addListener(){}},sendMessage:(m,cb)=>{window.__messages.push(m);return storageMessage(m, window.chrome.storage.local).then(value=>done(value,cb));}},tabs:{query:(q,cb)=>done([],cb),sendMessage:(id,m,cb)=>done({ok:true},cb),create:(o,cb)=>done({id:1},cb)}};
 }
 await page.route('**/*',async route=>{const u=new URL(route.request().url());const name=decodeURIComponent(u.pathname).replace(/^\//,'');if(html&&u.pathname.endsWith(file))return route.fulfill({status:200,contentType:'text/html',body:html});const local=path.resolve(ROOT,name);if(local.startsWith(ROOT+path.sep)&&fs.existsSync(local)&&fs.statSync(local).isFile()){return route.fulfill({status:200,contentType:name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':name.endsWith('.png')?'image/png':'text/html',body:fs.readFileSync(local)});}return route.fulfill({status:503,body:'Offline browser test'});});
 await page.goto(origin+'/'+file);return {page,errors};
}
async function modules(page,names){
 const required = [
  ['SFUSettingsStorage','core/settings-storage.js'],['SFURatings','core/ratings.js'],
  ['SFUDiagnostics','core/diagnostics.js'],['SFUApiOperations','core/api-operations.js'],
  ['requestThroughWorker','core/content-http.js'],['SFUSiteContext','core/site-context.js']
 ];
 for (const [global,file] of required) if (!await page.evaluate(name=>Boolean(window[name]),global)) {
  await page.addScriptTag({content:fs.readFileSync(path.join(ROOT,file),'utf8')});
 }
 for(const name of names)await page.addScriptTag({content:fs.readFileSync(path.join(ROOT,name),'utf8')});
}
module.exports={ROOT,K,mockPage,modules};
