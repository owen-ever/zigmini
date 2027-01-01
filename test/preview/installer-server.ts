// Design preview of the installer page of `zigmini setup` (web/onboarding-bootstrap), one server for each state, without an
// install: the page's own server (src/cli/onboarding-server.ts) runs with a fake engine install that stops where it should.
// A state has the name the page gives it for the guide (GUIDE.installer in web/setup-guide.js), so every state of that list that a
// server can hold has its address here. The two states that only a press brings (end.declined, end.license) are one press away
// from the consent and the license address. test/preview/installer-shots.ts takes a picture of each.
// Run: bun test/preview/installer-server.ts [first port] [en|ko]   (127.0.0.1 only; default 5181, the states in the order of STATES)
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startOnboarding } from "../../src/cli/onboarding-server.ts";

export const STATES = ["language", "consent", "license", "install.begin", "install.git", "install.download", "install.check",
	"install.failed.offline", "install.failed.disk", "install.failed.blocked", "install.failed.other", "start.wait", "start.failed", "done", "end.stopped"] as const;
type State = (typeof STATES)[number];
/** What the fake install throws for each kind of problem (src/cli/setup-problem.ts). */
const FAILURES: Partial<Record<State, string>> = {
	"install.failed.offline": "engine_download_failed: registry.npmjs.org: ConnectionRefused", "install.failed.disk": "setup_disk_low: 1.2 GB free",
	"install.failed.blocked": "engine_smoke_failed: EPERM", "install.failed.other": "engine_install_unexpected",
};
const NOTICE = { en: "zigmini lets agents run commands and change files with your rights on this computer.\n\nType \"동의\" (I agree) to go on.", ko: "zigmini는 에이전트가 이 컴퓨터에서 사용자의 권한으로 명령을 실행하고 파일을 바꾸게 합니다.\n\n계속하려면 \"동의\"라고 적으세요." };
const never = <T>() => new Promise<T>(() => {});

if (import.meta.main) {
	const first = Number(process.argv[2] ?? 5181);
	const lang = process.argv[3] === "en" ? "en" : "ko";
	const home = mkdtempSync(join(tmpdir(), "zgw-installer-preview-"));
	process.on("exit", () => rmSync(home, { recursive: true, force: true }));
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(0));

	for (const [at, state] of STATES.entries()) {
		const page = startOnboarding({
			// The next page of the done state is the proxy's own address, which answers that it has nothing to show: the browser then stays on the installer page.
			home, lang, licenseNeeded: true, webUrl: `http://127.0.0.1:${first + at}/next`, languageKnown: false, saveLanguage: () => {}, saveLicense: () => {},
			consent: { home, kind: "npm", notice: () => ({ version: 1, text: NOTICE[lang] }), zigminiVersion: "0.0.0-preview", now: () => new Date() },
			licenseSummary: (of) => (of === "ko" ? "에이전트 엔진 omo-ai의 라이선스입니다. 개인과 회사가 무료로 쓸 수 있습니다." : "The license of the agent engine omo-ai. People and companies may use it for free."), licenseText: () => "license",
			...(state === "install.git" ? { git: true } : {}),
			install: async ({ onPhase }) => {
				if (state === "install.begin") return await never<string>();
				if (state === "install.git") {
					onPhase("git");
					return await never<string>();
				}
				onPhase("download");
				if (state === "install.download") return await never<string>();
				const failure = FAILURES[state];
				if (failure !== undefined) throw new Error(failure);
				onPhase("license");
				onPhase("check");
				if (state === "install.check") return await never<string>();
				onPhase("ready");
				return "0.0.0-preview";
			},
			finish: async () => (state === "start.wait" ? await never<number>() : state === "start.failed" ? 1 : 0),
			randomToken: () => "t".repeat(64), lock: { dir: mkdtempSync(join(home, "lock-")), pid: process.pid, alive: () => false },
		});
		if ("busy" in page) throw new Error("busy");
		const headers = { cookie: (await fetch(page.url, { redirect: "manual" })).headers.get("set-cookie")!.split(";")[0]!, "x-zigmini-setup": "1", "content-type": "application/json" };
		const origin = new URL(page.url).origin;
		const post = (path: string, body: unknown) => fetch(`${origin}/api/setup/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
		if (state !== "language") await post("language", { lang });
		if (at > STATES.indexOf("consent")) await post("consent", { answer: "동의" });
		if (at > STATES.indexOf("license")) await post("license", { accept: true });
		if (state === "end.stopped") await page.stop();
		// The proxy carries the page's cookie, so the browser that looks at it stores none.
		Bun.serve({ hostname: "127.0.0.1", port: first + at, fetch: async (req) => {
			const url = new URL(req.url);
			if (url.pathname === "/next") return new Response(null, { status: 204 });
			const body = req.method === "GET" ? undefined : await req.text();
			return await fetch(origin + url.pathname, { method: req.method, headers, body });
		} });
		console.log(`${state}: http://127.0.0.1:${first + at}/`);
	}
}
