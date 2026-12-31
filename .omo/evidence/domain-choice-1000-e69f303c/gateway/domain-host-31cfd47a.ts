// Work 31cfd47a: what choosing an own domain answers on a running gateway, when the proxy passes the domain on as Host, as Caddy does.
// Real gateway processes with isolated homes and free ports. Run: zigmini heavy test -- bun .omo/evidence/31cfd47a/gateway/domain-host-31cfd47a.ts
import { OWN_ADDRESS, phoneGateway, proxyIdentity, TAILSCALE_NAME } from "../../../../test/fixtures/phone-gateway.ts";

const ADDRESS = OWN_ADDRESS ?? "127.0.0.1";
const DOMAIN = "gw.example.com";
const starts: [string, unknown][] = [
	["tailscale", { choice: "tailscale", url: `http://${TAILSCALE_NAME}:1` }],
	["nothing chosen", undefined],
	["home Wi-Fi", (port: number) => ({ choice: "lan", url: `http://${ADDRESS}:${port}` })],
];

for (const [before, access] of starts) {
	for (const host of [DOMAIN, null]) {
		const g = phoneGateway(access);
		const { key, cert } = proxyIdentity(g);
		const seen: unknown[] = [];
		const proxy = Bun.serve({ hostname: "127.0.0.1", port: 0, tls: { key, cert }, fetch: async (req) => {
			const { pathname, search } = new URL(req.url);
			const answer = await fetch(`http://${ADDRESS}:${g.plainPort}${pathname}${search}`, { headers: host === null ? {} : { host } }).catch((error: { code?: string }) => error.code ?? "failed");
			if (typeof answer === "string") { seen.push(answer); return new Response("bad gateway", { status: 502 }); }
			const text = await answer.text();
			seen.push([answer.status, text]);
			return new Response(text, { status: answer.status });
		} });
		try {
			await g.start({ NODE_TLS_REJECT_UNAUTHORIZED: "0" });
			const res = await fetch(`${g.web}/api/access`, { method: "POST", body: JSON.stringify({ choice: "domain", domain: `https://localhost:${proxy.port}` }), signal: AbortSignal.timeout(20_000) });
			const { error } = await res.json() as { error?: string };
			console.log(JSON.stringify({ before, hostThatTheProxyPasses: host ?? "the address of the computer", theProxyGot: seen, choosingTheDomain: [res.status, error ?? "saved"] }));
		} finally {
			await proxy.stop(true);
			await g.remove();
		}
	}
}
