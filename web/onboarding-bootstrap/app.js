// The setup page of `zigmini setup` (plan web-onboarding-login todo 6). It talks only to its own loopback server
// (src/cli/onboarding-server.ts), which needs the zgw_setup cookie and this custom header on every API call.
// The steps stand in a list beside the one step on screen. The setup steps of the gateway page (/setup, web/onboarding.js)
// follow in the same list as still to come, and that page draws the list the same way, so the two pages read as one flow.
const HEADER = { "x-zigmini-setup": "1" };
const PHASES = ["download", "license", "check", "ready"];
/** The steps of /setup (web/onboarding.js SETUP_STEPS), which this page only names. */
const NEXT_STEPS = ["accounts", "phone", "done"];
const TEXT = {
	en: {
		"steps.label": "Installation and setup steps",
		"group.install": "Installation", "group.setup": "zigmini setup",
		"count": "Step {n} of {total}", "step.finished": "{name}, done",
		"language.title": "Choose a language",
		"language.body": "Setup and zigmini use this language. You can change it later in Settings.",
		"step.language": "Language", "step.consent": "Permission", "step.license": "License", "step.install": "Engine", "step.start": "Start",
		"next.accounts": "Model accounts", "next.phone": "Phone", "next.done": "Done",
		"consent.title": "Permission notice",
		"consent.body": "Read what zigmini is allowed to do on this computer. Setup goes on only if you agree.",
		"consent.label": "Type 동의 to agree (the same word the terminal asks for).",
		"consent.agree": "Agree", "consent.decline": "Do not agree",
		"license.title": "Engine license",
		"license.body": "The engine has a license of its own. Setup goes on only if you accept it.",
		"license.full": "Read the full license",
		"license.accept": "Accept", "license.decline": "Do not accept",
		"install.title": "Install the engine",
		"install.body": "This downloads the pinned engine and checks that it runs. It can take a few minutes.",
		"install.go": "Install", "install.retry": "Try again", "install.running": "Installing",
		"install.progress": "{done} of {total} phases done",
		"phase.download": "Download", "phase.license": "License", "phase.check": "Check", "phase.ready": "Ready",
		"state.done": "Done", "state.current": "In progress", "state.waiting": "Waiting",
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
		"steps.label": "설치와 설정 순서",
		"group.install": "설치", "group.setup": "zigmini 설정",
		"count": "설치 {total}단계 중 {n}단계", "step.finished": "{name}, 끝남",
		"language.title": "언어를 고르세요",
		"language.body": "설치 화면과 zigmini가 이 언어를 씁니다. 나중에 설정에서 바꿀 수 있습니다.",
		"step.language": "언어", "step.consent": "권한 동의", "step.license": "라이선스", "step.install": "엔진", "step.start": "시작",
		"next.accounts": "모델 계정", "next.phone": "폰", "next.done": "완료",
		"consent.title": "권한 안내",
		"consent.body": "zigmini가 이 컴퓨터에서 할 수 있는 일을 읽어 보세요. 동의해야 설치를 이어 갑니다.",
		"consent.label": "동의하려면 동의를 입력하세요(터미널과 같은 단어입니다).",
		"consent.agree": "동의", "consent.decline": "동의 안 함",
		"license.title": "엔진 라이선스",
		"license.body": "엔진에는 자체 라이선스가 있습니다. 동의해야 설치를 이어 갑니다.",
		"license.full": "라이선스 전문 보기",
		"license.accept": "동의", "license.decline": "동의 안 함",
		"install.title": "엔진 설치",
		"install.body": "고정된 엔진을 내려받고 실행되는지 확인합니다. 몇 분 걸릴 수 있습니다.",
		"install.go": "설치", "install.retry": "다시 시도", "install.running": "설치하는 중",
		"install.progress": "{total}단계 중 {done}단계 끝남",
		"phase.download": "내려받기", "phase.license": "라이선스", "phase.check": "동작 확인", "phase.ready": "준비됨",
		"state.done": "끝남", "state.current": "하는 중", "state.waiting": "기다리는 중",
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
let shownId = null;
const $ = (id) => document.getElementById(id);
const t = (key) => TEXT[lang][key] ?? TEXT.en[key] ?? key;
const fill = (key, values) => t(key).replace(/\{(\w+)\}/g, (_, name) => String(values[name]));

async function api(path, input) {
	const init = input === undefined ? { headers: HEADER } : { method: "POST", headers: { ...HEADER, "content-type": "application/json" }, body: JSON.stringify(input) };
	const res = await fetch(path, init);
	return { status: res.status, data: await res.json().catch(() => null) };
}

function applyLanguage() {
	document.documentElement.lang = lang;
	for (const node of document.querySelectorAll("[data-t]")) node.textContent = t(node.dataset.t);
	for (const node of document.querySelectorAll("[data-t-label]")) node.setAttribute("aria-label", t(node.dataset.tLabel));
}

/** Shows one section. A section that replaces another starts at its title, for the keyboard and for a screen reader. */
function show(id) {
	for (const section of document.querySelectorAll("section.step")) section.hidden = section.id !== id;
	if (shownId !== null && shownId !== id) $(id)?.querySelector("h2").focus();
	shownId = id;
}

function end(title, text) {
	if (poll !== null) clearInterval(poll);
	poll = null;
	applyLanguage();
	// A page that ends before it drew its steps has none to list.
	$("step-nav").hidden = $("steps").childElementCount === 0;
	$("end-title").textContent = t(title);
	$("end-body").textContent = t(text);
	show("step-end");
}

/** One row of a step list. The stylesheet draws the number and the check, so the row's text stays the step's name. */
function stepItem(name, kind) {
	const item = document.createElement("li");
	item.textContent = name;
	// The current row wears the main button material of theme.css.
	item.className = kind === "current" ? "current glass main" : kind;
	if (kind === "current") item.setAttribute("aria-current", "step");
	if (kind === "done") item.setAttribute("aria-label", fill("step.finished", { name }));
	return item;
}

function stepList(names, at) {
	$("steps").replaceChildren(...names.map((name, i) => stepItem(t(`step.${name}`), i < at ? "done" : i === at ? "current" : "")));
	$("steps-next").replaceChildren(...NEXT_STEPS.map((name) => stepItem(t(`next.${name}`), "")));
	names.forEach((name, i) => { $(`step-${name}`).querySelector(".count").textContent = fill("count", { n: i + 1, total: names.length }); });
}

/** The bar under the phases counts the finished ones: the engine reports its phases, not a percentage. */
function phaseList() {
	const at = PHASES.indexOf(state.phase);
	$("phases").replaceChildren(...PHASES.map((phase, i) => {
		const item = document.createElement("li");
		item.className = at < 0 ? "" : i < at ? "done" : i === at ? "current" : "";
		const name = document.createElement("span");
		name.className = "phase-name";
		name.textContent = t(`phase.${phase}`);
		const word = document.createElement("span");
		word.className = "phase-state";
		word.textContent = t(`state.${item.className || "waiting"}`);
		item.append(name, word);
		return item;
	}));
	const done = Math.max(at, 0);
	$("install-progress").max = PHASES.length;
	$("install-progress").value = done;
	$("install-progress").setAttribute("aria-valuetext", fill("install.progress", { done, total: PHASES.length }));
}

/** On Windows one phase can stand still for a minute; the seconds, read again at every poll, show that the page is alive. */
function waitLine() {
	const waits = Boolean(state.windows && state.installing && (state.phase === "download" || state.phase === "check"));
	if (waits && waiting.phase !== state.phase) waiting = { phase: state.phase, since: Date.now() };
	$("install-wait").hidden = !waits;
	if (waits) $("install-wait").textContent = fill(`wait.${state.phase}`, { seconds: Math.round((Date.now() - waiting.since) / 1000) });
}

function render(next) {
	state = next;
	lang = state.lang;
	applyLanguage();
	if (state.step === "stopped") return end("end.stopped", "end.stoppedBody");
	if (state.windows) document.querySelector('[data-t="start.body"]').textContent = t("start.bodyWindows");
	const names = ["language", ...(state.consent ? ["consent"] : []), ...(state.license ? ["license"] : []), "install", "start"];
	const current = state.step === "starting" ? "start" : state.step;
	stepList(names, names.indexOf(current));
	show(`step-${current}`);
	if (state.consent) $("notice").textContent = state.consent.text;
	if (state.license) $("license-summary").textContent = state.license.summary;
	phaseList();
	waitLine();
	$("install-error").hidden = state.error === null;
	$("install-error").textContent = state.error ?? "";
	$("install-go").disabled = state.installing;
	$("install-go").textContent = t(state.installing ? "install.running" : state.error === null ? "install.go" : "install.retry");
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
