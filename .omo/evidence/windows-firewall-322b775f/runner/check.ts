// Temporary (work 322b775f). Installs the packed product on this throwaway Windows, starts it with its own commands, and checks what it
// does with the real Windows firewall. Nothing of the firewall is faked: the product reads it and adds its rule by itself, and this
// file reads the result with other tools (the NetSecurity cmdlets). The runner is an administrator with UAC off, so Windows shows no
// approval window: that window is not part of this check. The engine is left out, because it is not published yet.
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const TEMP = process.env.RUNNER_TEMP!;
const HOME = process.env.USERPROFILE!;
/** "dev": the version before the fix. "this": the version with it. */
const VERSION = process.env.VERSION!;
const ZIGMINI = join(HOME, ".zigmini");
const SYSTEM = join(process.env.SystemRoot!, "System32");
const WEB = "http://127.0.0.1:8700";
const RULE = "zigmini-phone";
const DOMAIN = { choice: "domain", domain: "https://phone.example.com" };
const PC = "192.0.2.1";

const secrets: [string, string][] = [];
const clean = (text: string) => secrets.reduce((out, [value, name]) => out.replaceAll(value, name), text.replaceAll(HOME, "~"));
const say = (text: string) => console.log(clean(text));
let failed = 0;
function check(name: string, ok: boolean, detail: unknown = "") {
	if (!ok) failed++;
	say(`${ok ? "PASS" : "FAIL"} ${name}${detail === "" ? "" : ` | ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
}
const section = (name: string) => say(`\n== ${name}`);

async function run(command: string[], limit = 60_000, input?: string): Promise<{ code: number | null; out: string }> {
	const child = Bun.spawn(command, { stdin: input === undefined ? "ignore" : new Blob([input]), stdout: "pipe", stderr: "pipe", timeout: limit, env: { ...process.env, WSL_UTF8: "1" } });
	const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	return { code: child.exitCode, out: `${out}${err}`.trim() };
}
const ps = async (script: string) => (await run([join(SYSTEM, "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoProfile", "-NonInteractive", "-Command", script])).out;
const netsh = (...args: string[]) => run([join(SYSTEM, "netsh.exe"), "advfirewall", "firewall", ...args]);
const zigmini = (args: string[], limit = 180_000, input?: string) => run([join(SYSTEM, "cmd.exe"), "/d", "/c", join(ZIGMINI, "bin", "zigmini.cmd"), ...args], limit, input);
async function until<T>(read: () => Promise<T | null>, seconds: number): Promise<T | null> {
	const end = Date.now() + seconds * 1000;
	for (;;) {
		const value = await read();
		if (value !== null || Date.now() > end) return value;
		await Bun.sleep(500);
	}
}

/** `start` and `restart` go on until the engine is ready, which it never is here; so they run on their own and the check watches the gateway. */
function service(args: string[]): void {
	Bun.spawn([join(SYSTEM, "cmd.exe"), "/d", "/c", join(ZIGMINI, "bin", "zigmini.cmd"), ...args], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).unref();
}
const start = async () => { service(["start"]); return await until(() => access(), 120); };
/** The process that listens on the web port, asked from Windows. */
const gatewayPid = async () => /^\d+$/.exec(await ps("(Get-NetTCPConnection -LocalPort 8700 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess"))?.[0] ?? null;
async function restartGateway(): Promise<boolean> {
	const before = await gatewayPid();
	service(["restart", "gateway"]);
	return await until(async () => { const now = await gatewayPid(); return now !== null && now !== before && await access() !== null ? true : null; }, 90) === true;
}

/** Whether something listens on a port of this computer; asked over loopback, so the firewall has no part in it. */
const listens = (port: number) => new Promise<boolean>((resolve) => {
	const socket = connect({ host: "127.0.0.1", port }).once("connect", () => { socket.destroy(); resolve(true); }).once("error", () => resolve(false));
	socket.setTimeout(3_000, () => { socket.destroy(); resolve(false); });
});
const opens = async (port: number) => await until(async () => await listens(port) ? true : null, 90) === true;
/** The open phone ports, such as "8702". */
const openPorts = async () => (await Promise.all([8701, 8702].map(async (port) => await listens(port) ? [port] : []))).flat().join(",");
/** The rule as Windows itself reports it. */
const rules = async () => ps(`@(Get-NetFirewallRule -DisplayName '${RULE}' -ErrorAction SilentlyContinue | ForEach-Object { $f = $_ | Get-NetFirewallPortFilter; "$($_.Enabled) $($_.Direction) $($_.Action) [$($_.Profile)] $($f.Protocol) $($f.LocalPort -join ',')" }) -join ' ; '`);
const wantedRule = (ports: string) => `True Inbound Allow [Domain, Private] TCP ${ports}`;

interface Answer { access: { choice: string; url: string } | null; appPort: number; unsupported?: unknown; firewall?: { state: string; ports: number[]; held: boolean; text: string }; restarting?: boolean; error?: string; message?: string }
async function access(body?: object): Promise<{ status: number; body: Answer } | null> {
	try {
		const answer = await fetch(`${WEB}/api/access`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
		return { status: answer.status, body: await answer.json() as Answer };
	} catch {
		return null;
	}
}
const settled = () => until(async () => { const now = await access(); return now !== null && now.body.appPort > 0 && now.body.firewall?.state !== "asking" ? now : null; }, 60);
const brief = (answer: { status: number; body: Answer } | null) => answer === null ? "no answer" : JSON.stringify({ status: answer.status, ...answer.body });
async function web(path: string, method = "GET"): Promise<{ status: number; body: any }> {
	const answer = await fetch(`${WEB}${path}`, { method, headers: { "content-type": "application/json" }, ...(method === "POST" ? { body: "{}" } : {}) });
	return { status: answer.status, body: await answer.json().catch(() => null) };
}

/** All Linux machines of WSL share one network, so the small one (net) sets the address. The sleep keeps them up: without a program they end. */
async function connectDevice(): Promise<boolean> {
	Bun.spawn([join(SYSTEM, "wsl.exe"), "-d", "net", "--", "sh", "-c", "ip link set eth0 up; ip addr add 192.0.2.2/24 dev eth0; sleep 1500"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).unref();
	return await until(async () => (await run([join(SYSTEM, "wsl.exe"), "-d", "net", "--", "ip", "-4", "-o", "addr", "show", "eth0"])).out.includes("192.0.2.2/24") ? true : null, 30) === true;
}
const linux = (path: string) => path.replace(/^([A-Za-z]):/, (_, drive: string) => `/mnt/${drive.toLowerCase()}`).replaceAll("\\", "/");
interface Reply { result: string; detail?: string; body?: any }
/** One request of the other device (phone.ts in the Linux machine). */
async function phone(port: number, request: { pin?: string; method?: string; path?: string; headers?: Record<string, string>; body?: object } = {}): Promise<Reply> {
	const { out } = await run([join(SYSTEM, "wsl.exe"), "-d", "phone", "--", `${linux(TEMP)}/bun-linux-x64/bun`, linux(join(import.meta.dir, "phone.ts"))], 30_000,
		JSON.stringify({ host: PC, port, method: "GET", path: "/api/gateway", ...request }));
	try {
		return JSON.parse(out.split("\n").at(-1)!) as Reply;
	} catch {
		return { result: `no reply: ${out.slice(0, 300)}` };
	}
}
/** What the QR code of a new enrollment says: the token, and for home Wi-Fi the address and the fingerprint of this computer. */
async function qrCode(): Promise<{ status: number; token: string; url: string; pin: string | undefined; error?: string }> {
	const { status, body } = await web("/api/enroll/tokens", "POST");
	const query = new URL(body?.payload ?? "zigmini://none").searchParams;
	return { status, token: body?.token ?? "", url: query.get("u") ?? "", pin: query.get("f") ?? undefined, error: body?.error };
}
async function networks(type: "Private" | "Public"): Promise<void> {
	say(`networks: ${await ps(`Get-NetConnectionProfile | Set-NetConnectionProfile -NetworkCategory ${type} -ErrorAction SilentlyContinue; Start-Sleep 3; @(Get-NetConnectionProfile | ForEach-Object { ($_.InterfaceAlias -replace '\\d+','') + '=' + $_.NetworkCategory }) -join ', '`)}`);
}

section("This computer");
say(await ps(`$o=Get-CimInstance Win32_OperatingSystem; "$($o.Caption) build $($o.BuildNumber)"; $u=Get-ItemProperty HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System; "UAC: EnableLUA=$($u.EnableLUA) ConsentPromptBehaviorAdmin=$($u.ConsentPromptBehaviorAdmin)"; Set-NetFirewallProfile -Profile Domain,Private,Public -Enabled True -DefaultInboundAction Block; "firewall: $((Get-NetFirewallProfile | ForEach-Object { "$($_.Name)=$($_.Enabled)/$($_.DefaultInboundAction)" }) -join ' ')"`));
{
	const main = await ps("(Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex (Get-NetRoute -DestinationPrefix 0.0.0.0/0 | Sort-Object RouteMetric | Select-Object -First 1).InterfaceIndex).IPAddress");
	if (/^\d+\.\d+\.\d+\.\d+$/.test(main)) secrets.push([main, "<PC>"]);
}

section("The other device, without zigmini");
{
	check("it has a network address of its own", await connectDevice());
	await networks("Private");
	const control = join(TEMP, "control.exe");
	copyFileSync(process.execPath, control);
	const listener = Bun.spawn([control, "-e", "Bun.serve({ port: 8799, hostname: '0.0.0.0', fetch: () => new Response('control') })"], { stdout: "ignore", stderr: "ignore" });
	await opens(8799);
	const blocked = await phone(8799);
	check("control: a port without a rule is blocked for it", blocked.result === "blocked", blocked);
	await netsh("add", "rule", "name=control", "dir=in", "action=allow", "protocol=TCP", "localport=8799", "profile=private,domain");
	const open = await phone(8799);
	check("control: the same port with a rule for private networks answers", open.result === "HTTP 200", open.result);
	await netsh("delete", "rule", "name=control");
	listener.kill();
}

section("Install and start");
const tarballOf = (version: string) => join(TEMP, version, readdirSync(join(TEMP, version)).find((name) => name.endsWith(".tgz"))!);
const add = (version: string) => run([process.execPath, "add", "-g", tarballOf(version)], 240_000);
await add(VERSION);
const PACKAGE = join((await run([process.execPath, "pm", "bin", "-g"])).out.split("\n").at(-1)!.trim(), "..", "install", "global", "node_modules", "zigmini");
const hasFix = () => readFileSync(join(PACKAGE, "src", "cli", "access.ts"), "utf8").includes("appPortOpen");
check("the version is installed", hasFix() === (VERSION === "this"), VERSION);
const prepare = async () => {
	await run([process.execPath, join(PACKAGE, "src", "cli", "main.ts"), "install-command"]);
	return await zigmini(["setup", "--non-interactive", "--accept-license", "--lang", "en"], 240_000, "동의\n");
};
say(`setup ends at the engine, which is not published yet: ${(await prepare()).out.split("\n").at(-1)}`);
const first = await start();
check("the gateway answers, and offers every method", first?.status === 200 && first.body.unsupported === undefined, brief(first).slice(0, 200));
const page = await import(pathToFileURL(join(PACKAGE, "web", "access-firewall.js")).href);

section("Home Wi-Fi only");
let phoneOnWifi: { pin: string; headers: Record<string, string> } | null = null;
{
	check("before a choice no phone port is open and there is no rule", (await openPorts()) === "" && (await rules()) === "");
	const chosen = await access({ choice: "lan" });
	check("the choice is taken", chosen?.status === 202 && chosen.body.access?.choice === "lan", brief(chosen));
	check("after the approval port 8702 opens", await opens(8702));
	await settled();
	check("only 8702 is open", (await openPorts()) === "8702", await openPorts());
	check("the rule names 8702 alone, for private and domain networks", (await rules()) === wantedRule("8702"), await rules());

	const code = await qrCode();
	check("the QR code has this computer's encrypted address and its fingerprint", code.status === 200 && code.url.startsWith("https://") && code.url.endsWith(":8702") && code.pin?.length === 43, code.url);
	const stranger = await phone(8702, { pin: "A".repeat(43) });
	check("a device with another fingerprint sends nothing", stranger.result === "another computer", stranger);
	const old = await phone(8701);
	check("the app port does not answer it", old.result === "blocked", old);
	const pin = code.pin!;
	const asked = await phone(8702, { pin, method: "POST", path: "/api/enroll/exchange", body: { token: code.token, deviceName: "check", model: "check" } });
	check("the device asks to be enrolled over the encrypted connection and has to wait", asked.result === "HTTP 202" && asked.body.state === "pending" && typeof asked.body.claim === "string", `${asked.result} ${asked.body?.state ?? asked.body?.error}`);
	const claim = { Authorization: `Bearer ${asked.body?.claim}` };
	const waiting = ((await web("/api/devices")).body as { id: string; code: string; status?: string }[])[0];
	check("the page on the computer shows the same number as the device", waiting !== undefined && waiting.code === asked.body?.code, `one request: ${waiting !== undefined}, same number: ${waiting?.code === asked.body?.code}`);
	const before = await phone(8702, { pin, path: "/api/enroll/request", headers: claim });
	check("before Allow it gets no key", before.body?.state === "pending" && before.body.credential === undefined, before.body?.state);
	check("Allow on the computer is taken", (await web(`/api/devices/${waiting?.id}/approve`, "POST")).status === 200);
	const allowed = await phone(8702, { pin, path: "/api/enroll/request", headers: claim });
	check("after Allow it gets its key", allowed.body?.state === "approved" && typeof allowed.body.credential === "string", allowed.body?.state);
	phoneOnWifi = { pin, headers: { Authorization: `Bearer ${allowed.body?.credential}` } };
	const inside = await phone(8702, phoneOnWifi);
	const outside = await phone(8702, { pin });
	check("with the key it connects, without it it does not", inside.result === "HTTP 200" && outside.result === "HTTP 401", `${inside.result} / ${outside.result}`);

	// Every network that Windows shows is private here, and the device connects. Docker's hidden network counts as public for the firewall.
	const state = async () => (await access())?.body.firewall?.state ?? "nothing";
	const types = () => ps("(New-Object -ComObject HNetCfg.FwPolicy2).CurrentProfileTypes");
	const hidden = () => ps("$shown = @(Get-NetConnectionProfile | ForEach-Object InterfaceIndex); @(Get-NetAdapter -IncludeHidden | Where-Object { $_.Name -like 'vEthernet*' -and $_.Status -eq 'Up' -and $shown -notcontains $_.ifIndex } | ForEach-Object Name) -join ', '");
	const product = await import(pathToFileURL(join(PACKAGE, "src", "cli", "firewall.ts")).href);
	const look = async () => JSON.stringify(await product.readFirewall(product.systemFirewallDeps(join(ZIGMINI, "run"))));
	const docker = { said: await state(), hidden: await hidden(), types: await types(), device: (await phone(8702, phoneOnWifi)).result };
	check(VERSION === "dev" ? "bug 844 in the version before: a public network is named because of a hidden one, while the device connects" : "bug 844: with Docker's hidden network the page names no public network, and the device connects",
		docker.said === (VERSION === "dev" ? "public" : "nothing") && docker.hidden.includes("nat") && docker.types === "6" && docker.device === "HTTP 200", { ...docker, product: await look() });
	if (VERSION === "this") {
		const pair = await zigmini(["pair"], 60_000);
		check("zigmini pair says nothing about a public network either", pair.code === 0 && !/treats as public/.test(pair.out), `exit ${pair.code}`);
		const doctor = (await zigmini(["doctor"], 120_000)).out.split("\n").filter((line) => /firewall|TCP 8702|treats as public/i.test(line)).join(" / ");
		check("zigmini doctor says nothing about a public network either", doctor !== "" && !/treats as public/.test(doctor), doctor);
	}
}

section("The rule is what lets the device in");
{
	await netsh("delete", "rule", `name=${RULE}`);
	const blocked = await phone(8702, phoneOnWifi!);
	check("the same open port without the rule is blocked", (await listens(8702)) && blocked.result === "blocked", blocked);
	check("the gateway restarted", await restartGateway());
	const now = await settled();
	const view = now === null ? null : page.firewallView(now.body);
	check("without the rule no phone port opens, and the page asks for the approval", (await openPorts()) === "" && now?.body.firewall?.state === "needed" && now.body.firewall.held && view.canAsk && view.problem, now?.body.firewall ?? null);
	const pid = await gatewayPid();
	await access({ ask: true });
	check("after the approval 8702 opens without a restart", await opens(8702) && pid !== null && pid === await gatewayPid());
	check("the rule is back", (await rules()) === wantedRule("8702"), await rules());
	const again = await phone(8702, phoneOnWifi!);
	check("the enrolled device connects again", again.result === "HTTP 200", again.result);
	await networks("Public");
	const publicly = await phone(8702, phoneOnWifi!);
	check("on a public network the rule does not let it in, and the page says so", publicly.result === "blocked" && (await access())?.body.firewall?.state === "public", publicly);
	// Private Wi-Fi next to a public network that Windows shows: still named, because the device may come over either.
	await ps("Get-NetConnectionProfile | Where-Object InterfaceAlias -like '*phones*' | Set-NetConnectionProfile -NetworkCategory Private; Start-Sleep 3");
	const mixed = [(await access())?.body.firewall?.state ?? "nothing", (await phone(8702, phoneOnWifi!)).result];
	check("one shown network private and one public: the page still names the public one", mixed.join() === "public,HTTP 200", mixed.join(" / "));
	await networks("Private");
	const back = await phone(8702, phoneOnWifi!);
	check("private again: it connects", back.result === "HTTP 200", back.result);
	if (VERSION === "this") {
		await ps("Get-NetAdapter -IncludeHidden | Where-Object Name -like 'vEthernet*nat*' | Disable-NetAdapter -Confirm:$false; Start-Sleep 4");
		const without = await ps("(New-Object -ComObject HNetCfg.FwPolicy2).CurrentProfileTypes");
		// WSL starts again with its own network, so the other device is gone from here on and comes back afterwards.
		const config = join(HOME, ".wslconfig"), bridged = readFileSync(config, "utf8");
		rmSync(config);
		await run([join(SYSTEM, "wsl.exe"), "--shutdown"]);
		Bun.spawn([join(SYSTEM, "wsl.exe"), "-d", "net", "--", "sleep", "60"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).unref();
		const usual = await until(async () => { const name = await ps("@(Get-NetAdapter -IncludeHidden | Where-Object { $_.Name -like 'vEthernet (WSL*' -and $_.Status -eq 'Up' } | ForEach-Object Name) -join ', '"); return name === "" ? null : name; }, 40);
		await Bun.sleep(3_000);
		const wsl = { network: usual, before: without, types: await ps("(New-Object -ComObject HNetCfg.FwPolicy2).CurrentProfileTypes"), said: (await access())?.body.firewall?.state ?? "nothing" };
		say(`${usual === null || wsl.types !== "6" ? "NOT CHECKED" : wsl.said === "nothing" ? "PASS" : "FAIL"} with the usual network of WSL alone the page names no public network | ${JSON.stringify(wsl)}`);
		if (usual !== null && wsl.types === "6" && wsl.said !== "nothing") failed++;
		writeFileSync(config, bridged);
		await run([join(SYSTEM, "wsl.exe"), "--shutdown"]);
		await ps("Get-NetAdapter -IncludeHidden | Where-Object Name -like 'vEthernet*nat*' | Enable-NetAdapter -Confirm:$false; Start-Sleep 4");
		check("the other device is back", await connectDevice() && (await phone(8702, phoneOnWifi!)).result === "HTTP 200");
	}
}

section("From home Wi-Fi to an own domain");
{
	const pid = await gatewayPid();
	const chosen = await access(DOMAIN);
	if (VERSION === "dev") {
		check("the version before the fix refuses it, because the proxy cannot reach the closed app port", chosen?.status === 502 && chosen.body.error === "ping_failed" && (await openPorts()) === "8702", { status: chosen?.status, error: chosen?.body.error });
	} else {
		check("the choice is taken", chosen?.status === 202 && chosen.body.access?.choice === "domain", brief(chosen));
		check("after the approval the app port opens without a restart, and the port of the enrolled device stays", await opens(8701) && (await openPorts()) === "8701,8702" && pid === await gatewayPid(), await openPorts());
		check("one rule is there, for both", (await rules()) === wantedRule("8701,8702"), await rules());
		const proxy = await phone(8701);
		check("a proxy on another device reaches the app port", proxy.result === "HTTP 401", proxy.result);
		const device = await phone(8702, phoneOnWifi!);
		check("the enrolled device still connects", device.result === "HTTP 200", device.result);
		const other = await access({ choice: "domain", domain: "https://other.example.com" });
		check("with the app port open a proxy that does not answer is found", other?.status === 502 && (await access())?.body.access?.url === DOMAIN.domain, { status: other?.status, error: other?.body.error });
		await access({ choice: "lan" });
		await settled();
		check("back to home Wi-Fi: only 8702 is open", (await openPorts()) === "8702", await openPorts());
	}
}

section("Uninstall");
{
	const ended = await zigmini(["stop", "--uninstall"], 180_000);
	check("the command succeeds, the rule is gone and nothing listens", ended.code === 0 && (await rules()) === "" && !(await listens(8700)) && (await openPorts()) === "", await rules());
}

if (VERSION === "this") {
	section("Own domain and a phone, from the version in dev to this one");
	rmSync(ZIGMINI, { recursive: true, force: true });
	await add("dev");
	check("the version of dev is installed", !hasFix());
	await prepare();
	await start();
	await access(DOMAIN);
	await opens(8701);
	await settled();
	const enrolled = await phone(8701, { method: "POST", path: "/api/enroll/exchange", body: { token: (await qrCode()).token, deviceName: "check", model: "check" } });
	const key = { headers: { Authorization: `Bearer ${enrolled.body?.credential}` } };
	check("a device enrolls and connects", enrolled.result === "HTTP 200" && (await phone(8701, key)).result === "HTTP 200", enrolled.result);
	const files = ["access.json", "config.env"].map((name) => join(ZIGMINI, name));
	const saved = files.map((file) => readFileSync(file, "utf8"));
	check("the version of dev stops", (await zigmini(["stop"])).code === 0);
	await add("this");
	const now = hasFix() ? await start() : null;
	check("this version starts, and the choice is still the domain", now?.body.access?.choice === "domain", brief(now));
	check("the port opens without a question, and the files and the rule are as they were", await opens(8701) && files.every((file, index) => readFileSync(file, "utf8") === saved[index]) && (await rules()) === wantedRule("8701"), await rules());
	const later = await phone(8701, key);
	check("the device still connects", later.result === "HTTP 200", later.result);
	check("uninstall removes the rule", (await zigmini(["stop", "--uninstall"], 180_000)).code === 0 && (await rules()) === "");
}

section("Result");
say(`failed=${failed}`);
if (failed > 0) for (const name of ["gateway.log", "supervisor.log"]) {
	const file = join(ZIGMINI, "logs", name);
	if (existsSync(file)) say(`\n-- ${name}\n${readFileSync(file, "utf8").split("\n").filter((line) => !line.startsWith("zgw.native_lifecycle")).slice(-40).join("\n")}`);
}
process.exit(failed > 0 ? 1 : 0);
