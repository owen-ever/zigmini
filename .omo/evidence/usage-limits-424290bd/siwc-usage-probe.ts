// Read-only: which address tells the remaining limit to a token of "Continue with ChatGPT"? Sends one GET to each address with the
// signed-in token of this computer and prints statuses, error codes and header names. It prints no token, account, body or
// header value except a number or a yes/no of a limit header. It never renews a token and never asks a model.
// Usage: bun siwc-usage-probe.ts <agent folder>
import { readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) throw new Error("name the agent folder");
interface Slot { readonly access?: string; readonly expires?: number; readonly route?: string }
const entry = (JSON.parse(readFileSync(join(dir, "auth.json"), "utf8")) as Record<string, Slot & { accounts?: Slot[] }>)["chatgpt-subscription"];
const slot = [...entry?.accounts ?? [], ...(entry ? [entry] : [])].find((one) => one.route === "siwc" && one.access && (one.expires ?? 0) > Date.now());
if (!slot?.access) throw new Error("no usable token of this sign-in");

const claims = JSON.parse(Buffer.from(slot.access.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
console.log(`token: audience ${JSON.stringify(claims.aud)}, scopes ${JSON.stringify(claims.scp ?? claims.scope)}, claim names ${Object.keys(claims).sort().join(", ")}`);

const addresses = [
	["the model list, a control that must work", "https://api.openai.com/v1/models"],
	["Codex CLI with a ChatGPT login", "https://chatgpt.com/backend-api/wham/usage"],
	["the usage page of the ChatGPT settings, per app", "https://chatgpt.com/backend-api/wham/usage/chatpass/apps"],
	["Codex CLI, path style CodexApi", "https://chatgpt.com/api/codex/usage"],
	["the same path on the API host", "https://api.openai.com/api/codex/usage"],
	["the same path under /v1", "https://api.openai.com/v1/codex/usage"],
	["the usual name under /v1", "https://api.openai.com/v1/usage"],
] as const;
const about = /limit|usage|quota|credit|codex|reset|remaining/i;
for (const [what, url] of addresses) {
	try {
		const response = await fetch(url, { headers: { Authorization: `Bearer ${slot.access}`, Accept: "application/json", "User-Agent": "zigmini-gateway" }, redirect: "manual", signal: AbortSignal.timeout(15_000) });
		const body = await response.json().catch(() => null) as { error?: { code?: unknown; type?: unknown } | string; detail?: unknown } | null;
		const error = typeof body?.error === "object" ? `${body.error?.code ?? ""} ${body.error?.type ?? ""}`.trim() : typeof body?.error === "string" ? "text error" : "";
		const names = [...response.headers.keys()].sort();
		const limits = names.filter((name) => about.test(name)).map((name) => {
			const value = response.headers.get(name) ?? "";
			return `${name}=${/^(?:[\d.]+|true|false)$/i.test(value) ? value : "(not shown)"}`;
		});
		console.log(`\n${what}\nGET ${url} -> ${response.status} ${error}\nbody fields: ${body === null ? "not JSON" : Object.keys(body).sort().join(", ")}\nheaders about limits: ${limits.join(", ") || "none"}\nheader names: ${names.join(", ")}`);
	} catch (error) {
		console.log(`\n${what}\nGET ${url} -> ${error instanceof Error ? error.name : "failed"}`);
	}
}
