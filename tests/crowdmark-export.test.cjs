'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs'), path=require('node:path');
const {parseHTML}=require('linkedom');
const root=path.resolve(__dirname,'../extension'), api=require('../extension/crowdmark/crowdmark-export-core.js');
test('Crowdmark ZIP stores UTF-8 paths, exact bytes, offsets and CRC', async()=>{
 const zip=new api.ZipWriter(); zip.add('Работа/page-001.png',new Uint8Array([0,255,1,100])); zip.add('README.txt','test');
 const b=Buffer.from(await zip.blob().arrayBuffer());
 assert.equal(b.readUInt32LE(0),0x04034b50); assert.equal(b.readUInt16LE(6),0x800);
 const n=b.readUInt16LE(26); assert.equal(b.subarray(30,30+n).toString(),'Работа/page-001.png');
 assert.deepEqual([...b.subarray(30+n,30+n+4)],[0,255,1,100]);
 const end=b.length-22, central=b.readUInt32LE(end+16); assert.equal(b.readUInt32LE(central),0x02014b50);
 assert.equal(b.readUInt16LE(end+10),2); assert.equal(api.crc32(new TextEncoder().encode('123456789')),0xcbf43926);
 assert.equal(b.readUInt32LE(central+16),api.crc32(new Uint8Array([0,255,1,100])));
});
test('Crowdmark rejects dangerous links and keeps distinct archived course slugs',()=>{
 for (const s of ['https://app.crowdmark.com.evil.test/student/courses/a','javascript:alert(1)','https://evil.test/student/courses/a','https://app.crowdmark.com/student/courses/a/delete','https://app.crowdmark.com/student/courses/archived']) assert.equal(api.studentUrl(s,'courses'),'');
 const {document}=parseHTML('<html><body><main><a href="/student/courses/probability-a"><h2>Probability</h2>6 assessments</a><a href="/student/courses/probability-b"><h2>Probability</h2>5 assessments</a><a href="/student/courses/probability-b">Duplicate</a><a href="/student/courses/archived">Archive</a></main><nav><a href="/student/courses/current">Sidebar course</a></nav></body></html>');
 assert.deepEqual(api.links(document,'courses').map(c=>c.url.split('/').pop()),['probability-a','probability-b']);
 assert.ok(!api.safeName('../A/B: <test>?').includes('/'));
 assert.equal(api.safeName('...'),'work');
});
test('Crowdmark work discovery uses assessment list, deduplicates, excludes unrelated links',()=>{
 const {document}=parseHTML('<html><body><main><div class="student-assessment-list"><a href="/student/assessments/a">A</a><a href="/student/assessments/a">Again</a><a href="/student/assessments/b">B</a><a href="/student/assessments/b/edit">Edit</a></div></main></body></html>');
 assert.deepEqual(api.links(document,'assessments').map(w=>w.title),['A','B']);
});
test('Crowdmark ZIP size guard does not silently drop oversized entries',()=>{
 const zip=new api.ZipWriter(140); zip.add('a','a'); assert.throws(()=>zip.add('b',new Uint8Array(100)),/too large/);
 assert.equal(zip.entries.length,1);
});
function background(fetch) {
 const listeners=[];
 const c={URL,AbortSignal,Uint8Array,Error,String,btoa,fetch,chrome:{runtime:{onMessage:{addListener:fn=>listeners.push(fn)}}}};
 vm.createContext(c); vm.runInContext(fs.readFileSync(path.join(root,'crowdmark/crowdmark-background.js'),'utf8'),c);
 return {c,listener:(...args)=>listeners.forEach(fn=>fn(...args))};
}
test('Crowdmark image proxy rejects non-Crowdmark senders and arbitrary hosts',async()=>{
 let calls=0; const {c,listener}=background(async()=>{calls++; throw Error('unexpected');});
 let reply; listener({type:'SFU_CROWD_IMAGE',url:'https://a.cloudfront.net/scan.jpg'},{url:'https://www.sfu.ca/'},r=>reply=r);
 assert.equal(reply.ok,false); assert.equal(calls,0);
 for (const u of ['https://evil.test/a.jpg','https://cloudfront.net.evil.test/a.jpg','http://a.cloudfront.net/a.jpg','https://a.cloudfront.net@evil.test/a.jpg']) await assert.rejects(c.crowdmarkImageBytes(u),/Unsupported/);
});
test('Crowdmark image proxy returns bytes and rejects HTML login/oversized responses',async()=>{
 const image=()=>new Response(new Uint8Array([1,2,3]),{headers:{'content-type':'image/png'}});
 const run=background(async()=>{const r=image();Object.defineProperty(r,'url',{value:'https://cdn.cloudfront.net/a.png'});return r;});
 assert.equal((await run.c.crowdmarkImageBytes('https://cdn.cloudfront.net/a.png')).dataUrl,'data:image/png;base64,AQID');
 for(const headers of [{'content-type':'text/html'},{'content-type':'image/png','content-length':String(33*1024*1024)}]) {
  const {c}=background(async()=>{const r=new Response('x',{headers});Object.defineProperty(r,'url',{value:'https://cdn.cloudfront.net/a.png'});return r;});
  await assert.rejects(c.crowdmarkImageBytes('https://cdn.cloudfront.net/a.png'),/image|32 MB/);
 }
});

test('Crowdmark PDF has correct page tree, image lengths and byte-accurate xref offsets',async()=>{
 const c={SFUCrowdmarkExport:{},TextEncoder,Uint8Array,Blob,btoa,atob};vm.createContext(c);vm.runInContext(fs.readFileSync(path.join(root,'crowdmark/crowdmark-pdf.js'),'utf8'),c);
 const pdf=new c.SFUCrowdmarkExport.PdfWriter();pdf.add(new Uint8Array([255,216,1,2,255,217]),1200,1553);pdf.add(new Uint8Array([255,216,3,255,217]),800,600);
 const bytes=Buffer.from(await pdf.blob().arrayBuffer()),s=bytes.toString('latin1');assert.ok(s.startsWith('%PDF-1.4'));assert.match(s,/\/Count 2 \/Kids \[3 0 R 6 0 R\]/);assert.match(s,/\/Width 1200 \/Height 1553/);
 const start=Number(s.match(/startxref\n(\d+)/)[1]);assert.equal(bytes.subarray(start,start+4).toString(),'xref');
 const rows=s.slice(start).split('\n');for(let id=1;id<9;id++){const offset=Number(rows[3+id-1].slice(0,10));assert.ok(s.slice(offset).startsWith(id+' 0 obj\n'));}
 assert.throws(()=>new c.SFUCrowdmarkExport.PdfWriter().blob(),/No pages/);
 assert.throws(()=>pdf.add(new Uint8Array([0,1]),10,10),/Invalid/);
});
