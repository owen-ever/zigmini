// Bug 756: this test writes to the main conversation, so it never picks a gateway by itself.
const base = process.env.ZGW_URL;
if (!base) {
	console.error("usage: ZGW_URL=http://127.0.0.1:<port of a test gateway> bun test/e2e/smoke.ts");
	process.exit(2);
}
const voiceFile = process.env.ZGW_VOICE_FILE;
const TIMEOUT_MS = 30_000;

type GwEvent = { type: string; conv: string; data: Record<string, unknown> };

const ws = new WebSocket(`${base.replace(/^http/, "ws")}/ws`);
const received: GwEvent[] = [];
const waiters: { pred: (e: GwEvent) => boolean; resolve: (e: GwEvent) => void }[] = [];

ws.onmessage = (m) => {
	const e = JSON.parse(String(m.data)) as GwEvent;
	received.push(e);
	for (const w of [...waiters]) {
		if (w.pred(e)) {
			waiters.splice(waiters.indexOf(w), 1);
			w.resolve(e);
		}
	}
};

function waitFor(label: string, pred: (e: GwEvent) => boolean): Promise<GwEvent> {
	const hit = received.find(pred);
	if (hit) return Promise.resolve(hit);
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`timeout waiting for ${label}`)), TIMEOUT_MS);
		waiters.push({
			pred,
			resolve: (e) => {
				clearTimeout(timer);
				resolve(e);
			},
		});
	});
}

function send(obj: unknown): void {
	ws.send(JSON.stringify(obj));
}

const results: Record<string, unknown> = {};
try {
	await new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error("ws_connect_failed"));
	});
	send({ type: "hello", data: { client: "smoke", version: "0" } });
	const snap = await waitFor("state.snapshot", (e) => e.type === "state.snapshot");
	await waitFor("omo ready", (e) => (e.type === "state.snapshot" && e.data.omo === "ready") || (e.type === "omo.status" && e.data.status === "ready"));
	results.snapshotConversations = (snap.data.conversations as unknown[]).length;

	const mark = received.length;
	send({ type: "input.text", conv: "main", data: { text: "please write a note" } });
	const req = await waitFor("action.request", (e) => e.type === "action.request" && received.indexOf(e) >= mark);
	results.approval = { method: req.data.method, permission: req.data.permission, title: req.data.title, detail: req.data.detail };
	send({ type: "input.action", conv: "main", data: { actionId: req.data.actionId, value: "Allow once" } });
	await waitFor("action.resolved", (e) => e.type === "action.resolved" && e.data.actionId === req.data.actionId);
	const done = await waitFor("turn.completed", (e) => e.type === "turn.completed" && received.indexOf(e) > received.indexOf(req));
	const finals = received.filter((e) => e.type === "message.final").map((e) => e.data.text);
	results.turnStatus = done.data.status;
	results.finalText = finals.at(-1);
	results.deltas = received.filter((e) => e.type === "message.delta").length;

	if (voiceFile) {
		const form = new FormData();
		form.append("audio", Bun.file(voiceFile), "voice.webm");
		const vmark = received.length;
		const res = await fetch(`${base}/api/voice?conv=main`, { method: "POST", body: form });
		results.voice = await res.json();
		const user = await waitFor("voice message.user", (e) => e.type === "message.user" && received.indexOf(e) >= vmark);
		results.voiceTrust = user.data.trust;
		await waitFor("voice turn.completed", (e) => e.type === "turn.completed" && received.indexOf(e) > received.indexOf(user));
	}
	console.log(`SMOKE_OK ${JSON.stringify(results)}`);
	process.exit(0);
} catch (error) {
	console.log(`SMOKE_FAIL ${error instanceof Error ? error.message : String(error)} ${JSON.stringify(results)}`);
	console.log(received.map((e) => e.type).join(","));
	process.exit(1);
}

export {};
