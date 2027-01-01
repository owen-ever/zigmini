// Improvement 1061: a made-up OpenAI for the sign-in of ChatGPT. The engine has OpenAI's addresses fixed in its code, so this file is
// loaded into its process, and into the gateway's (BUN_OPTIONS=--preload), and answers there. No request leaves this computer.
// The code of a sign-in is `<person>~<plan>~<nonce>`: it signs in <person>@example.com, whose token names that plan (none when empty).
const OLDER_TOKEN_URL = "https://auth.openai.com/oauth/token";
const NEWER_TOKEN_URL = "https://auth.openai.com/api/accounts/oauth/token";
const DISCOVERY_URL = "https://auth.openai.com/.well-known/openid-configuration";
const KEYS_URL = "https://auth.openai.com/fake-keys";
const USAGE_URL = "https://chatgpt.com/backend-api/wham/usage";
const real = globalThis.fetch;
const part = (value: object | ArrayBuffer) => Buffer.from(value instanceof ArrayBuffer ? new Uint8Array(value) : JSON.stringify(value)).toString("base64url");

let pair: Promise<CryptoKeyPair> | undefined;
const keys = () => pair ??= crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]) as Promise<CryptoKeyPair>;

function olderToken(person: string, plan: string): string {
	const auth = { chatgpt_account_id: `workspace-${person}`, chatgpt_account_user_id: `${person}__workspace-${person}`, ...(plan === "" ? {} : { chatgpt_plan_type: plan }) };
	return ["fake", part({ jti: crypto.randomUUID(), "https://api.openai.com/auth": auth, "https://api.openai.com/profile": { email: `${person}@example.com`, email_verified: true } }), "fake"].join(".");
}

/** The newer way's answer: its token names neither the plan nor the person, and the ID token is signed, because the engine checks it. */
async function newerAnswer(person: string, nonce: string, clientId: string): Promise<object> {
	const head = `${part({ alg: "RS256", kid: "fake" })}.${part({ iss: "https://auth.openai.com", aud: clientId, sub: `subject-${person}`, email: `${person}@example.com`, nonce, exp: Math.floor(Date.now() / 1000) + 3_600 })}`;
	const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", (await keys()).privateKey, new TextEncoder().encode(head));
	return {
		access_token: `fake-newer-${crypto.randomUUID()}`, refresh_token: `fake-refresh-${person}`, id_token: `${head}.${part(signature)}`, token_type: "Bearer", expires_in: 3_600,
		scope: "chatgpt.tokens.use.direct email offline_access openid profile resource.invoke",
	};
}

globalThis.fetch = Object.assign(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
	const url = new URL(input instanceof Request ? input.url : String(input));
	if (["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !url.protocol.startsWith("http")) return real(input, init);
	// ChatGPT tells the usage to a token of the older way and refuses one of the newer way (bug 763).
	if (url.href === USAGE_URL) {
		if (!new Headers(init?.headers).get("authorization")?.startsWith("Bearer fake.")) return new Response(null, { status: 401 });
		return Response.json({ rate_limit: { primary_window: { used_percent: 29, limit_window_seconds: 604_800, reset_at: Math.floor(Date.now() / 1000) + 200_000 } } });
	}
	if (url.href === DISCOVERY_URL) return Response.json({ jwks_uri: KEYS_URL });
	if (url.href === KEYS_URL) return Response.json({ keys: [{ ...await crypto.subtle.exportKey("jwk", (await keys()).publicKey), kid: "fake" }] });
	const form = url.href === OLDER_TOKEN_URL || url.href === NEWER_TOKEN_URL ? new URLSearchParams(String(init?.body)) : null;
	if (form?.get("grant_type") !== "authorization_code") return new Response("not in this test", { status: 404 });
	const [person = "", plan = "", nonce = ""] = form.get("code")!.split("~");
	if (url.href === NEWER_TOKEN_URL) return Response.json(await newerAnswer(person, nonce, form.get("client_id")!));
	return Response.json({ access_token: olderToken(person, plan), refresh_token: `fake-refresh-${person}`, expires_in: 3_600 });
}, real);
