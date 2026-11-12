// Actual repository UI + client-only synthetic HTTP/WS. No host/auth/parser/model claim.
import { strictEqual, ok, deepStrictEqual } from "node:assert/strict";
import { mkdir, mkdtemp, rename, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { server } from "./server.ts";

const modulePath = process.argv[2];
if (!modulePath) throw new Error("browser_module_required");
const { loadOmowright } = await import(modulePath);
const { omowright: browserAPI } = await loadOmowright();
const profile = await mkdtemp(join(tmpdir(), "attachments293-t7-chrome-"));
const evidence = resolve(process.env.ATTACHMENT_QA_EVIDENCE ?? resolve(import.meta.dir, "../../../../.omo/evidence/attachments-293/task-7"));
await mkdir(evidence, { recursive: true });
const outcomes: unknown[] = [];
const control = async (body: unknown) => {
	const result = await fetch(new URL("/__fixture/control", server.url), { method: "POST", body: JSON.stringify(body) });
	strictEqual(result.status, 200);
};
const trace = async (): Promise<Record<string, unknown>[]> => (await fetch(new URL("/__fixture/trace", server.url))).json();
const browser = await browserAPI.connectPipe({
	browserPath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
	browserArgs: ["--headless", "--no-first-run", "--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--user-data-dir=${profile}`],
	storageRoot: profile, dialogPolicy: { accept: false },
});
try {
	for (const width of [390, 1440]) for (const theme of ["light", "dark"]) {
		if (process.argv[3] === "lifecycle" && (width !== 1440 || theme !== "dark")) continue;
		await control({ resetMessages: true });
		const page = await browser.newTab("about:blank");
		const session = await page.resolveSessionId();
		await browserAPI.emulate(page, width === 390 ? "iphone-14" : "desktop-1440");
		await page.cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }, { name: "prefers-reduced-motion", value: "reduce" }] }, session);
		await page.cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: "localStorage.setItem('zgw.tour.done','1');localStorage.setItem('zgw.clap.enabled','0');localStorage.setItem('zgw.tts.enabled','0');" }, session);
		const wait = async (condition: string) => page.evaluate(`new Promise((resolve,reject)=>{
			const timer=setTimeout(()=>{observer.disconnect();reject(Error('state signal timeout: '+${JSON.stringify(condition)}))},10000);
			const check=()=>{if(${condition}){clearTimeout(timer);observer.disconnect();resolve(true)}};
			const observer=new MutationObserver(check);observer.observe(document,{subtree:true,childList:true,attributes:true,characterData:true});check();
		})`);
		const shot = async (state: string) => {
			const frame = Buffer.from(await page.screenshot());
			strictEqual(frame.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
			const dimensions = await page.evaluate("({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,theme:matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light',touch:navigator.maxTouchPoints})");
			strictEqual(dimensions.width, width); strictEqual(dimensions.theme, theme);
			strictEqual(frame.readUInt32BE(16), width * dimensions.dpr);
			const contrast = await page.evaluate(`(() => {
				const rgb=s=>s.match(/[\\d.]+/g)?.slice(0,3).map(Number);
				const light=c=>c.map(v=>{const x=v/255;return x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4}).reduce((s,x,i)=>s+x*[0.2126,0.7152,0.0722][i],0);
				return [...document.querySelectorAll('.document-chip span,.document-chip strong,.document-chip a,#host-file-query,.host-file-option,.host-file-nav button')]
					.filter(e=>e.getClientRects().length&&!e.matches(':disabled')).map(e=>{
						let p=e;while(p&&getComputedStyle(p).backgroundColor==='rgba(0, 0, 0, 0)')p=p.parentElement;
						const fg=rgb(getComputedStyle(e).color),bg=rgb(getComputedStyle(p??document.body).backgroundColor);
						const a=light(fg),b=light(bg);return {tag:e.tagName,ratio:(Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)};
					});
			})()`);
			for (const sample of contrast) ok(sample.ratio >= 4.5, `text contrast ${sample.tag}: ${sample.ratio}`);
			await writeFile(join(evidence, `${width}-${theme}-${state}.png`), frame);
			outcomes.push({ capture: `${width}-${theme}-${state}.png`, dimensions, contrast });
			console.log("T7_BROWSER_STATE", JSON.stringify({ width, theme, state }));
		};
		await page.goto(String(server.url));
		// Navigation can install the adapter's default viewport; pin the actual target afterwards.
		await browserAPI.emulate(page, width === 390 ? "iphone-14" : { ...browserAPI.DEVICE_PRESETS["desktop-1440"], height: 1000 });
		await wait("document.querySelector('#host-files')?.disabled===false");
		console.log(browserAPI.compactSnapshot(await page.snapshot()));
		await shot("initial");
		// Empty menu Enter cannot send, Shift+Enter remains native textarea editing.
		const before = (await trace()).filter(e => e.type === "input.text").length;
		await page.locator("#input").fill("@does-not-exist");
		await wait("document.querySelector('#host-file-menu')?.hidden===false && document.querySelector('#host-file-list')?.children.length===0 && document.querySelector('.host-file-menu [role=status]')?.textContent.length>0");
		await page.locator("#input").press("Enter");
		strictEqual((await trace()).filter(e => e.type === "input.text").length, before);
		await page.locator("#input").press("Escape");
		strictEqual(await page.evaluate("document.querySelector('#input').value"), "@does-not-exist");
		await page.locator("#input").fill("line");
		await page.locator("#input").press("Shift+Enter");
		ok((await page.evaluate("document.querySelector('#input').value")).includes("\n"));
		// Pending selection is observable before release. No fixed success delay.
		await control({ holdSelection: true });
		await page.locator("#input").fill("앞  @보고서 뒤");
		await page.evaluate("const box=document.querySelector('#input');box.setSelectionRange(box.value.indexOf(' 뒤'),box.value.indexOf(' 뒤'));box.dispatchEvent(new Event('input',{bubbles:true}));");
		await wait("document.querySelector('#host-file-list')?.children.length===1 && document.querySelector('#input').hasAttribute('aria-activedescendant')");
		await shot("picker");
		const active = await page.evaluate("({role:document.querySelector('#host-file-query').getAttribute('role'),id:document.querySelector('#host-file-query').getAttribute('aria-activedescendant'),selected:document.querySelector('#host-file-list [aria-selected=true]')?.id})");
		strictEqual(active.role, "combobox"); strictEqual(active.id, active.selected);
		if (width === 390) {
			const rect = await page.evaluate("const r=document.querySelector('#host-file-list [role=option]').getBoundingClientRect();({x:r.x+r.width/2,y:r.y+r.height/2})");
			await page.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [rect] }, session);
			await page.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }, session);
		} else await page.locator("#input").press("Tab");
		await wait("document.querySelector('#document-tray')?.children.length===1");
		strictEqual(await page.evaluate("document.querySelector('#input').value"), "앞  @보고서 뒤");
		strictEqual(await page.evaluate("document.querySelector('#send').disabled"), true);
		await shot("selecting");
		await control({ holdSelection: false, release: true });
		await wait("document.querySelector('#send')?.disabled===false && document.querySelector('#document-tray')?.textContent.includes('PDF')");
		strictEqual(await page.evaluate("document.querySelector('#input').value"), "앞   뒤");
		await shot("ready");
		await page.locator("#send").click();
		await wait("document.querySelector('#document-tray')?.children.length===0 && document.querySelector('.msg .document-chip')");
		await shot("sent");
		if (width === 1440 && theme === "dark") {
			// Exact input events, not a real OS IME claim. Composition and key229 cannot select/send.
			const count = (await trace()).filter(e => e.type === "input.text").length;
			await page.locator("#input").fill("@보고서");
			await wait("document.querySelector('#input').hasAttribute('aria-activedescendant')");
			await page.evaluate("const b=document.querySelector('#input');b.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));b.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',keyCode:229,isComposing:true,bubbles:true}));");
			strictEqual((await trace()).filter(e => e.type === "input.text").length, count);
			await page.evaluate("document.querySelector('#input').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));");
			await wait("document.querySelector('#input').hasAttribute('aria-activedescendant')");
			await page.locator("#input").press("Escape");
			// verify-t7 F3: the browser's own IME controller through CDP (Input.imeSetComposition) starts a renderer-made
			// composition (trusted events, keyCode 229 with isComposing). This is still not the macOS input method.
			await page.locator("#input").fill("@보고서");
			await wait("document.querySelector('#input').hasAttribute('aria-activedescendant')");
			const imeCount = (await trace()).filter(e => e.type === "input.text").length;
			await page.evaluate("globalThis.__t7Ime=[];for(const type of ['compositionstart','compositionupdate','compositionend','keydown']){document.querySelector('#input').addEventListener(type,e=>globalThis.__t7Ime.push({type,key:e.key,keyCode:e.keyCode,isComposing:e.isComposing,isTrusted:e.isTrusted,data:e.data}))}");
			let cdpIme = "not-attempted";
			try {
				await page.cdp.send("Input.imeSetComposition", { text: "ㅂ", selectionStart: 1, selectionEnd: 1 }, session);
				await page.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Process", code: "Enter", windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 }, session);
				await page.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Process", code: "Enter", windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 }, session);
				cdpIme = "dispatched";
			} catch (error) { cdpIme = `unavailable: ${error instanceof Error ? error.message : String(error)}`; }
			const imeEvents = await page.evaluate("globalThis.__t7Ime");
			const imeMenuHidden = await page.evaluate("document.querySelector('#host-file-menu').hidden");
			strictEqual((await trace()).filter(e => e.type === "input.text").length, imeCount);
			if (cdpIme === "dispatched") await page.cdp.send("Input.imeSetComposition", { text: "", selectionStart: 0, selectionEnd: 0 }, session);
			await page.locator("#input").press("Escape");
			await page.locator("#input").fill("");
			outcomes.push({ cdpIme, imeMenuHidden, imeEvents, osIme: "not driven: no available tool switches the macOS input source or types through it without taking the owner's keyboard focus" });
			// Directory page50, explicit hidden files, Home/Computer/parent: only opaque server tokens.
			await page.locator("#input").fill("@");
			await wait("document.querySelector('#host-file-list')?.children.length===50");
			await shot("page50");
			await page.locator("#input").press("ArrowUp");
			strictEqual(await page.evaluate("document.querySelector('#input').getAttribute('aria-activedescendant')"), "host-file-option-49");
			await shot("page50-end");
			await page.locator("#input").press("ArrowDown");
			for (let key = 0; key < 4; key++) await page.locator("#input").press("ArrowDown");
			strictEqual(await page.evaluate("document.querySelector('#input').getAttribute('aria-activedescendant')"), "host-file-option-5");
			strictEqual(await page.evaluate("document.querySelector('#input').value"), "@");
			await page.locator("#input").fill("/기");
			await wait("document.querySelector('#slash-menu').hidden===false && document.querySelector('#host-file-menu').hidden");
			await page.locator("#input").press("ArrowDown");
			await page.locator("#input").press("Tab");
			ok((await page.evaluate("document.querySelector('#input').value")).startsWith("/기기"));
			await page.locator("#input").fill("@");
			await wait("document.querySelector('#host-file-list')?.children.length===50 && document.querySelector('#slash-menu').hidden");
			await page.locator(".host-file-nav input[type=checkbox]").click();
			await wait("document.querySelector('#host-file-hidden').checked");
			await page.getByText("컴퓨터", { exact: true }).click();
			await wait("document.querySelector('#input').hasAttribute('aria-activedescendant')");
			await page.getByText("홈", { exact: true }).click();
			await wait("document.querySelector('#input').hasAttribute('aria-activedescendant')");
			await page.getByText("상위 폴더", { exact: true }).click();
			await wait("document.querySelector('#input').hasAttribute('aria-activedescendant')");
			await page.getByText("다음 50개", { exact: true }).click();
			await wait("document.querySelector('#host-file-list')?.textContent.includes('page-two.md')");
			await page.locator("#input").press("Escape");
			await page.locator("#input").fill("@");
			await wait("document.querySelector('#host-file-query')");
			await page.locator("#host-file-query").fill("한글");
			await wait("document.querySelector('#host-file-list')?.children.length===1 && document.activeElement.id==='host-file-query'");
			const beforeQueryIme = (await trace()).filter(e => e.type === "input.text").length;
			await page.evaluate("const q=document.querySelector('#host-file-query');q.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));q.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',keyCode:229,isComposing:true,bubbles:true}));");
			strictEqual((await trace()).filter(e => e.type === "input.text").length, beforeQueryIme);
			await page.locator("#host-file-query").press("Escape");
			await page.locator("#input").fill("after composition cancel");
			await page.locator("#send").click();
			await wait("document.querySelector('#input').value===''");
			// Selection transport retry preserves operation ID and selects only one snapshot.
			await control({ failSelectionReceipt: true });
			await page.locator("#input").fill("@보고서");
			await wait("document.querySelector('#input').hasAttribute('aria-activedescendant')");
			await page.locator("#input").press("Enter");
			await wait("document.querySelector('#document-tray button')?.textContent.length>1");
			await shot("error");
			await page.locator("#document-tray button").first().click();
			await wait("document.querySelector('#send').disabled===false");
			const selectCalls = (await trace()).filter(e => typeof e.path === "string" && e.path.endsWith("/select"));
			deepStrictEqual(selectCalls.at(-1)?.body, selectCalls.at(-2)?.body);
			await page.locator("#document-tray button[aria-label]").click();
			await wait("document.querySelector('#document-tray').children.length===0");
			// verify-t7 F1/F4: a selection that keeps failing with an unknown code shows generic text and its chip leaves on remove.
			const generic = await page.evaluate("import('/i18n.js').then(({t})=>t('documents.unknownError'))");
			await control({ refuseSelection: "fixture_unknown_code_t7" });
			await page.locator("#input").fill("@보고서");
			await wait("document.querySelector('#input').hasAttribute('aria-activedescendant')");
			await page.locator("#input").press("Enter");
			await wait("document.querySelector('#document-tray .document-chip button:not([aria-label])')");
			await control({ holdSelection: true });
			await page.locator("#document-tray .document-chip button:not([aria-label])").click();
			await wait("document.querySelector('#document-tray .document-chip') && !document.querySelector('#document-tray .document-chip button:not([aria-label])')");
			await control({ holdSelection: false, release: true });
			await wait("document.querySelector('#document-tray .document-chip button:not([aria-label])')");
			const refused = (await trace()).filter(e => typeof e.path === "string" && e.path.endsWith("/select"));
			deepStrictEqual(refused.at(-1)?.body, refused.at(-2)?.body);
			const failedText = await page.evaluate("document.querySelector('#document-tray').textContent + '\\n' + document.querySelector('#document-note').textContent");
			strictEqual(failedText.includes("fixture_unknown_code_t7"), false);
			ok(failedText.includes(generic));
			strictEqual(await page.evaluate("document.querySelector('#send').disabled"), true);
			await shot("error-generic");
			await page.locator("#document-tray button[aria-label]").click();
			await wait("document.querySelector('#document-tray').children.length===0 && document.querySelector('#send').disabled===false");
			strictEqual(await page.evaluate("document.querySelector('#document-note').textContent"), "");
			await shot("error-removed");
			await control({ refuseSelection: false });
			// verify-t7 F5: a closed menu leaves no combobox popup and no textbox reference to it.
			await page.locator("#input").fill("@보고서");
			await wait("document.querySelector('#input').getAttribute('aria-controls')==='host-file-list' && document.querySelector('#host-file-menu [role=combobox]')");
			await page.locator("#input").press("Escape");
			await wait("document.querySelector('#host-file-menu').hidden && !document.querySelector('#input').hasAttribute('aria-controls') && !document.querySelector('#input').hasAttribute('aria-activedescendant') && !document.querySelector('#host-file-menu [role=combobox]')");
			strictEqual(await page.evaluate("document.querySelector('#input').value"), "@보고서");
			await page.locator("#input").fill("");
			// A late selection belongs to A's stored draft, never B's current text/chips.
			await control({ holdSelection: true });
			await page.locator("#input").fill("A @보고서");
			await wait("document.querySelector('#input').hasAttribute('aria-activedescendant')");
			await page.locator("#input").press("Enter");
			await wait("document.querySelector('#document-tray').children.length===1");
			await page.getByText("Client fixture B", { exact: true }).click();
			await page.locator("#input").fill("draft B");
			await page.evaluate("globalThis.__t7Network=new Promise((resolve,reject)=>{const timer=setTimeout(()=>{o.disconnect();reject(Error('network signal timeout'))},10000);const o=new PerformanceObserver(list=>{if(list.getEntries().some(e=>e.name.includes('/api/attachments/'))){clearTimeout(timer);o.disconnect();resolve(true)}});o.observe({type:'resource'})});true");
			await control({ holdSelection: false, release: true });
			await page.evaluate("globalThis.__t7Network");
			await page.evaluate("new Promise(requestAnimationFrame)");
			strictEqual(await page.evaluate("document.querySelector('#input').value"), "draft B");
			strictEqual(await page.evaluate("document.querySelector('#document-tray').children.length"), 0);
			await page.locator("#conv-list li").click();
			await wait("document.querySelector('#document-tray').children.length===1 && document.querySelector('#send').disabled===false");
			strictEqual(await page.evaluate("document.querySelector('#input').value"), "A ");
			await shot("late-A-restored");
			await page.locator("#document-tray button[aria-label]").click();
			await wait("document.querySelector('#document-tray').children.length===0");
			// Cancellation while selecting cannot resurrect a chip after receipt/status.
			await control({ holdSelection: true });
			await page.locator("#input").fill("@보고서");
			await wait("document.querySelector('#input').hasAttribute('aria-activedescendant')");
			await page.locator("#input").press("Enter");
			await wait("document.querySelector('#document-tray').children.length===1");
			await page.locator("#document-tray button[aria-label]").click();
			await control({ holdSelection: false, release: true });
			await wait("document.querySelector('#document-tray').children.length===0");
			strictEqual(await page.evaluate("document.querySelector('#input').value"), "@보고서");
			// A cancelled selection whose receipt was lost must expose an explicit same-operation recovery.
			await control({ holdSelection: true, failSelectionReceipt: true });
			await page.locator("#input").fill("@보고서");
			await wait("document.querySelector('#input').hasAttribute('aria-activedescendant')");
			await page.locator("#input").press("Enter");
			await wait("document.querySelector('#document-tray').children.length===1");
			await page.locator("#document-tray button[aria-label]").click();
			await control({ holdSelection: false, release: true });
			await wait("document.querySelector('#document-tray .document-chip button:not([aria-label])')");
			await shot("cancelled-lost-receipt");
			await page.locator("#document-tray .document-chip button:not([aria-label])").click();
			await wait("document.querySelector('#document-tray').children.length===0");
			// Explicit encoding request uses the selected snapshot and a UUID operation.
			await page.locator("#input").fill("@한글");
			await wait("document.querySelector('#input').hasAttribute('aria-activedescendant')");
			await page.locator("#input").press("Enter");
			await wait("document.querySelector('#document-tray select') && document.querySelector('#send').disabled");
			await shot("encoding");
			const priorError = await page.evaluate("import('/i18n.js').then(({t})=>t('documents.encoding_required'))");
			await page.locator("#document-tray select").selectOption("cp949");
			await wait("document.querySelector('#send').disabled===false");
			// The shipped error copy disappears when the actual encoding request succeeds.
			strictEqual((await page.evaluate("document.querySelector('#document-tray').textContent")).includes(priorError), false);
			await page.locator("#input").fill("");
			await control({ holdAck: true });
			await page.locator("#send").click();
			await wait("document.querySelector('#input').readOnly");
			await shot("awaiting");
			await control({ disconnect: true });
			await wait("document.querySelector('#host-files').disabled");
			await wait("document.querySelector('#document-tray > button:last-child').disabled===false");
			await page.locator("#document-tray button").last().click();
			await wait("document.querySelector('#document-tray').children.length===0");
			const sends = (await trace()).filter(e => e.type === "input.text");
			deepStrictEqual(sends.at(-1), sends.at(-2));
			await control({ holdAck: false, releaseAck: true });
			strictEqual(await page.evaluate("document.querySelector('#messages').textContent.includes('[Attached:')"), false);
			await shot("file-only");
			// A document-only stored message remains referenceable; wire carries the canonical seq, not copied filenames.
			await page.locator(".msg-ref-btn").last().click();
			await page.locator("#send").click();
			await wait("document.querySelector('#ref-list').children.length===0");
			// Markup filenames are text nodes, never executable preview HTML.
			await page.locator("#input").fill("@html");
			await wait("document.querySelector('#input').hasAttribute('aria-activedescendant')");
			await page.locator("#input").press("Enter");
			await wait("document.querySelector('#send').disabled===false && document.querySelector('#document-tray').children.length===1");
			strictEqual(await page.evaluate("document.querySelector('#document-tray img')===null && globalThis.injected===undefined"), true);
			await shot("inert-filename");
			await page.locator("#document-tray button[aria-label]").click();
			await wait("document.querySelector('#document-tray').children.length===0");
			await control({ capability: null });
			await wait("document.querySelector('#host-files').disabled");
			await shot("unsupported");
			await control({ capability: 1, language: "en" });
			await wait("document.querySelector('#host-files').disabled===false && document.querySelector('#host-files').textContent==='Mac files'");
			await page.locator("#input").fill("@보고서");
			await wait("document.querySelector('#input').hasAttribute('aria-activedescendant')");
			await shot("english-picker");
			await page.locator("#input").press("Escape");
			await control({ language: "ko" });
			// Clipboard/drop/file-input events run the unchanged real image listeners, then real multipart upload.
			for (const inputKind of ["paste", "drop", "file"]) {
				await page.evaluate(`(async()=>{
					const c=document.createElement('canvas');c.width=80;c.height=40;c.getContext('2d').fillRect(0,0,80,40);
					const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));
					const dt=new DataTransfer();dt.items.add(new File([blob],'client-fixture.png',{type:'image/png'}));
					${inputKind === "paste" ? "document.querySelector('#input').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));"
						: inputKind === "drop" ? "document.querySelector('#composer').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));"
							: "const f=document.querySelector('#attach-input');f.files=dt.files;f.dispatchEvent(new Event('change',{bubbles:true}));"}
				})()`);
				await wait("document.querySelector('#attach-tray .attach-thumb')");
				if (inputKind !== "file") await page.locator("#attach-tray button").click();
			}
			await page.locator("#input").fill("image fixture");
			await page.locator("#send").click();
			await wait("document.querySelector('#messages .msg-images img')");
			await page.evaluate("new Promise((resolve,reject)=>{const img=document.querySelector('#messages .msg-images img');const timer=setTimeout(()=>reject(Error('image load timeout')),10000);const done=()=>{clearTimeout(timer);img.naturalWidth>0?resolve(true):reject(Error('invalid image'))};img.addEventListener('load',done,{once:true});img.addEventListener('error',()=>reject(Error('image error')),{once:true});if(img.complete)done()})");
			await shot("image-regression");
			outcomes.push({ deterministicTraces: ["composition229", "cdp-ime-composition", "refused-selection-generic-text-removable", "closed-menu-aria", "directory-page50", "opaque-navigation", "explicit-hidden", "operation-retry", "A-to-B-late-selection", "cancel-late-receipt", "encoding-choice", "submission-retry", "file-only-fallback", "document-reference", "inert-filename", "reconnect-downgrade", "bilingual"] });
		}
		outcomes.push({ width, theme, assertions: ["empty-menu-no-send", "escape-literal", "shift-enter-newline", "active-option", width === 390 ? "real-touch" : "tab-select", "no-partial-send", "active-span-only", "metadata-chip"] });
		await browserAPI.emulate(page, null);
		await page.cdp.send("Emulation.setEmulatedMedia", { features: [] }, session);
		await page.close();
	}
	console.log("T7_BROWSER_MATRIX", JSON.stringify({ level: "client-only synthetic APIs / real changed DOM", outcomes }));
} finally {
	await browser.close();
	server.stop(true);
	const destination = join(homedir(), ".Trash", basename(profile));
	console.log("T7_BROWSER_CLEANUP", JSON.stringify({ source: profile.replace(homedir(), "~"), destination: destination.replace(homedir(), "~"), action: "move-to-trash" }));
	await rename(profile, destination);
}
