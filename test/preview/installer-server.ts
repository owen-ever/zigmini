// Design preview of the installer page of `zigmini setup` (web/onboarding-bootstrap), one server for each state, without an
// install: the page's own server (src/cli/onboarding-server.ts) runs with a fake engine install that stops where it should.
// Run: bun test/preview/installer-server.ts [first port]   (127.0.0.1 only; default 5181, the states in the order of STATES)
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startOnboarding } from "../../src/cli/onboarding-server.ts";

const STATES = ["language", "consent", "license", "install", "installing", "failed", "start"] as const;
const first = Number(process.argv[2] ?? 5181);
const lang = process.argv[3] === "en" ? "en" : "ko";
const home = mkdtempSync(join(tmpdir(), "zgw-installer-preview-"));
process.on("exit", () => rmSync(home, { recursive: true, force: true }));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(0));

const NOTICE = { en: "zigmini lets agents run commands and change files with your rights on this computer.\n\nType \"동의\" (I agree) to go on.", ko: "zigmini는 에이전트가 이 컴퓨터에서 사용자의 권한으로 명령을 실행하고 파일을 바꾸게 합니다.\n\n계속하려면 \"동의\"라고 적으세요." };

for (const [at, state] of STATES.entries()) {
	const page = startOnboarding({
		home, lang, licenseNeeded: true, webUrl: "http://127.0.0.1:5192/setup",
		consent: { home, kind: "npm", notice: () => ({ version: 1, text: NOTICE[lang] }), zigminiVersion: "0.0.0-preview", now: () => new Date() },
		licenseSummary: (of) => (of === "ko" ? "에이전트 엔진 omo-ai의 라이선스입니다. 개인과 회사가 무료로 쓸 수 있습니다." : "The license of the agent engine omo-ai. People and companies may use it for free."), licenseText: () => "license",
		install: async ({ onPhase }) => {
			if (state === "start") return "0.0.0-preview";
			onPhase("download");
			if (state === "failed") throw new Error("network_unreachable");
			onPhase("license");
			onPhase("check");
			return await new Promise<string>(() => {});
		},
		finish: async () => 0, randomToken: () => "t".repeat(64), lock: { dir: mkdtempSync(join(home, "lock-")), pid: process.pid, alive: () => false },
	});
	if ("busy" in page) throw new Error("busy");
	const headers = { cookie: (await fetch(page.url, { redirect: "manual" })).headers.get("set-cookie")!.split(";")[0]!, "x-zigmini-setup": "1", "content-type": "application/json" };
	const origin = new URL(page.url).origin;
	const post = (path: string, body: unknown) => fetch(`${origin}/api/setup/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
	if (state !== "language") await post("language", { lang });
	if (at > 1) await post("consent", { answer: "동의" });
	if (at > 2) await post("license", { accept: true });
	if (at > 3) await post("install", {});
	// The proxy carries the page's cookie, so the browser that looks at it stores none.
	Bun.serve({ hostname: "127.0.0.1", port: first + at, fetch: async (req) => {
		const url = new URL(req.url);
		const body = req.method === "GET" ? undefined : await req.text();
		return await fetch(origin + url.pathname, { method: req.method, headers, body });
	} });
	console.log(`${state}: http://127.0.0.1:${first + at}/`);
}
