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
		"consent.label": "To agree, type 동의. It is Korean for “I agree”.",
		"consent.agree": "Agree", "consent.decline": "Do not agree",
		"license.title": "Engine license",
		"license.body": "The engine has a license of its own. Setup goes on only if you accept it.",
		"license.full": "Read the full license",
		"license.accept": "Accept", "license.decline": "Do not accept",
		"install.title": "Installing zigmini",
		"install.body": "This takes a few minutes. You don't have to press anything. If you close this tab, the installation goes on. To see it again, open the installation file again.",
		"install.retry": "Try again",
		"install.progress": "{done} of {total} phases done",
		"phase.git": "Helper program (Git)", "phase.download": "Download", "phase.license": "License", "phase.check": "Check", "phase.ready": "Ready",
		"state.done": "Done", "state.current": "In progress", "state.waiting": "Waiting",
		"start.title": "Starting zigmini",
		"start.body": "zigmini starts now, and by itself whenever you sign in to this Mac. On the next page you sign in to a model account.",
		"start.go": "Try again", "start.wait": "Starting. This page moves on by itself when zigmini is ready. That can take a minute.",
		"start.failed": "zigmini did not start. Press Try again. If that does not help, restart the computer and open the installation file again.",
		"problem.offline": "The download stopped. Check that this computer is connected to the internet, then press Try again.",
		"problem.disk": "There is not enough free space on the disk. Free at least 3 GB, for example by emptying the trash, then press Try again.",
		"problem.blocked": "A program that zigmini needs does not run. If your antivirus program shows a message about zigmini or bun.exe, allow that file. Then press Try again.",
		"problem.other": "The installation did not finish. Press Try again. If that does not help, show the details below to the AI that helps you.",
		"details": "Details",
		"wait.git": "Downloading and unpacking. {seconds} seconds so far.",
		"wait.download": "Downloading. {seconds} seconds so far.",
		"wait.check": "Checking that the engine runs. {seconds} seconds so far. The first time this can take a few minutes, because Windows scans the new files. Keep this page open.",
		"start.bodyWindows": "zigmini starts now, and by itself whenever you sign in to Windows. On the next page you sign in to a model account.",
		"end.declined": "You did not agree", "end.declinedBody": "zigmini does not run and does nothing on this computer. You can close this page.",
		"end.license": "License not accepted", "end.licenseBody": "Setup stopped. If you change your mind, open the installation file again, or ask the AI that helps you to go on with the setup of zigmini.",
		"end.stopped": "Setup stopped", "end.stoppedBody": "Open the installation file again, or ask the AI that helps you to go on with the setup of zigmini. It goes on where it stopped.",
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
		"consent.label": "동의하면 아래 칸에 동의라고 입력하세요.",
		"consent.agree": "동의", "consent.decline": "동의 안 함",
		"license.title": "엔진 라이선스",
		"license.body": "엔진에는 자체 라이선스가 있습니다. 동의해야 설치를 이어 갑니다.",
		"license.full": "라이선스 전문 보기",
		"license.accept": "동의", "license.decline": "동의 안 함",
		"install.title": "지그미니를 설치하는 중",
		"install.body": "몇 분 걸립니다. 아무것도 누르지 않아도 됩니다. 이 탭을 닫아도 설치는 계속됩니다. 다시 보려면 설치 파일을 다시 여세요.",
		"install.retry": "다시 시도",
		"install.progress": "{total}단계 중 {done}단계 끝남",
		"phase.git": "도우미 프로그램(Git)", "phase.download": "내려받기", "phase.license": "라이선스", "phase.check": "동작 확인", "phase.ready": "준비됨",
		"state.done": "끝남", "state.current": "하는 중", "state.waiting": "기다리는 중",
		"start.title": "지그미니를 켜는 중",
		"start.body": "지그미니를 켭니다. 앞으로 이 맥에 로그인할 때마다 저절로 켜집니다. 다음 화면에서 모델 계정에 로그인합니다.",
		"start.go": "다시 시도", "start.wait": "켜는 중입니다. 준비되면 다음 화면으로 저절로 넘어갑니다. 1분쯤 걸릴 수 있습니다.",
		"start.failed": "지그미니가 켜지지 않았습니다. 다시 시도를 누르세요. 그래도 안 되면 컴퓨터를 다시 켜고 설치 파일을 다시 여세요.",
		"problem.offline": "내려받다가 멈췄습니다. 컴퓨터가 인터넷에 연결되어 있는지 확인한 뒤 다시 시도를 누르세요.",
		"problem.disk": "디스크에 빈 공간이 모자랍니다. 휴지통을 비우는 등 3GB 이상 비운 뒤 다시 시도를 누르세요.",
		"problem.blocked": "지그미니에 필요한 프로그램이 실행되지 않습니다. 백신 프로그램이 지그미니의 파일이나 bun.exe에 대해 알리면 그 파일을 허용하세요. 그다음 다시 시도를 누르세요.",
		"problem.other": "설치를 마치지 못했습니다. 다시 시도를 누르세요. 그래도 안 되면 아래 자세한 내용을 도와주는 AI에게 보여 주세요.",
		"details": "자세한 내용",
		"wait.git": "내려받고 푸는 중입니다. {seconds}초 지났습니다.",
		"wait.download": "내려받는 중입니다. {seconds}초 지났습니다.",
		"wait.check": "엔진이 실행되는지 확인하는 중입니다. {seconds}초 지났습니다. 처음에는 윈도우가 새 파일을 검사하므로 몇 분 걸릴 수 있습니다. 이 화면을 닫지 마세요.",
		"start.bodyWindows": "지그미니를 켭니다. 앞으로 윈도우에 로그인할 때마다 저절로 켜집니다. 다음 화면에서 모델 계정에 로그인합니다.",
		"end.declined": "동의하지 않았습니다", "end.declinedBody": "지그미니는 켜지지 않고, 이 컴퓨터에서 아무 일도 하지 않습니다. 이 화면은 닫아도 됩니다.",
		"end.license": "라이선스에 동의하지 않았습니다", "end.licenseBody": "설치를 멈췄습니다. 생각이 바뀌면 설치 파일을 다시 열거나, 도와주는 AI에게 지그미니 설치를 이어서 해 달라고 하세요.",
		"end.stopped": "설치를 멈췄습니다", "end.stoppedBody": "설치 파일을 다시 열거나, 도와주는 AI에게 지그미니 설치를 이어서 해 달라고 하세요. 멈춘 곳부터 이어집니다.",
	},
};

let lang = "en";
let state = null;
let poll = null;
let pollEvery = 0;
let waiting = { phase: null, since: 0 };
let startAsked = false;
let startFailed = false;
let leaving = false;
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

/**
 * Names the page's state on the root element. The guide (web/setup-guide.js) reads it there and shines on what to press, on what to
 * wait for, or on what is done. The names are the ids of its list (GUIDE.installer).
 */
function tell(name) {
	document.documentElement.dataset.guide = name;
}

/** The state by name: the step, then what goes on in it. */
function stateName() {
	if (state.step === "install") return `install.${state.error !== null ? `failed.${state.problem}` : state.installing && state.phase !== null ? state.phase : "begin"}`;
	if (state.step === "start" || state.step === "starting") return startFailed ? "start.failed" : "start.wait";
	return state.step;
}

/**
 * The installation is done: the guide says so while the next page loads. That may take long on a slow computer, and this page's server has
 * ended by then, so the page asks nothing more and no late answer, or missing one, is taken for a setup that stopped.
 */
function leave(url) {
	leaving = true;
	pollAt(0);
	tell("done");
	window.location.href = url;
}

/** Every second while the engine installs. Otherwise once in a while, which tells the server that this tab is still open (IDLE_MS there). */
function pollAt(ms) {
	if (ms === pollEvery) return;
	clearInterval(poll);
	poll = ms === 0 ? null : setInterval(refresh, ms);
	pollEvery = ms;
}

function end(title, text) {
	if (leaving) return;
	pollAt(0);
	applyLanguage();
	// A page that ends before it drew its steps has none to list.
	$("step-nav").hidden = $("steps").childElementCount === 0;
	$("end-title").textContent = t(title);
	$("end-body").textContent = t(text);
	show("step-end");
	tell(title);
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
	const phases = state.git ? ["git", ...PHASES] : PHASES;
	const at = phases.indexOf(state.phase);
	$("phases").replaceChildren(...phases.map((phase, i) => {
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
	$("install-progress").max = phases.length;
	$("install-progress").value = done;
	$("install-progress").setAttribute("aria-valuetext", fill("install.progress", { done, total: phases.length }));
}

/** On Windows one phase can stand still for a minute; the seconds, read again at every poll, show that the page is alive. */
function waitLine() {
	const waits = Boolean(state.installing && (state.phase === "git" || (state.windows && (state.phase === "download" || state.phase === "check"))));
	if (waits && waiting.phase !== state.phase) waiting = { phase: state.phase, since: Date.now() };
	$("install-wait").hidden = !waits;
	if (waits) $("install-wait").textContent = fill(`wait.${state.phase}`, { seconds: Math.round((Date.now() - waiting.since) / 1000) });
}

function render(next) {
	state = next;
	lang = state.lang;
	applyLanguage();
	if (state.step === "stopped") return end("end.stopped", "end.stoppedBody");
	if (state.step === "done") return leave(state.url);
	if (state.windows) document.querySelector('[data-t="start.body"]').textContent = t("start.bodyWindows");
	const names = ["language", ...(state.consent ? ["consent"] : []), ...(state.license ? ["license"] : []), "install", "start"];
	const current = state.step === "starting" ? "start" : state.step;
	stepList(names, names.indexOf(current));
	show(`step-${current}`);
	if (state.consent) $("notice").textContent = state.consent.text;
	if (state.license) $("license-summary").textContent = state.license.summary;
	phaseList();
	waitLine();
	for (const id of ["install-error", "install-details", "install-foot"]) $(id).hidden = state.error === null;
	if (state.error !== null) {
		$("install-error").textContent = t(`problem.${state.problem}`);
		$("install-cause").textContent = state.error;
	}
	// A page that is opened while zigmini starts has not asked for the start itself: it shows that it waits, as the page that asked does.
	if (state.step === "starting" && !startAsked) $("start-wait").hidden = false;
	pollAt(state.installing || state.step === "starting" ? 1000 : 30_000);
	tell(stateName());
	// The person has agreed to everything by now, so the rest needs no press. A button appears only after a failure.
	if (state.step === "install" && !state.installing && state.error === null) void send("/api/setup/install", {});
	if (state.step === "start" && !startAsked) void start();
}

async function refresh() {
	try {
		const res = await api("/api/setup/state");
		if (leaving) return;
		if (res.status !== 200) return end("end.stopped", "end.stoppedBody");
		render(res.data);
	} catch {
		// This server ends once the gateway runs. A second tab learns it only by the missing answer.
		if (state?.step === "starting" && !leaving) leave(state.url);
		else end("end.stopped", "end.stoppedBody");
	}
}

async function start() {
	startAsked = true;
	startFailed = false;
	$("start-foot").hidden = true;
	$("start-error").hidden = true;
	$("start-wait").hidden = false;
	tell("start.wait");
	try {
		const res = await api("/api/setup/start", {});
		if (res.data?.ok === true) return leave(res.data.url);
		// Another tab has started it already.
		if (res.status === 409) return await refresh();
		startFailed = true;
		$("start-error").textContent = t("start.failed");
		$("start-error").hidden = false;
		$("start-wait").hidden = true;
		$("start-foot").hidden = false;
		tell("start.failed");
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
$("start-go").addEventListener("click", start);

void refresh();
