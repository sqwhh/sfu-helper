'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{parseHTML}=require('linkedom');
const ROOT=path.resolve(__dirname,'../../extension');
const plain=value=>JSON.parse(JSON.stringify(value));
function storage(seed={}){
 const data=structuredClone(seed),listeners=[];
 const local={async get(keys){if(keys==null)return structuredClone(data);if(typeof keys==='string')keys=[keys];return Object.fromEntries(keys.map(k=>[k,structuredClone(data[k])]));},async set(update){Object.assign(data,structuredClone(update));for(const fn of listeners)fn(Object.fromEntries(Object.entries(update).map(([k,newValue])=>[k,{newValue}])),'local');},async remove(keys){for(const k of Array.isArray(keys)?keys:[keys])delete data[k];}};
 return {data,local,onChanged:{addListener:fn=>listeners.push(fn)}};
}
async function storageMessage(message, local) {
 // DOM fixtures have no Chrome side panel. Exercise the inline fallback here.
 if (message.type === 'SFU_OPEN_COURSE_PANEL') return {ok:false,error:'Side panel unavailable'};
 const settings = 'course-rmp-helper-v2:settings';
 if (message.type === 'SFU_STORAGE_GET') return {ok:true,data:await local.get(message.keys),revision:0};
 if (message.type === 'SFU_STORAGE_SET') {
  const update = {...message.data};
  if (update[settings]) update[settings] = {...(await local.get(settings))[settings],...update[settings]};
  await local.set(update);
  return {ok:true,revision:0};
 }
 if (message.type === 'SFU_STORAGE_REMOVE') await local.remove(message.key);
 const derivedKey = 'course-rmp-helper-v2:' + message.key;
 if (message.type === 'SFU_DERIVED_CACHE_GET') return {ok:true,entry:(await local.get(derivedKey))[derivedKey] || null};
 if (message.type === 'SFU_DERIVED_CACHE_PUT') {
  await local.set({[derivedKey]:{data:message.data,savedAt:Date.now()}});
  return {ok:true,saved:true};
 }
 if (message.type === 'SFU_PUBLIC_GET' || message.type === 'SFU_RMP_GRAPHQL') {
  return {ok:false,status:503,responseText:'',error:'Offline fixture'};
 }
 return {ok:true,status:'Test environment'};
}
function context(html='<html><body></body></html>',seed={}){
 const {window}=parseHTML(html),store=storage(seed);
 const chrome={storage:store,runtime:{getURL:p=>'chrome-extension://test/'+p,getManifest:()=>({version:'3.16.1'}),onMessage:{addListener(){}},onInstalled:{addListener(){}},sendMessage:message=>storageMessage(message,store.local)},tabs:{query:async()=>[],sendMessage:async()=>null,create(){}}};
 const c={window,document:window.document,chrome,location:{hostname:'test.invalid',pathname:'/',href:'https://test.invalid/',hash:''},URL,URLSearchParams,console,DOMException,Uint8Array,atob,btoa,fetch:async()=>{throw Error('Unexpected network access in offline test');},AbortController,AbortSignal,performance,setTimeout,clearTimeout,setInterval,clearInterval,TextEncoder,TextDecoder,DOMParser:class {parseFromString(value){const html=String(value);return parseHTML(/<(?:html|!doctype)/i.test(html)?html:'<html><head></head><body>'+html+'</body></html>').document;}},Headers,Response,Blob,structuredClone,self:{addEventListener(){}}};
 c.localStorage={getItem:()=>null,setItem(){},removeItem(){}};window.confirm=()=>true;
 vm.createContext(c);
 const load = file => vm.runInContext(fs.readFileSync(path.join(ROOT,file),'utf8'),c,{filename:file});
 for (const file of ['core/settings-storage.js','core/ratings.js','core/diagnostics.js']) load(file);
 return {c,store,window,run:code=>vm.runInContext(code,c),load};
}
function pageScript(file){const r=context();let s=fs.readFileSync(path.join(ROOT,file),'utf8');const i=s.indexOf(file==='ui/settings.js'?'\nsetupPopupErrorLogging();':'\ninit().catch');if(i<0)throw Error('Startup boundary missing: '+file);r.run(s.slice(0,i));return r;}
function extract(file,names,extras={}){
 const r=context();Object.assign(r.c,extras);const s=fs.readFileSync(path.join(ROOT,file),'utf8');
 for(const name of names){const match=s.match(new RegExp('^    (?:async )?function '+name+'\\([^]*?^    }','m'));if(!match)throw Error('Missing function '+name);r.run(match[0]);}return r;
}
module.exports={ROOT,plain,storage,storageMessage,context,pageScript,extract};
