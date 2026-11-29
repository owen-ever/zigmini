import { strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope, ReplyNotification } from "../../src/protocol.ts";
import { within } from "../contract/question-notifications.harness.ts";
import { startSessionRpc } from "./agent-session.ts";
import { removeOwnedTemp } from "./owned-temp.ts";

export interface Modules {
	readonly hub: typeof import("../../src/hub.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly files: typeof import("../../src/agent/files.ts");
	readonly api: typeof import("../../src/agent/api.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly notifications: typeof import("../../src/reply-notifications.ts");
	readonly transcript: typeof import("../../src/transcript.ts");
}

type StoreConstructor = Modules["store"]["Store"];
const initialDatabases = new WeakMap<StoreConstructor, Buffer>();

function openStore(Store: StoreConstructor, data: string): InstanceType<StoreConstructor> {
	let image = initialDatabases.get(Store);
	if (image === undefined) {
		const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-session-template-")));
		try {
			const initial = new Store(join(home, "data"));
			const snapshot = join(home, "initial.sqlite");
			try {
				initial.snapshotTo(snapshot);
			} finally {
				initial.close();
			}
			image = readFileSync(snapshot);
			initialDatabases.set(Store, image);
		} finally {
			removeOwnedTemp(home);
		}
	}
	// Key by the loaded Store constructor so a copied mutation tree never uses another tree's schema.
	mkdirSync(data, { mode: 0o700 });
	writeFileSync(join(data, "gateway.sqlite"), image, { mode: 0o600, flag: "wx" });
	return new Store(data);
}

export async function fixture(m: Modules, run: (t: {
	readonly home: string; readonly hub: InstanceType<Modules["hub"]["Hub"]>;
	readonly store: InstanceType<Modules["store"]["Store"]>; readonly files: InstanceType<Modules["files"]["AgentFileStore"]>;
	readonly rpc: ReturnType<typeof startSessionRpc>; readonly events: Envelope[];
	readonly api: InstanceType<Modules["api"]["AgentApi"]>;
	readonly replies: InstanceType<Modules["notifications"]["ReplyNotifications"]>; readonly sent: ReplyNotification[];
}) => Promise<void>): Promise<void> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-session-")));
	try {
		const store = openStore(m.store.Store, join(home, "data"));
		using storeOwner = { [Symbol.dispose]: () => store.close() };
		const files = new m.files.AgentFileStore({ ZIGMINI_HOME: home });
		const rpc = startSessionRpc();
		using rpcOwner = { [Symbol.dispose]: () => rpc.stop() };
		const events: Envelope[] = [];
		const sent: ReplyNotification[] = [];
		const replies = new m.notifications.ReplyNotifications<object>(store, (_peer, reply) => sent.push(reply));
		replies.connectDevice({}, "fixture-phone");
		const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
			{ cwd: join(home, "work"), sessionDir: join(home, "sessions"), permissionPreset: "read-only", sttLanguage: "ko",
				agents: files, replies, transcript: new m.transcript.TranscriptLog(join(home, "transcripts"), "UTC") }, event => events.push(event));
		const ready = Promise.withResolvers<void>();
		const client = new m.client.OmoClient(rpc.url, "fixture", {
			onEvent: event => hub.onEvent(event),
			onStatus(status) {
				if (status === "ready") void hub.onOmoStatus(status).then(() => ready.resolve(), ready.reject);
			},
		});
		hub.attachOmo(client);
		try {
			client.start();
			await within(ready.promise, "agent RPC ready");
			await run({ home, store, files, rpc, hub, events, replies, sent, api: new m.api.AgentApi(files, store, hub) });
		} finally {
			client.stop();
			await hub.onOmoStatus("disconnected");
		}
	} finally {
		// Bug 469: clean up now rather than relying on a caller-owned temp root.
		removeOwnedTemp(home);
	}
	strictEqual(existsSync(home), false);
}
