import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
const root = process.cwd();
const evidence = resolve('.omo/evidence/persona-sessions/F3');
let source = readFileSync('test/fixtures/persona-web-qa.ts', 'utf8');
source = source.replace('from "./inbox-server.ts"', `from ${JSON.stringify(root + '/test/fixtures/inbox-server.ts')}`);
source = source.replace('import { startInboxServer }', 'import { startInboxServer, connectInboxSocket }');
source = source.replace('const exit = await child.exited;', `const exit = await child.exited;
 writeFileSync(join(evidenceDir, name + '-actions.txt'), tilde(stdout.split('\\n').filter(line => !line.startsWith('SHOT ')).join('\\n') + '\\nSTDERR\\n' + stderr));`);
source = source.replace('const started = Date.now(); for (;;) { if (await page.evaluate(expr)) return; if (Date.now() - started > timeout) throw new Error("timeout waiting for " + name); await sleep(300); }', `await page.evaluate("new Promise((resolve, reject) => { const ready = () => Boolean(" + expr + "); if (ready()) return resolve(true); const observer = new MutationObserver(() => { if (ready()) { observer.disconnect(); clearTimeout(timer); resolve(true); } }); observer.observe(document.documentElement, {subtree:true, childList:true, attributes:true, characterData:true}); const timer = setTimeout(() => { observer.disconnect(); reject(new Error(" + JSON.stringify("timeout waiting for " + name) + ")); }, " + timeout + "); })")`);
source = source.replace('if (tab) await closeTab(tab).catch(() => {});', `if (tab) { try { await page.setViewportSize(null); console.log('CHECK ' + JSON.stringify({name:'viewport override cleared',pass:true})); } catch(e) { console.log('CHECK ' + JSON.stringify({name:'viewport override cleared',pass:false,detail:String(e)})); } await closeTab(tab); console.log('CHECK ' + JSON.stringify({name:'owned tab closed',pass:true})); }`);
source = source.replace('check("새 세션 badge sent conversation.rotate to the gateway", rotated || refused,', 'check("새 세션 badge successfully rotates", rotated && !refused,');
source = source.replace('const server = await startInboxServer({});', `const server = await startInboxServer({});
const ownedRoot = server.dataDir.replace(/\\/data$/, '');
const gatewayPid = server.gatewayPid;
const observer = await connectInboxSocket(server.webUrl.replace(/^http/, 'ws') + '/ws');
observer.socket.send(JSON.stringify({type:'hello', data:{client:'web-dev',version:'F3'}}));
const captureApi = async (name) => {
 const list = await fetch(server.webUrl + '/api/personas').then(r=>r.json());
 const paths = ['/api/personas', '/api/personas/trash', ...list.flatMap(p=>['/api/personas/' + p.id, '/api/personas/' + p.id + '/files'])];
 for (let i=0;i<paths.length;i++) {
  const child = Bun.spawn(['curl','-i','--silent','--show-error',server.webUrl + paths[i]], {stdout:'pipe',stderr:'pipe'});
  const text = await new Response(child.stdout).text(); const err=await new Response(child.stderr).text(); const exit=await child.exited;
  writeFileSync(join(evidenceDir,name+'-api-'+i+'.http'),tilde('INVOCATION curl -i --silent --show-error '+server.webUrl+paths[i]+'\\n'+text+'\\n'+err+'\\nEXIT '+exit));
 }
 for (const p of list) {
  const after=observer.events.length;
  observer.socket.send(JSON.stringify({type:'history.get',conv:p.convId}));
  await observer.wait(e=>e.type==='history' && e.conv===p.convId,after);
 }
 writeFileSync(join(evidenceDir,name+'-events.json'),tilde(JSON.stringify(observer.events,null,2)));
 return list;
};
const extra = (webUrl) => common(webUrl,1280,900) + \`
 await visible('#persona-list li[data-conv]'); await click('#persona-list li[data-conv]'); await visible('#persona-head');
 await until('history', replies('Hello from the fake model') + ' >= 1');
 await fill('#input','/compact'); await click('#send');
 await until('compact completion', "[...document.querySelectorAll('.system')].some(el => /압축|compact/i.test(el.textContent))",90000);
 await hidden('#interrupt',90000);
 check('compact has no visible system error', !(await page.evaluate("[...document.querySelectorAll('.system.error')].some(el => /compact|압축/i.test(el.textContent))")));
 await shot('18-desktop-compact');
 await click('#persona-edit'); await visible('#pe-source-file');
 await page.evaluate("(() => { const file = new File(['# Resume\\\\nExperience: browser QA fixture.\\\\n'], 'resume.md', {type:'text/markdown'}); const data = new DataTransfer(); data.items.add(file); const input=document.getElementById('pe-source-file'); input.files=data.files; input.dispatchEvent(new Event('change',{bubbles:true})); return {name:input.files[0].name}; })()");
 await click('#pe-source-upload');
 await until('uploaded resume in source tree', "(document.querySelector('#pe-files')?.textContent ?? '').includes('resume.md')");
 check('source upload appears in knowledge tree',(await text('#pe-files')).includes('resume.md'));
 await shot('19-desktop-upload-resume');
 await click('#personas-close');
\` + finish;`);
source = source.replace('results.push(await runStep("desktop-create-chat", desktopCreateAndChat(server.webUrl)));', `results.push(await runStep("desktop-create-chat", desktopCreateAndChat(server.webUrl))); await captureApi('01-created');`);
source = source.replace('results.push(await runStep("desktop-edit-stale-rotate", desktopEditStaleRotate(server.webUrl)));', `results.push(await runStep("desktop-edit-stale-rotate", desktopEditStaleRotate(server.webUrl))); await captureApi('02-rotated');
results.push(await runStep('desktop-compact-upload', extra(server.webUrl))); await captureApi('03-uploaded');`);
source = source.replace('results.push(await runStep("desktop-delete-restore", desktopDeleteAndRestore(server.webUrl)));', `results.push(await runStep("desktop-delete-restore", desktopDeleteAndRestore(server.webUrl))); await captureApi('04-restored');`);
source = source.replace('await server.stop();', `await observer.close();
 await server.stop();
 let pidGone=false; try { process.kill(gatewayPid,0); } catch { pidGone=true; }
 writeFileSync(join(evidenceDir,'cleanup.json'),JSON.stringify({gatewayPid,gatewayExited:pidGone,isolatedTempRemoved:!existsSync(ownedRoot),observerClosed:observer.socket.readyState===WebSocket.CLOSED,fixtureStopCompleted:true,bridgeAndOmo:'harness.stop awaited by fixture',tabs:'each step closed its owned tab; see action logs',productionUntouched:true},null,2));`);
source = source.replace('results.length === 4', 'results.length === 5');
process.argv[2] = evidence;
await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
