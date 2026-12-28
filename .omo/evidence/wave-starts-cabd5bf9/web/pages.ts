// Work cabd5bf9: builds one page for each tree from its shipped web files (web/sendmode.js, web/sendwaves.js, web/style.css, web/index.html).
//   bun pages.ts <out folder> <name>=<tree> [<name>=<tree> ...]
// window.PILLS opens and closes the group as the composer does, and reads how many steps of the clock each pill's water has behind it.
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const [out, ...trees] = process.argv.slice(2);
if (!out || trees.length === 0) throw new Error("usage: bun pages.ts <out folder> <name>=<tree> ...");
mkdirSync(out, { recursive: true });
for (const [name, tree] of trees.map((entry) => entry.split("="))) {
	const web = join(resolve(tree!), "web"), css = await Bun.file(join(web, "style.css")).text(), html = await Bun.file(join(web, "index.html")).text();
	const entry = join(resolve(out), `${name}.entry.js`);
	await Bun.write(entry, `import { bendsBackdrop, mountSendModes } from ${JSON.stringify(join(web, "sendmode.js"))};
const group = document.querySelector(".send-modes"), send = document.getElementById("go");
let draft = "";
const modes = mountSendModes(group, { conv: () => "c", draft: () => draft, commands: () => [{ source: "skill", name: "skill:ultrawork" }, { source: "skill", name: "skill:mass-ulw" }],
	blocked: () => false, load() {}, emptied() {}, send() {}, lens: document.getElementById("send-lens-map"), sendButton: send, input: send, mac: true });
group.classList.toggle("refract", bendsBackdrop(navigator));
const say = (text) => { draft = text; modes.render(); };
window.PILLS = {
	open: () => say("글"), close: () => say(""),
	// Read from the running animations, so an old tree without a start of its own answers too.
	at: () => [...group.querySelectorAll(".send-mode")].map((pill) => pill.querySelector(".w").getAnimations().map((a) => Math.round((a.currentTime - (a.effect.getTiming().delay ?? 0)) * 24 / 1000))),
	running: () => document.getAnimations().filter((a) => a instanceof CSSAnimation).map((a) => a.playState),
};
document.fonts.ready.then(() => { window.PILLS.open(); document.documentElement.dataset.ready = "1"; });`);
	const built = await Bun.build({ entrypoints: [entry], format: "iife" });
	if (!built.success) throw new Error(built.logs.join("\n"));
	const js = (await built.outputs[0]!.text()).replaceAll("</script", "<\\/script");
	const markup = html.slice(html.indexOf('<div class="send-modes"'), html.indexOf("</svg>", html.indexOf('<svg class="send-lens"')) + 6);
	const words = "두 버튼의 물결은 버튼이 열릴 때마다 서로 다른 자리에서 시작합니다. 물결의 모양과 빠르기는 그대로입니다. ".repeat(8);
	await Bun.write(join(out, `${name}.html`), `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name}</title>
<style>${css}
body { display: block; margin: 0; } .messages-wrap { position: relative; height: 420px; overflow: hidden; } .words { margin: 0; padding: 16px; line-height: 1.6; }</style></head>
<body><div class="messages-wrap"><p class="words">${words}</p>${markup}</div></div><button id="go" type="button">보내기</button><script>${js}</script></body></html>
`);
	console.log("PAGE", name);
}
