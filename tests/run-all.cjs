'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-results');fs.mkdirSync(out,{recursive:true});
const suites = [['unit', 'tests'], ['browser', 'tests/browser'], ['e2e', '.github/tests']].map(([name, directory]) => [
  name,
  fs.readdirSync(path.join(root, directory)).filter(file => file.endsWith('.test.cjs')).sort()
    .map(file => path.join(directory, file)),
]);
const result={schema:'sfu-helper-test-report/v1',extensionVersion:JSON.parse(fs.readFileSync(path.join(root,'extension','manifest.json'))).version,executedAt:new Date().toISOString(),node:process.version,data:{publicProgramPages:require('./fixtures/public-programs.json').programs.length,officialOutlineResponses:require('./fixtures/public-outlines.json').responses.filter(r=>r.data).length,studentHistories:'synthetic; no private student records',browser:'real Chromium; mocked chrome.storage/runtime and third-party network',e2e:'installed extension in an isolated Chromium profile; synthetic mySchedule page'},suites:[]};
for(const [name,files] of suites){const start=Date.now(),run=spawnSync(process.execPath,['--test','--test-reporter=junit',...files],{cwd:root,encoding:'utf8',maxBuffer:32*1024*1024});fs.writeFileSync(path.join(out,name+'.xml'),run.stdout||'');if(run.stderr)fs.writeFileSync(path.join(out,name+'-stderr.txt'),run.stderr);const tests=(run.stdout.match(/<testcase\b/g)||[]).length,failures=(run.stdout.match(/<failure\b/g)||[]).length,skipped=(run.stdout.match(/<skipped\b/g)||[]).length;result.suites.push({name,status:run.status===0?'passed':'failed',tests,failures,skipped,durationMs:Date.now()-start,report:'test-results/'+name+'.xml'});console.log(`${name}: ${tests} tests, ${failures} failures, ${skipped} skipped (${Date.now()-start} ms)`);if(run.error)console.error(run.error.message);}
result.status=result.suites.every(r=>r.status==='passed')?'passed':'failed';result.tests=result.suites.reduce((n,r)=>n+r.tests,0);fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(result,null,2)+'\n');process.exitCode=result.status==='passed'?0:1;
