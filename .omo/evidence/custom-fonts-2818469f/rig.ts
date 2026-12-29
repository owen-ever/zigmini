// Work 2818469f: an isolated real gateway without an engine, whose history holds the messages of the font checks.
// Used by web/qa.ts and app/appqa.ts. Nothing here touches the installed gateway or its home.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const ROOT = resolve(import.meta.dir, "../../..");
export const LAST = "마지막 줄입니다. The last line, 0123456789.";
const ANSWER = `# 폰트 확인 Font check

보통 글자와 **굵은 글자**, 그리고 \`한 줄 코드 inline\`입니다. The quick brown fox jumps over the lazy dog. 0123456789

- 받침이 많은 글자: 값, 넓다, 읽는, 앉아, 뷁, 쫓겨
- 기본 폰트에 없을 수 있는 글자: 龜 鬱 / ไทย / العربية / Ω ж / 😀 → ✓

| 항목 | 값 |
| --- | --- |
| 이름 | 지그미니 zigmini |
| 크기 | 1,234,567 바이트 |

\`\`\`ts
const answer = "코드는 고정폭입니다"; // iiii WWWW
return answer.length;
\`\`\``;

export interface Rig {
	readonly web: string;
	readonly root: string;
	readonly lanPort: number;
	/** `restart` starts the same home again, as after an update. */
	restart(): Promise<void>;
	stop(): Promise<void>;
}

const port = () => {
	const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
	const free = probe.port!;
	void probe.stop(true);
	return free;
};

/** `phoneHost` is the name under which a phone reaches this computer (10.0.2.2 on an emulator); `webDir` holds the pages to serve. */
export async function startRig(phoneHost = "10.0.2.2", webDir = join(ROOT, "web")): Promise<Rig> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-fonts-qa-"))), home = join(root, "home");
	for (const dir of ["data", "transcripts", "media", "secrets", "user", "omo/sessions", "omo/agent", "omo/work"]) mkdirSync(join(home, dir), { recursive: true });
	const [webPort, lanPort, tlsPort] = [port(), port(), port()], web = `http://127.0.0.1:${webPort}`;
	writeFileSync(join(home, "access.json"), JSON.stringify({ url: `http://${phoneHost}:${lanPort}` }));
	writeFileSync(join(home, "secrets/omo-ws-token"), "none", { mode: 0o600 });
	const { Store } = await import(join(ROOT, "src/store.ts"));
	const store = new Store(join(home, "data"));
	store.appendEvent("main", "message.user", { text: "폰트가 바뀌는지 보여 주세요. Show me the font.", trust: "owner" });
	store.appendEvent("main", "message.final", { itemId: "qa1", text: ANSWER });
	store.appendEvent("main", "message.final", { itemId: "qa2", text: LAST });
	store.close?.();
	const start = async () => {
		const child = Bun.spawn(["bun", "src/main.ts"], {
			cwd: ROOT, stdin: "ignore", stdout: Bun.file(join(root, "gateway.log")), stderr: Bun.file(join(root, "gateway.err")),
			env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, LANG: "en_US.UTF-8", USER: process.env.USER, LOGNAME: process.env.LOGNAME,
				HOME: join(home, "user"), ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort), ZGW_LAN_HOST: "127.0.0.1",
				ZGW_LAN_PORT: String(lanPort), ZGW_LAN_TLS_PORT: String(tlsPort), ZGW_DATA_DIR: join(home, "data"), ZGW_TRANSCRIPT_DIR: join(home, "transcripts"),
				ZGW_MEDIA_DIR: join(home, "media"), ZGW_WEB_DIR: webDir, ZGW_OMO_URL: "ws://127.0.0.1:9", ZGW_OMO_TOKEN_FILE: join(home, "secrets/omo-ws-token"),
				ZGW_OMO_CWD: join(home, "omo/work"), ZGW_OMO_SESSION_DIR: join(home, "omo/sessions"), ZGW_OMO_AGENT_DIR: join(home, "omo/agent"),
				ZGW_HEAVY_SLOTS: "off", ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000", ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9" },
		});
		for (const end = Date.now() + 60_000; !(await fetch(`${web}/api/health`).then((res) => res.ok, () => false));) {
			if (Date.now() > end || child.exitCode !== null) {
				child.kill();
				throw new Error(`the gateway did not start: ${readFileSync(join(root, "gateway.err"), "utf8").slice(-800)}`);
			}
			await Bun.sleep(100);
		}
		return child;
	};
	let gateway = await start();
	const end = async () => { gateway.kill("SIGTERM"); await gateway.exited; };
	const language = await fetch(`${web}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: "ko" }) });
	if (!language.ok) throw new Error("the language was not saved");
	return {
		web, root, lanPort,
		restart: async () => { await end(); gateway = await start(); },
		stop: async () => { await end(); rmSync(root, { recursive: true, force: true }); },
	};
}

export interface FontState { readonly selected: string | null; readonly fonts: readonly { readonly id: string; readonly name: string }[]; readonly added?: string }

export async function upload(web: string, file: string): Promise<string> {
	const res = await fetch(`${web}/api/settings/fonts`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: Bun.file(file) });
	const state = await res.json() as FontState & { error?: string };
	if (!state.added) throw new Error(`upload refused: ${state.error}`);
	return state.added;
}

export const fonts = async (web: string): Promise<FontState> => await (await fetch(`${web}/api/settings/fonts`)).json() as FontState;

export async function pick(web: string, selected: string | null): Promise<void> {
	const res = await fetch(`${web}/api/settings/fonts`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ selected }) });
	if (!res.ok) throw new Error(`pick refused: ${res.status}`);
}

export async function remove(web: string, id: string): Promise<void> {
	const res = await fetch(`${web}/api/settings/fonts/${id}`, { method: "DELETE" });
	if (!res.ok) throw new Error(`delete refused: ${res.status}`);
}
