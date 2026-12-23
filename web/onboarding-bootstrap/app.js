// The setup page of `zigmini setup` (plan web-onboarding-login todo 6). It talks only to its own loopback server
// (src/cli/onboarding-server.ts), which needs the zgw_setup cookie and this custom header on every API call.
const HEADER = { "x-zigmini-setup": "1" };
const PHASES = ["download", "license", "check", "ready"];
const TEXT = {
	en: {
		"language.title": "Choose a language",
		"step.language": "Language", "step.consent": "Permission", "step.license": "License", "step.install": "Engine", "step.start": "Start",
		"consent.title": "Permission notice",
		"consent.label": "Type 동의 to agree (the same word the terminal asks for).",
		"consent.agree": "Agree", "consent.decline": "Do not agree",
		"license.title": "Engine license",
		"license.full": "Read the full license",
		"license.accept": "Accept", "license.decline": "Do not accept",
		"install.title": "Install the engine",
		"install.body": "This downloads the pinned engine and checks that it runs. It can take a few minutes.",
		"install.go": "Install", "install.retry": "Try again",
		"phase.download": "Download", "phase.license": "License", "phase.check": "Check", "phase.ready": "Ready",
		"start.title": "Start the gateway",
		"start.body": "zigmini registers the gateway with launchd and starts it. Then you sign in to a model account on the gateway page.",
		"start.go": "Start", "start.wait": "Starting. This page moves on when the gateway is ready.",
		"start.failed": "The gateway did not start. Check the terminal and `zigmini status`.",
		"wait.download": "Downloading. {seconds} seconds so far.",
		"wait.check": "Checking that the engine runs. {seconds} seconds so far. The first time this can take a few minutes, because Windows scans the new files. Keep this page open.",
		"start.bodyWindows": "zigmini starts the gateway and sets it to start whenever you sign in to Windows. Then you sign in to a model account on the gateway page.",
		"end.declined": "You did not agree", "end.declinedBody": "Nothing was installed. Close this page.",
		"end.license": "License not accepted", "end.licenseBody": "Setup stopped. Run `zigmini setup` again to continue.",
		"end.stopped": "Setup stopped", "end.stoppedBody": "Run `zigmini setup` again in the terminal to continue.",
	},
	ko: {
		"language.title": "언어를 고르세요",
		"step.language": "언어", "step.consent": "권한 동의", "step.license": "라이선스", "step.install": "엔진", "step.start": "시작",
		"consent.title": "권한 안내",
		"consent.label": "동의하려면 동의를 입력하세요(터미널과 같은 단어입니다).",
		"consent.agree": "동의", "consent.decline": "동의 안 함",
		"license.title": "엔진 라이선스",
		"license.full": "라이선스 전문 보기",
		"license.accept": "동의", "license.decline": "동의 안 함",
		"install.title": "엔진 설치",
		"install.body": "고정된 엔진을 내려받고 실행되는지 확인합니다. 몇 분 걸릴 수 있습니다.",
		"install.go": "설치", "install.retry": "다시 시도",
		"phase.download": "내려받기", "phase.license": "라이선스", "phase.check": "동작 확인", "phase.ready": "준비됨",
		"start.title": "게이트웨이 시작",
		"start.body": "launchd에 게이트웨이를 등록하고 시작합니다. 그다음 게이트웨이 화면에서 모델 계정에 로그인합니다.",
		"start.go": "시작", "start.wait": "시작하는 중입니다. 게이트웨이가 준비되면 다음 화면으로 넘어갑니다.",
		"start.failed": "게이트웨이가 시작되지 않았습니다. 터미널과 `zigmini status`를 확인하세요.",
		"wait.download": "내려받는 중입니다. {seconds}초 지났습니다.",
		"wait.check": "엔진이 실행되는지 확인하는 중입니다. {seconds}초 지났습니다. 처음에는 윈도우가 새 파일을 검사하므로 몇 분 걸릴 수 있습니다. 이 화면을 닫지 마세요.",
		"start.bodyWindows": "게이트웨이를 켜고, 윈도우에 로그인할 때마다 자동으로 켜지게 합니다. 그다음 게이트웨이 화면에서 모델 계정에 로그인합니다.",
		"end.declined": "동의하지 않았습니다", "end.declinedBody": "아무것도 설치하지 않았습니다. 이 화면을 닫으세요.",
		"end.license": "라이선스에 동의하지 않았습니다", "end.licenseBody": "설치를 멈췄습니다. 이어서 하려면 `zigmini setup`을 다시 실행하세요.",
		"end.stopped": "설치를 멈췄습니다", "end.stoppedBody": "이어서 하려면 터미널에서 `zigmini setup`을 다시 실행하세요.",
	},
};

let lang = "en";
let state = null;
let poll = null;
let waiting = { phase: null, since: 0 };
const $ = (id) => document.getElementById(id);
const t = (key) => TEXT[lang][key] ?? TEXT.en[key] ?? key;

async function api(path, input) {
	const init = input === undefined ? { headers: HEADER } : { method: "POST", headers: { ...HEADER, "content-type": "application/json" }, body: JSON.stringify(input) };
	const res = await fetch(path, init);
	return { status: res.status, data: await res.json().catch(() => null) };
}

function end(title, text) {
	if (poll !== null) clearInterval(poll);
	poll = null;
	for (const section of document.querySelectorAll("section")) section.hidden = true;
	$("end-title").textContent = t(title);
	$("end-body").textContent = t(text);
	$("step-end").hidden = false;
}

function stepList() {
	const names = ["language", ...(state.consent ? ["consent"] : []), ...(state.license ? ["license"] : []), "install", "start"];
	const at = names.indexOf(state.step === "starting" ? "start" : state.step);
	$("steps").replaceChildren(...names.map((name, i) => {
		const item = document.createElement("li");
		item.textContent = t(`step.${name}`);
		item.className = i < at ? "done" : i === at ? "current" : "";
		return item;
	}));
}

/** On Windows one phase can stand still for a minute; the seconds, read again at every poll, show that the page is alive. */
function waitLine() {
	const waits = Boolean(state.windows && state.installing && (state.phase === "download" || state.phase === "check"));
	if (waits && waiting.phase !== state.phase) waiting = { phase: state.phase, since: Date.now() };
	$("install-wait").hidden = !waits;
	if (waits) $("install-wait").textContent = t(`wait.${state.phase}`).replace("{seconds}", String(Math.round((Date.now() - waiting.since) / 1000)));
}

function render(next) {
	state = next;
	lang = state.lang;
	document.documentElement.lang = lang;
	for (const node of document.querySelectorAll("[data-t]")) node.textContent = t(node.dataset.t);
	if (state.step === "stopped") return end("end.stopped", "end.stoppedBody");
	if (state.windows) document.querySelector('[data-t="start.body"]').textContent = t("start.bodyWindows");
	stepList();
	for (const name of ["language", "consent", "license", "install", "start"]) $(`step-${name}`).hidden = name !== (state.step === "starting" ? "start" : state.step);
	if (state.consent) $("notice").textContent = state.consent.text;
	if (state.license) $("license-summary").textContent = state.license.summary;
	$("phases").replaceChildren(...PHASES.map((phase) => {
		const item = document.createElement("li");
		item.textContent = t(`phase.${phase}`);
		const at = PHASES.indexOf(state.phase);
		item.className = state.phase === null ? "" : PHASES.indexOf(phase) < at ? "done" : phase === state.phase ? "current" : "";
		return item;
	}));
	waitLine();
	$("install-error").hidden = state.error === null;
	$("install-error").textContent = state.error ?? "";
	$("install-go").disabled = state.installing;
	$("install-go").textContent = t(state.error === null ? "install.go" : "install.retry");
	if (state.installing && poll === null) poll = setInterval(refresh, 1000);
	if (!state.installing && poll !== null) {
		clearInterval(poll);
		poll = null;
	}
}

async function refresh() {
	try {
		const res = await api("/api/setup/state");
		if (res.status !== 200) return end("end.stopped", "end.stoppedBody");
		render(res.data);
	} catch {
		end("end.stopped", "end.stoppedBody");
	}
}

async function send(path, input) {
	try {
		const res = await api(path, input);
		if (res.data?.code === "declined") return end("end.declined", "end.declinedBody");
		if (res.data?.code === "license_declined") return end("end.license", "end.licenseBody");
		if (res.status === 200 || res.status === 202) return render(res.data);
		await refresh();
	} catch {
		end("end.stopped", "end.stoppedBody");
	}
}

for (const button of document.querySelectorAll("[data-lang]")) button.addEventListener("click", () => send("/api/setup/language", { lang: button.dataset.lang }));
$("consent-answer").addEventListener("input", () => { $("consent-agree").disabled = $("consent-answer").value.normalize("NFC") !== "동의"; });
$("consent-agree").addEventListener("click", () => send("/api/setup/consent", { answer: $("consent-answer").value }));
$("consent-decline").addEventListener("click", () => send("/api/setup/consent", { answer: "" }));
$("license-accept").addEventListener("click", () => send("/api/setup/license", { accept: true }));
$("license-decline").addEventListener("click", () => send("/api/setup/license", { accept: false }));
$("install-go").addEventListener("click", () => send("/api/setup/install", {}));
$("start-go").addEventListener("click", async () => {
	$("start-go").disabled = true;
	$("start-wait").hidden = false;
	$("start-error").hidden = true;
	try {
		const res = await api("/api/setup/start", {});
		if (res.data?.ok === true) {
			window.location.href = res.data.url;
			return;
		}
		$("start-error").textContent = t("start.failed");
		$("start-error").hidden = false;
		$("start-wait").hidden = true;
	} catch {
		end("end.stopped", "end.stoppedBody");
	}
});

void refresh();
