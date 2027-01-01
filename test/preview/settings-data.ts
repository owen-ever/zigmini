// Invented answers of the settings' own routes for the preview of the pages (pages-server.ts), in the shapes the gateway sends.
// Every name, address and value here is made up.
type Lang = "en" | "ko";
const say = (lang: Lang, en: string, ko: string) => (lang === "en" ? en : ko);
const iso = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const DAY = 1440;

/** `none`: a first setup, where nobody has signed in yet. */
function accounts(none: boolean) {
	const account = (name: string, pinned: boolean, extra: object = {}) => ({ name, pinned, canTest: true, source: "stored", store: "claude-cli", ...extra });
	const oauth = (id: string, name: string, list: object[]) => ({ id, name, authType: "oauth", configured: list.length > 0, deviceCodeOnly: false, accounts: list });
	const key = (id: string, name: string, hint: string | null = null) => ({ id, name, authType: "api_key", configured: hint !== null, keyHint: hint, deviceCodeOnly: false, accounts: [] });
	return { providers: [
		oauth("anthropic-subscription", "Claude", [account("default", true), account("login-2", false, { signIn: "needs_sign_in" })].slice(none ? 2 : 0)),
		oauth("chatgpt-subscription", "ChatGPT", [account("default", true, { canTest: false, store: "codex" })].slice(none ? 1 : 0)),
		key("openrouter", "OpenRouter", none ? null : "3a91"), key("groq", "Groq"), key("mistral", "Mistral"),
	] };
}

function schedules(lang: Lang) {
	const tomorrow = new Date();
	tomorrow.setDate(tomorrow.getDate() + 1);
	tomorrow.setHours(8, 0, 0, 0);
	const schedule = (id: string, name: string, extra: object) => ({
		id, name, contentKind: "text", content: say(lang, "Sum up five news items of today.", "오늘의 주요 뉴스 5개를 요약해 줘."), contentDigest: "0".repeat(64), cwd: "", scriptTimeoutS: 60, workLimitMin: 60,
		enabled: true, createdBy: "web", createdAt: iso(9 * DAY), updatedAt: iso(9 * DAY), revision: 1, nextAt: tomorrow.toISOString(), recent: [], ...extra,
	});
	const ran = (id: string, days: number, state: string, workId: string | null) => ({ scheduleId: id, dueAt: new Date(tomorrow.getTime() - days * DAY * 60_000).toISOString(), source: "timer", state, reason: null, detail: null, workId, ownerSlot: null, scriptTimeoutS: 60, workLimitMin: 60 });
	return {
		timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, runningScripts: 0, defaultCwd: "~/Documents",
		limits: { nameChars: 80, textChars: 8000, scriptBytes: 16_384, scriptTimeoutS: { min: 5, max: 600, default: 60 }, workLimitMin: { min: 10, max: 1440, default: 120 }, maxSchedules: 50, maxRunningScripts: 2 },
		schedules: [
			schedule("s1", say(lang, "Morning news", "아침 뉴스 정리"), { rule: { kind: "daily", time: "08:00" }, recent: [ran("s1", 1, "started", "00000000-0000-4000-8000-000000000001"), ran("s1", 2, "skipped_empty", null)] }),
			schedule("s2", say(lang, "Weekly check", "주간 점검"), { rule: { kind: "weekly", days: [1, 4], time: "09:30" }, enabled: false, nextAt: null }),
		],
	};
}

function housekeeping(lang: Lang) {
	const item = (id: string, collector: string, target: string, reason: string, days: number | null, megabytes: number, reversibility: string) => ({ id, collector, target, reason, ageMs: days === null ? null : days * DAY * 60_000, bytes: megabytes * 1024 * 1024, reversibility });
	const candidates = [
		item("g1", "update-file", "~/.zigmini/update/prev-2.6.0-beta.tgz", say(lang, "File of an earlier version, kept before an update", "업데이트 전에 보관한 이전 버전 파일"), 21, 12, "trash"),
		item("g2", "docker-image", "zigmini-gateway:0.7.0-beta.3", "old_tag", 82, 351, "irreversible"),
	];
	return { roles: {
		reconcile: { candidates: [], kept: [], bytes: 0 },
		gc: { candidates, kept: [{ id: "k1", collector: "docker-build-cache", target: "docker build cache", why: say(lang, "Other projects use it too, so only its size is shown", "다른 프로젝트와 함께 써서 크기만 보여 드립니다"), bytes: 1.3 * 1024 ** 3 }], bytes: 363 * 1024 * 1024 },
	} };
}

/** The answer of one settings route, or undefined for a path that is none of them. */
export function settingsAnswer(path: string, lang: Lang, choices: URLSearchParams): unknown {
	const later = new Date(Date.now() + 599_000).toISOString();
	switch (path) {
		case "/api/accounts": return accounts(choices.get("accounts") === "none");
		case "/api/access": return { appPort: 8701, access: { choice: "domain", url: "https://zigmini.example.com" } };
		case "/api/enroll/tokens": return { payload: "zigmini://enroll?v=1&url=https%3A%2F%2Fzigmini.example.com&token=preview", expiresAt: later, enrollmentId: "e1" };
		// &link=release: the answer of Home Wi-Fi only, where the app comes from the GitHub release and the QR code opens no page of the gateway.
		case "/api/app/download-link": return choices.get("link") === "release"
			? { url: "https://github.com/example/zigmini/releases/download/v3.3.1-beta/zigmini.apk", expiresAt: later, versionName: "3.3.1-beta" }
			: { url: "https://zigmini.example.com/app/zigmini.apk?t=preview", page: "https://zigmini.example.com/app/install?t=preview", expiresAt: later, versionName: "3.3.1-beta" };
		case "/api/devices": return [
			{ id: "p1", name: say(lang, "My phone", "내 폰"), status: "approved", createdAt: iso(40 * DAY), lastSeen: iso(0) },
			{ id: "p2", name: say(lang, "New tablet", "새 태블릿"), status: "approved", createdAt: iso(3 * DAY), lastSeen: iso(2 * DAY) },
		];
		case "/api/settings/security-check/allowed-values": return { revision: 1, values: [{ id: "v1", value: "zigmini.example.com", label: say(lang, "Address", "주소"), approvedAt: iso(5 * DAY), approvedBy: { client: "web" }, scopes: ["message"] }] };
		case "/api/settings/security-check/baseline": return { revision: 3, terms: [{ id: "t1", value: "example-term", addedAt: iso(20 * DAY) }], auto: { home: "~", user: "preview" }, exportedAt: iso(20 * DAY), exportError: null };
		case "/api/settings/fonts": return { selected: null, fonts: [], limits: { maxBytes: 20 * 1024 ** 2, maxFonts: 10 } };
		case "/api/settings/voice/install": return { installable: true, installed: false, estimateBytes: 8 * 1024 ** 3, progress: { state: "idle", step: null, index: 0, total: 5, message: "" } };
		case "/api/settings/scheduled-runs": return schedules(lang);
		case "/api/housekeeping": return housekeeping(lang);
		case "/api/housekeeping/auto-clean": return { enabled: true, days: 14, min: 1, max: 365, nextRunAt: new Date(Date.now() + DAY * 60_000).toISOString(), lastRunAt: null };
		default: return undefined;
	}
}
