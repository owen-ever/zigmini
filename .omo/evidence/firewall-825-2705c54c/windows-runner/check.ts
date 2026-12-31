// Temporary (work 2705c54c). The check of improvement 820 (.omo/evidence/public-network-bebc63b9/windows-runner), with section 10 for bug
// 825: a port that stays open in zigmini's rule after a change of the method. Nothing of the firewall is faked, and the result is read with
// the NetSecurity cmdlets. The runner is an administrator with UAC off, so Windows shows no approval window. For a "No", netsh.exe is kept
// from starting: the product sees the same, an approval that ends without a change of the rules.
import { copyFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const TEMP = process.env.RUNNER_TEMP!;
const HOME = process.env.USERPROFILE!;
const ZIGMINI = join(HOME, ".zigmini");
const SYSTEM = join(process.env.SystemRoot!, "System32");
const WEB = "http://127.0.0.1:8700";
const RULE = "zigmini-phone", PUBLIC = "zigmini-phone-public";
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

/** Whether something listens on a port of this computer; asked over loopback, so the firewall has no part in it. */
const listens = (port: number) => new Promise<boolean>((resolve) => {
	const socket = connect({ host: "127.0.0.1", port }).once("connect", () => { socket.destroy(); resolve(true); }).once("error", () => resolve(false));
	socket.setTimeout(3_000, () => { socket.destroy(); resolve(false); });
});
const opens = async (port: number) => await until(async () => await listens(port) ? true : null, 90) === true;
/** The open phone ports, such as "8702". */
const openPorts = async () => (await Promise.all([8701, 8702].map(async (port) => await listens(port) ? [port] : []))).flat().join(",");
/** A rule as Windows itself reports it, with the addresses it takes connections from. */
const rule = async (name: string) => ps(`@(Get-NetFirewallRule -DisplayName '${name}' -ErrorAction SilentlyContinue | ForEach-Object { $f = $_ | Get-NetFirewallPortFilter; $a = $_ | Get-NetFirewallAddressFilter; "$($_.Enabled) $($_.Direction) $($_.Action) [$($_.Profile)] $($f.Protocol) $($f.LocalPort -join ',') from $($a.RemoteAddress -join ',')" }) -join ' ; '`);
const both = async () => ({ own: await rule(RULE), onPublic: await rule(PUBLIC) });
const own = (ports: string) => `True Inbound Allow [Domain, Private] TCP ${ports} from Any`;
const ON_PUBLIC = "True Inbound Allow [Public] TCP 8702 from LocalSubnet";

interface Answer { access: { choice: string; url: string } | null; appPort: number; unsupported?: unknown; publicNetwork?: { on: boolean; canChange: boolean; note: string | null }; unusedPorts?: { ports: number[]; canClose: boolean; text: string }; firewall?: { state: string; ports: number[]; held: boolean; text: string }; restarting?: boolean; error?: string; message?: string }
async function access(body?: object): Promise<{ status: number; body: Answer } | null> {
	try {
		const answer = await fetch(`${WEB}/api/access`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
		return { status: answer.status, body: await answer.json() as Answer };
	} catch {
		return null;
	}
}
const settled = () => until(async () => { const now = await access(); return now !== null && now.body.appPort > 0 && now.body.firewall?.state !== "asking" && now.body.firewall?.state !== "switching" ? now : null; }, 60);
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
await run([process.execPath, "add", "-g", tarballOf("this")], 240_000);
const PACKAGE = join((await run([process.execPath, "pm", "bin", "-g"])).out.split("\n").at(-1)!.trim(), "..", "install", "global", "node_modules", "zigmini");
check("the version with the switch is installed", readFileSync(join(PACKAGE, "src", "cli", "access.ts"), "utf8").includes("switchPublicNetwork"));
const prepare = async () => {
	await run([process.execPath, join(PACKAGE, "src", "cli", "main.ts"), "install-command"]);
	return await zigmini(["setup", "--non-interactive", "--accept-license", "--lang", "en"], 240_000, "동의\n");
};
say(`setup: ${(await prepare()).out.split("\n").slice(-2).join(" / ")}`);
const first = await access() ?? await start();
check("the gateway answers, and offers every method", first?.status === 200 && first.body.unsupported === undefined, brief(first).slice(0, 200));

section("Home Wi-Fi only");
let phoneOnWifi: { pin: string; headers: Record<string, string> } | null = null;
{
	check("before a choice no phone port is open and there is no rule", (await openPorts()) === "" && Object.values(await both()).join("") === "");
	const chosen = await access({ choice: "lan" });
	check("the choice is taken", chosen?.status === 202 && chosen.body.access?.choice === "lan", brief(chosen));
	check("after the approval port 8702 opens", await opens(8702));
	await settled();
	check("only 8702 is open", (await openPorts()) === "8702", await openPorts());
	check("one rule is there, 8702 for private and domain networks", JSON.stringify(await both()) === JSON.stringify({ own: own("8702"), onPublic: "" }), await both());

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
}

interface Look { state: string; says: string; toggle: Answer["publicNetwork"] | "none"; unused: NonNullable<Answer["unusedPorts"]> | null }
/** What the page of the gateway shows now. */
async function look(): Promise<Look> {
	const now = (await settled())?.body;
	return { state: now?.firewall?.state ?? "nothing", says: now?.firewall?.text ?? "", toggle: now?.publicNetwork ?? "none", unused: now?.unusedPorts ?? null };
}
const switchedOn = (now: Look) => now.toggle !== "none" && now.toggle?.on === true;
const switchedOff = (now: Look) => now.toggle !== "none" && now.toggle?.on === false;
/** Presses the switch and waits until the approval is over, whatever it led to. */
async function turn(on: boolean): Promise<{ status: number | undefined; error: string | undefined; now: Look }> {
	const sent = await access({ publicNetwork: on });
	return { status: sent?.status, error: sent?.body.error, now: await look() };
}
const device = async () => (await phone(8702, phoneOnWifi!)).result;
const types = () => ps("(New-Object -ComObject HNetCfg.FwPolicy2).CurrentProfileTypes");
const hidden = () => ps("$shown = @(Get-NetConnectionProfile | ForEach-Object InterfaceIndex); @(Get-NetAdapter -IncludeHidden | Where-Object { $_.Name -like 'vEthernet*' -and $_.Status -eq 'Up' -and $shown -notcontains $_.ifIndex } | ForEach-Object Name) -join ', '");
const doctor = async () => (await zigmini(["doctor"], 120_000)).out.split("\n").filter((line) => /firewall|TCP 870|treats as public/i.test(line)).join(" / ");
const product = await import(pathToFileURL(join(PACKAGE, "src", "cli", "windows-firewall.ts")).href);
const reads = async () => JSON.stringify(await product.readFirewall(product.systemFirewallDeps(join(ZIGMINI, "run"))));
const linuxNet = (script: string) => run([join(SYSTEM, "wsl.exe"), "-d", "net", "--", "sh", "-c", script], 30_000);
/** From here on the other device speaks from an address of another subnet, and Windows knows the way back to it. */
async function otherSubnet(on: boolean): Promise<void> {
	if (on) {
		await linuxNet("ip addr add 198.51.100.2/32 dev eth0; ip route replace 192.0.2.1/32 dev eth0 src 198.51.100.2");
		await ps("New-NetRoute -DestinationPrefix 198.51.100.2/32 -InterfaceIndex (Get-NetAdapter -IncludeHidden | Where-Object Name -eq 'vEthernet (phones)').ifIndex -NextHop 192.0.2.2 -PolicyStore ActiveStore | Out-Null");
	} else {
		await linuxNet("ip route del 192.0.2.1/32 dev eth0; ip addr del 198.51.100.2/32 dev eth0");
		await ps("Remove-NetRoute -DestinationPrefix 198.51.100.2/32 -Confirm:$false");
	}
	say(`the way of the other device: ${(await linuxNet("ip route get 192.0.2.1")).out.split("\n")[0]}`);
}
const ON = JSON.stringify({ own: own("8702"), onPublic: ON_PUBLIC }), OFF = JSON.stringify({ own: own("8702"), onPublic: "" });
const rulesNow = async () => JSON.stringify(await both());

section("0. Private networks, the switch as it is after an installation");
{
	const now = await look(), hiddenNow = { hidden: await hidden(), types: await types() };
	check("it is off, and it can be turned on", switchedOff(now) && now.toggle !== "none" && now.toggle?.canChange === true && now.toggle.note === null, now.toggle);
	check("7a. bug 844: with Docker's hidden public network the page names no public network", now.state === "nothing" && hiddenNow.hidden.includes("nat") && hiddenNow.types === "6", { ...hiddenNow, state: now.state, product: await reads() });
}

section("1. A public network, the switch is off");
{
	await networks("Public");
	const now = await look(), result = await device();
	check("the device is blocked, and the page says why and names the switch", result === "blocked" && now.state === "public" && now.says.includes("Allow phones on public networks below") && switchedOff(now), { device: result, ...now });
	const told = await doctor();
	check("zigmini doctor says it, too, and where the switch is", told.includes("treats as public") && told.includes("Allow phones on public networks under External access"), told);
}

section("2. The switch is turned on");
{
	const pid = await gatewayPid(), { status, now } = await turn(true);
	check("the gateway takes it, and the page shows it on without the warning", status === 202 && switchedOn(now) && now.state === "nothing", { status, ...now });
	check("Windows has a second rule: 8702, public networks, the local subnet; the first one is as it was", await rulesNow() === ON, await both());
	const result = await device();
	check("the device connects, and the gateway has not restarted", result === "HTTP 200" && pid !== null && pid === await gatewayPid(), result);
	check("the product reads it as it is", await reads() === JSON.stringify({ on: 4, shown: 4, rule: { networks: 3, ports: ["8702"] }, publicPorts: ["8702"] }), await reads());
	const told = await doctor();
	check("zigmini doctor names the port that is open there", told.includes("TCP 8702 (on public networks, too: TCP 8702)") && !told.includes("treats as public"), told);
	const app = await phone(8701);
	check("the port that is not encrypted stays closed", app.result === "blocked" && (await openPorts()) === "8702", { app, open: await openPorts() });
}

section("3. A device on another subnet");
{
	await otherSubnet(true);
	const publicly = await device();
	check("on a public network it is blocked", publicly === "blocked", publicly);
	await networks("Private");
	const privately = await device();
	check("control: on a private network the same device connects", privately === "HTTP 200", privately);
	await otherSubnet(false);
	const now = await look(), hiddenNow = { hidden: await hidden(), types: await types() };
	check("7b. bug 844 with the switch on: private networks and Docker's hidden one, and no public network is named", now.state === "nothing" && switchedOn(now) && hiddenNow.hidden.includes("nat") && hiddenNow.types === "6", { ...hiddenNow, state: now.state });
	const told = await doctor();
	check("7c. and zigmini doctor names none either", told !== "" && !told.includes("treats as public"), told);
	const near = await device();
	check("from its own subnet the device connects again", near === "HTTP 200", near);
	await networks("Public");
}

section("The guide: Windows blocks everything that comes in on public networks");
{
	await ps("Set-NetFirewallProfile -Profile Public -AllowInboundRules False; Start-Sleep 2");
	const result = await device(), now = await look();
	check("the device is blocked although the switch is on", result === "blocked" && switchedOn(now), { device: result, ...now });
	await ps("Set-NetFirewallProfile -Profile Public -AllowInboundRules NotConfigured; Start-Sleep 2");
	const back = await device();
	check("without that setting it connects again", back === "HTTP 200", back);
}

section("4. The switch is turned off");
{
	const { status, now } = await turn(false);
	check("the gateway takes it, and the page shows it off with the warning", status === 202 && switchedOff(now) && now.state === "public", { status, state: now.state, toggle: now.toggle });
	check("the rule for public networks is gone, the other one is there", await rulesNow() === OFF, await both());
	const publicly = await device();
	check("the device is blocked again", publicly === "blocked", publicly);
	await networks("Private");
	const privately = await device();
	check("on a private network it connects", privately === "HTTP 200", privately);
	await networks("Public");
}

section("5. Ask again, while the switch is on");
{
	await turn(true);
	await netsh("delete", "rule", `name=${RULE}`);
	const missing = await look();
	check("without the first rule the page asks for the approval, and the switch stays on", missing.state === "needed" && switchedOn(missing), { state: missing.state, toggle: missing.toggle, rules: await both() });
	await access({ ask: true });
	const now = await look();
	check("after the approval both rules are there", await rulesNow() === ON && now.state === "nothing" && switchedOn(now), { ...await both(), state: now.state });
	const result = await device();
	check("the device connects", result === "HTTP 200", result);
}

section("8. The firewall of public networks is off");
{
	await ps("Set-NetFirewallProfile -Profile Public -Enabled False; Start-Sleep 2");
	const on = await look();
	check("a switch that is on says that it changes nothing now, and can be turned off", switchedOn(on) && on.toggle !== "none" && on.toggle?.canChange === true && (on.toggle.note ?? "").includes("firewall is off"), on.toggle);
	const { now } = await turn(false);
	check("it goes off, and so does the rule", switchedOff(now) && now.toggle !== "none" && now.toggle?.canChange === false && await rulesNow() === OFF, { toggle: now.toggle, ...await both() });
	const refused = await turn(true);
	check("it cannot be turned on, and no rule comes", refused.status === 409 && refused.error === "firewall_off" && await rulesNow() === OFF, { status: refused.status, error: refused.error });
	await ps("Set-NetFirewallProfile -Profile Public -Enabled True; Start-Sleep 2");
	const again = await look(), result = await device();
	check("with the firewall on it can be turned on again, and the device is blocked", again.toggle !== "none" && again.toggle?.canChange === true && result === "blocked", { toggle: again.toggle, device: result });
}

section("6. Another method, while the switch is on");
{
	await turn(true);
	check("it is on", await rulesNow() === ON, await both());
	const chosen = await access(DOMAIN);
	const now = await look();
	check("the own domain is taken", chosen?.status === 202 && chosen.body.access?.choice === "domain", { status: chosen?.status, choice: chosen?.body.access?.choice });
	check("the rule for public networks is gone, and the first one names the ports of the method", await rulesNow() === JSON.stringify({ own: own("8701,8702"), onPublic: "" }) && now.toggle === "none", { ...await both(), toggle: now.toggle });
	const [app, encrypted] = [(await phone(8701)).result, await device()];
	check("on a public network neither port answers", app === "blocked" && encrypted === "blocked", { app, encrypted });
	await access({ choice: "lan" });
	const back = await look();
	check("the way back to home Wi-Fi does not turn it on", await rulesNow() === JSON.stringify({ own: own("8701,8702"), onPublic: "" }) || await rulesNow() === OFF ? switchedOff(back) : false, { ...await both(), toggle: back.toggle });
}

const unusedIs = (now: Look, ports: string, canClose: boolean) => now.unused !== null && String(now.unused.ports) === ports && now.unused.canClose === canClose;
/** The doctor's words about an unused port, without its other lines on the firewall. */
const doctorOnUnused = async () => (await doctor()).split(" / ").find((line) => line.includes("Unused phone port  ")) ?? "";
/** Presses "Close the port" and waits until the approval is over. */
async function close(): Promise<{ status: number | undefined; now: Look }> {
	const sent = await access({ ask: true });
	return { status: sent?.status, now: await look() };
}
const firewallOn = (on: boolean) => ps(`Set-NetFirewallProfile -Profile Domain,Private,Public -Enabled ${on ? "True" : "False"}; Start-Sleep 2`);
const NETSH_KEY = "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\netsh.exe";
const netshStarts = (starts: boolean) => ps(starts ? `Remove-Item '${NETSH_KEY}' -Recurse -Force` : `New-Item '${NETSH_KEY}' -Force | New-ItemProperty -Name Debugger -Value 'C:\\nothing-here.exe' | Out-Null`);
const MINE = "my-own-rule";

section("10a. Bug 825: the rule had the new port already, so nobody was asked (back on home Wi-Fi from the domain)");
{
	await networks("Private");
	await netsh("add", "rule", `name=${MINE}`, "dir=in", "action=allow", "protocol=TCP", "localport=8701,8799", "profile=domain");
	const mine = await rule(MINE), pid = await gatewayPid();
	const now = await look();
	await look();
	check("the page names port 8701 and offers to close it", unusedIs(now, "8701", true), now.unused);
	check("nobody has asked Windows for it", await rulesNow() === JSON.stringify({ own: own("8701,8702"), onPublic: "" }), await both());
	const told = await doctorOnUnused();
	check("zigmini doctor warns about it, too", told.includes("(TCP port 8701)") && told.includes("choose Close the port under External access"), told);
	const other = Bun.spawn([join(TEMP, "control.exe"), "-e", "Bun.serve({ port: 8701, hostname: '0.0.0.0', fetch: () => new Response('another program') })"], { stdout: "ignore", stderr: "ignore" });
	await opens(8701);
	const reached = (await phone(8701)).result;
	check("the harm: another program that listens on 8701 is reached by the other device", reached === "HTTP 200", reached);
	const { status, now: after } = await close();
	check("after the press the rule names 8702 alone, and the notice is gone", status === 202 && await rulesNow() === OFF && after.unused === null && after.state === "nothing", { status, ...await both(), unused: after.unused });
	const closed = (await phone(8701)).result, stays = await device();
	check("the other device reaches the other program no more, and the phone still connects to the same gateway", closed === "blocked" && stays === "HTTP 200" && pid !== null && pid === await gatewayPid(), { closed, phone: stays });
	check("a rule that somebody else made is as it was, although it names the port, too", mine !== "" && await rule(MINE) === mine, await rule(MINE));
	const silent = await doctorOnUnused();
	check("zigmini doctor says nothing about it any more", silent === "", silent);
	other.kill();
}

section("10b. Bug 825: the switch for public networks is on");
{
	await turn(true);
	await netsh("delete", "rule", `name=${RULE}`);
	await netsh("add", "rule", `name=${RULE}`, "dir=in", "action=allow", "protocol=TCP", "localport=8701,8702", "profile=private,domain");
	const now = await look();
	check("8701 is named, and the switch is on", unusedIs(now, "8701", true) && switchedOn(now), { unused: now.unused?.ports, toggle: now.toggle });
	const { now: after } = await close();
	check("the port is closed, and the switch is still on with its rule", await rulesNow() === ON && after.unused === null && switchedOn(after), { ...await both(), toggle: after.toggle });
	await networks("Public");
	const publicly = await device();
	check("on a public network the phone still connects", publicly === "HTTP 200", publicly);
	await networks("Private");
	await turn(false);
}

section("10c. Bug 825: a phone uses both ports");
{
	await access(DOMAIN);
	const now = await look();
	check("with the domain and a phone that enrolled at home, no port is called unused", await rulesNow() === JSON.stringify({ own: own("8701,8702"), onPublic: "" }) && now.unused === null, { ...await both(), unused: now.unused });
	const told = await doctorOnUnused();
	check("zigmini doctor does not name 8702 either", told === "", told);
	const { status } = await close();
	check("a press asks for nothing and closes nothing", status === 200 && await rulesNow() === JSON.stringify({ own: own("8701,8702"), onPublic: "" }) && await device() === "HTTP 200", { status, ...await both() });
	const [registered] = (await web("/api/devices")).body as { id: string }[];
	check("the phone is removed", (await web(`/api/devices/${registered?.id}`, "DELETE")).status === 200);
	const gone = await look(), warned = await doctorOnUnused();
	check("now the page and zigmini doctor name 8702", unusedIs(gone, "8702", true) && warned.includes("(TCP port 8702)"), { unused: gone.unused?.ports, doctor: warned });
	const { now: after } = await close();
	check("the press leaves 8701 alone in the rule", await rulesNow() === JSON.stringify({ own: own("8701"), onPublic: "" }) && after.unused === null, { ...await both(), unused: after.unused });
}

section("10d. Bug 825: the firewall was off during the change");
{
	await firewallOn(false);
	await access({ choice: "lan" });
	const off = await look();
	check("nobody was asked, and the page names 8701 and says that the firewall is off", await rulesNow() === JSON.stringify({ own: own("8701"), onPublic: "" }) && unusedIs(off, "8701", true) && off.unused!.text.includes("off right now"), { ...await both(), unused: off.unused });
	await firewallOn(true);
	const on = await look();
	check("with the firewall on the port of the phone is missing, too, and its approval closes 8701", on.state === "needed" && unusedIs(on, "8701", false) && on.unused!.text.includes("this one is closed, too"), { state: on.state, unused: on.unused });
	await firewallOn(false);
	const { now } = await close();
	check("it can be closed while the firewall is off", await rulesNow() === OFF && now.unused === null, { ...await both(), unused: now.unused });
	await firewallOn(true);
}

section("10e. Bug 825: the approval for the new port ended without a change, as after a No");
{
	await access(DOMAIN);
	await look();
	check("the rule names the port of the domain alone", await rulesNow() === JSON.stringify({ own: own("8701"), onPublic: "" }), await both());
	await netshStarts(false);
	await access({ choice: "lan" });
	const refused = await look();
	check("the rule is as it was, and the page says that the approval for 8702 closes 8701", await rulesNow() === JSON.stringify({ own: own("8701"), onPublic: "" }) && refused.state === "needed" && unusedIs(refused, "8701", false), { ...await both(), state: refused.state, unused: refused.unused });
	await netshStarts(true);
	const { now } = await close();
	check("Ask again opens 8702 and closes 8701 with one approval", await rulesNow() === OFF && now.state === "nothing" && now.unused === null && await opens(8702), { ...await both(), state: now.state });
	check("the rule that somebody else made is still there", await rule(MINE) !== "", await rule(MINE));
	await netsh("delete", "rule", `name=${MINE}`);
}

section("9. Uninstall, while the switch is on");
{
	await turn(true);
	check("both rules are there", await rulesNow() === ON, await both());
	const ended = await zigmini(["stop", "--uninstall"], 180_000);
	check("the command succeeds, both rules are gone and nothing listens", ended.code === 0 && Object.values(await both()).join("") === "" && !(await listens(8700)) && (await openPorts()) === "", { exit: ended.code, ...await both() });
	const left = await ps("@(Get-NetFirewallRule | Where-Object DisplayName -like 'zigmini*').Count");
	check("no rule with the name of zigmini is left", left === "0", left);
}

section("Result");
say(`failed=${failed}`);
if (failed > 0) for (const name of ["gateway.log", "supervisor.log"]) {
	const file = join(ZIGMINI, "logs", name);
	if (existsSync(file)) say(`\n-- ${name}\n${readFileSync(file, "utf8").split("\n").filter((line) => !line.startsWith("zgw.native_lifecycle")).slice(-40).join("\n")}`);
}
process.exit(failed > 0 ? 1 : 0);
