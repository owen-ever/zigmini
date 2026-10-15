import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isPrivateIPv4, type Network } from "../enroll.ts";

/**
 * External access choice (plan Todo 27). Setup and the web 설정 panel pick how the phone reaches the app port:
 * (a) Tailscale, (c1) home Wi-Fi only, (c2) the owner's own HTTPS domain behind a reverse proxy. The result is
 * `<home>/access.json`, which `accessUrl()` (src/enroll.ts) puts into the enrollment and download QR codes.
 * Nothing here changes Tailscale, router or proxy settings; it only reads them and prints guidance.
 */

export const ACCESS_CHOICES = ["tailscale", "lan", "domain"] as const;
export type AccessChoice = (typeof ACCESS_CHOICES)[number];
export const ACCESS_FILE = "access.json";
export const ACCESS_PATH = "/api/access";
export const PING_TIMEOUT_MS = 5000;

export interface AccessRecord { readonly choice: AccessChoice; readonly url: string }

/** `tailscale status --json` run result; null when no tailscale CLI was found. */
export type TailscaleRun = { readonly code: number; readonly stdout: string } | null;

export interface ResolveDeps {
	readonly network: Network;
	readonly tailscale: () => TailscaleRun;
}

export type Resolved = { readonly ok: true; readonly record: AccessRecord } | { readonly ok: false; readonly message: string };

export const TAILSCALE_GUIDE = [
	"Tailscale이 이 맥에 없습니다. 아래 순서로 설치한 뒤 같은 명령을 다시 실행하세요.",
	"  1. 맥: https://tailscale.com/download/mac 에서 Tailscale을 설치하고 로그인합니다.",
	"  2. 폰: Play 스토어에서 Tailscale을 설치하고 맥과 같은 계정으로 로그인합니다.",
	"  3. Tailscale 관리 화면에서 MagicDNS를 켭니다(주소가 기기 이름으로 나옵니다).",
].join("\n");

export function isAccessChoice(value: unknown): value is AccessChoice {
	return (ACCESS_CHOICES as readonly unknown[]).includes(value);
}

/** The owner's domain: only `https://host[:port]` with no path, query, fragment or user info (89 security note 3: TLS required). */
export function parseDomain(text: string): { readonly url: string } | { readonly error: string } {
	let url: URL;
	try {
		url = new URL(text.trim());
	} catch {
		return { error: `자기 도메인 주소가 URL이 아닙니다: ${text}` };
	}
	if (url.protocol !== "https:") return { error: "자기 도메인은 https:// 주소만 받습니다. 앱의 인증 값이 평문으로 지나가지 않도록 TLS가 필요합니다." };
	if (url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "" || url.pathname !== "/") {
		return { error: "자기 도메인은 https://<도메인>[:포트] 형식만 받습니다(경로, ?, #, 사용자 정보 없이)." };
	}
	return { url: url.origin };
}

export function parseTailscale(stdout: string, appPort: number): { readonly url: string } | { readonly error: string } {
	let status: { BackendState?: unknown; Self?: { DNSName?: unknown; TailscaleIPs?: unknown } } | null;
	try {
		status = JSON.parse(stdout) as typeof status;
	} catch {
		return { error: "tailscale status --json 출력을 읽지 못했습니다." };
	}
	if (status?.BackendState !== "Running") {
		return { error: `Tailscale이 연결되어 있지 않습니다(상태: ${String(status?.BackendState ?? "?")}). Tailscale 앱에서 로그인하고 연결하세요.` };
	}
	const name = typeof status.Self?.DNSName === "string" ? status.Self.DNSName.replace(/\.$/, "") : "";
	const ips = Array.isArray(status.Self?.TailscaleIPs) ? status.Self.TailscaleIPs : [];
	const ip = ips.find((value): value is string => typeof value === "string" && /^100\.\d+\.\d+\.\d+$/.test(value));
	const host = name !== "" ? name : ip;
	if (host === undefined) return { error: "Tailscale에서 이 맥의 MagicDNS 이름과 100.x 주소를 찾지 못했습니다." };
	return { url: `http://${host}:${appPort}` };
}

export function lanUrl(network: Network, appPort: number): string | null {
	const name = network.defaultInterface();
	const address = (name === null ? [] : network.interfaces()[name] ?? []).find((i) => i.family === "IPv4" && !i.internal && isPrivateIPv4(i.address))?.address;
	return address === undefined ? null : `http://${address}:${appPort}`;
}

export function resolveAccess(choice: AccessChoice, domain: string | undefined, appPort: number, deps: ResolveDeps): Resolved {
	if (choice === "domain") {
		const parsed = parseDomain(domain ?? "");
		return "error" in parsed ? { ok: false, message: parsed.error } : { ok: true, record: { choice, url: parsed.url } };
	}
	if (choice === "lan") {
		const url = lanUrl(deps.network, appPort);
		return url === null
			? { ok: false, message: "기본 경로 네트워크의 사설 IP(10.x, 172.16-31.x, 192.168.x)를 찾지 못했습니다. 집 Wi-Fi에 연결한 뒤 다시 실행하세요." }
			: { ok: true, record: { choice, url } };
	}
	const run = deps.tailscale();
	if (run === null) return { ok: false, message: TAILSCALE_GUIDE };
	if (run.code !== 0) return { ok: false, message: `tailscale status 가 종료 코드 ${run.code}로 실패했습니다. Tailscale 앱이 실행 중인지 확인하세요.` };
	const parsed = parseTailscale(run.stdout, appPort);
	return "error" in parsed ? { ok: false, message: parsed.error } : { ok: true, record: { choice, url: parsed.url } };
}

/** The saved choice; null when there is none, "invalid" when the file is not a choice with an http(s) url. */
export function readAccess(home: string): AccessRecord | null | "invalid" {
	const file = join(home, ACCESS_FILE);
	if (!existsSync(file)) return null;
	try {
		const { choice, url } = JSON.parse(readFileSync(file, "utf8")) as { choice?: unknown; url?: unknown };
		return isAccessChoice(choice) && typeof url === "string" && /^https?:\/\/\S+$/.test(url) ? { choice, url } : "invalid";
	} catch {
		return "invalid";
	}
}

/** Writes only when the content changes, so a rerun of setup leaves the file as it was. */
export function writeAccess(home: string, record: AccessRecord): void {
	const file = join(home, ACCESS_FILE);
	const text = `${JSON.stringify({ choice: record.choice, url: record.url })}\n`;
	if (existsSync(file) && readFileSync(file, "utf8") === text) return;
	writeFileSync(file, text);
}

export function appPortEnv(appPort: number): Record<string, string> {
	return { ZGW_LAN_PORT: String(appPort), ZGW_LAN_HOST: "0.0.0.0" };
}

export function proxyGuide(url: string, appPort: number): string {
	return [
		"리버스 프록시가 아래 주소를 이 맥의 앱 포트로 넘기는지 확인하세요. Caddy 예시(Caddyfile 한 블록, 인증서는 Caddy가 받습니다):",
		`  ${new URL(url).host} {`,
		`  \treverse_proxy 127.0.0.1:${appPort}`,
		"  }",
		"공유기에서 443 포트를 프록시가 있는 기기로 넘겨야 합니다. 설정을 바꾼 뒤 `zigmini doctor`로 다시 확인합니다.",
	].join("\n");
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export type PingResult = { readonly ok: true } | { readonly ok: false; readonly detail: string };

/** `GET <url>/api/enroll/ping` must answer 200 `{ ok: true }` through the proxy and its certificate. */
export async function pingAccess(fetcher: Fetch, url: string, timeoutMs = PING_TIMEOUT_MS): Promise<PingResult> {
	try {
		const response = await fetcher(`${url}/api/enroll/ping`, { signal: AbortSignal.timeout(timeoutMs) });
		if (response.status !== 200) return { ok: false, detail: `HTTP ${response.status}` };
		const body = await response.json().catch(() => null) as { ok?: unknown } | null;
		return body?.ok === true ? { ok: true } : { ok: false, detail: "응답이 zigmini 게이트웨이의 것이 아님" };
	} catch (error) {
		return { ok: false, detail: error instanceof Error ? error.message : String(error) };
	}
}

export interface AccessItem { readonly id: "access"; readonly label: string; readonly status: "ok" | "bad" | "off"; readonly detail: string }

export async function accessItem(record: AccessRecord | null | "invalid", ping: (url: string) => Promise<PingResult>): Promise<AccessItem> {
	const label = "외부 접속";
	if (record === null) return { id: "access", label, status: "off", detail: "고르지 않음(앱 포트 꺼짐)" };
	if (record === "invalid") return { id: "access", label, status: "bad", detail: `${ACCESS_FILE}를 읽지 못했습니다. \`zigmini setup --access ...\`로 다시 고르세요` };
	const result = await ping(record.url);
	return result.ok
		? { id: "access", label, status: "ok", detail: `${record.choice} ${record.url}` }
		: { id: "access", label, status: "bad", detail: `${record.choice} ${record.url} 확인 실패: ${result.detail}` };
}

/**
 * A page from another site open in the owner's browser could otherwise move the address the QR codes carry. Browsers
 * send Origin (or Referer) on these requests; the CLI and curl send neither and stay allowed.
 */
export function foreignOrigin(headers: Headers, webPort: number): boolean {
	const source = headers.get("origin") ?? headers.get("referer");
	if (source === null) return false;
	const origin = URL.canParse(source) ? new URL(source).origin : null;
	return origin !== `http://127.0.0.1:${webPort}` && origin !== `http://localhost:${webPort}`;
}

export interface AccessApiDeps extends ResolveDeps {
	readonly home: string;
	readonly webPort: number;
	readonly appPort: number;
	readonly ping: (url: string) => Promise<PingResult>;
}

/**
 * `/api/access` on the web port (127.0.0.1): GET shows the saved choice, POST picks again. The server is already up,
 * so a domain is checked right away and saved only when the ping passes. Turning the app port on needs a restart with
 * the launchd environment, so that stays with `zigmini setup --access`.
 */
export async function handleAccessApi(req: Request, deps: AccessApiDeps): Promise<Response> {
	if (req.method === "GET") {
		const saved = readAccess(deps.home);
		return Response.json({ access: saved === "invalid" ? null : saved, invalid: saved === "invalid", appPort: deps.appPort });
	}
	if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
	if (foreignOrigin(req.headers, deps.webPort)) return Response.json({ error: "forbidden_origin" }, { status: 403 });
	if (deps.appPort <= 0) {
		return Response.json({ error: "app_port_off", message: "앱 포트가 꺼져 있습니다. 맥 터미널에서 `zigmini setup --access <선택>`을 먼저 실행하세요." }, { status: 409 });
	}
	const body = await req.json().catch(() => null) as { choice?: unknown; domain?: unknown } | null;
	if (!isAccessChoice(body?.choice)) return Response.json({ error: "bad_choice", message: `선택은 ${ACCESS_CHOICES.join(", ")} 중 하나입니다.` }, { status: 400 });
	const domain = typeof body.domain === "string" ? body.domain : undefined;
	const resolved = resolveAccess(body.choice, domain, deps.appPort, deps);
	if (!resolved.ok) return Response.json({ error: "unresolved", message: resolved.message }, { status: 422 });
	if (resolved.record.choice === "domain") {
		const result = await deps.ping(resolved.record.url);
		if (!result.ok) {
			return Response.json({ error: "ping_failed", message: `${resolved.record.url} 확인 실패: ${result.detail}\n${proxyGuide(resolved.record.url, deps.appPort)}` }, { status: 502 });
		}
	}
	writeAccess(deps.home, resolved.record);
	return Response.json({ access: resolved.record });
}

export function systemTailscale(): TailscaleRun {
	const bin = Bun.which("tailscale") ?? ["/Applications/Tailscale.app/Contents/MacOS/Tailscale"].find((path) => existsSync(path));
	if (bin === undefined || bin === null) return null;
	const run = Bun.spawnSync([bin, "status", "--json"], { stdout: "pipe", stderr: "pipe", timeout: 10_000 });
	return { code: run.exitCode ?? 1, stdout: run.stdout.toString() };
}
