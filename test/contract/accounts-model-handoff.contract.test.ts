// Web onboarding todo 14 (main decision, work command_seq 17, option A): a main and a work session opened before any account
// exists have no model (todo 1 fact 4: the engine picks a session's model only when the session is created). When the first
// usable account appears, the accounts service gives those sessions a model with the gateway's own zgw.set_model; a session
// that already has a model keeps it. No engine patch, no restart and no reopened main or work session.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";
import { AccountsService } from "../../src/accounts/service.ts";
import type { LoginOwner } from "../../src/accounts/types.ts";
import { OmoClient } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import {
	FAKE_AUTH_MODEL, FAKE_CODE, FAKE_KEY, FAKE_KEY_PROVIDER, FAKE_LOGIN_METHOD_PROMPT, FAKE_OAUTH_PROVIDER,
} from "../fixtures/fake-oauth-provider.ts";
import { type Harness, startHarness, within } from "./harness.ts";

const MAC: LoginOwner = { surface: "mac", deviceId: null };
const MANUAL = FAKE_LOGIN_METHOD_PROMPT.options[1].label;

let h: Harness;
let store: Store;
let gw: OmoClient;
let svc: AccountsService;
let main = "";
let work = "";
const opens: string[] = [];
const waiters: (() => void)[] = [];

function until(label: string, pred: () => boolean): Promise<void> {
	if (pred()) return Promise.resolve();
	return within(new Promise<void>((resolve) => {
		const check = () => {
			if (!pred()) return;
			waiters.splice(waiters.indexOf(check), 1);
			resolve();
		};
		waiters.push(check);
	}), label, 20_000);
}

const model = async (sessionId: string) => {
	const state = await h.omo.command<{ model?: { provider?: string; id?: string } }>("get_state", { sessionId });
	return `${state.model?.provider}/${state.model?.id}`;
};

async function turn(sessionId: string, label: string): Promise<{ refused: string | null; credentials: string[] }> {
	const from = h.events.length;
	const gate = h.fakeAuthRequests().length;
	const refused = await h.omo.command("prompt", { sessionId, message: label }).then(() => null, (error: Error) => error.message);
	if (refused !== null) return { refused, credentials: [] };
	await h.waitForEvent(`${label} idle`, (e) => e.type === "agent_idle" && e.sessionId === sessionId && h.events.indexOf(e) >= from, 60_000);
	const end = h.events.slice(from).find((e) => e.type === "agent_end" && e.sessionId === sessionId);
	const error = JSON.stringify(end ?? {}).match(/"errorMessage":"([^"]{0,200})/)?.[1] ?? null;
	return { refused: error, credentials: h.fakeAuthRequests().slice(gate).map((request) => request.credential) };
}

beforeAll(async () => {
	h = await startHarness({ fakeAuth: true, onEvent: (e) => { if (e.type === "session_opened") opens.push(String(e.sessionId)); } });
	store = new Store(join(h.home, "gateway-data"));
	const ready = Promise.withResolvers<void>();
	gw = new OmoClient(h.url, h.token, {
		onEvent: (e) => {
			svc?.onEvent(e);
			for (const waiter of [...waiters]) waiter();
		},
		onStatus: (status, detail) => { if (status === "ready") ready.resolve(); else if (detail) ready.reject(new Error(detail)); },
	}, crypto.randomUUID());
	gw.start();
	await within(ready.promise, "gateway-shaped link ready", 20_000);
	svc = new AccountsService({
		rpc: gw, dir: join(h.home, "run", "accounts"),
		settings: { get: (key) => store.getSetting(key), set: (key, value) => store.setSetting(key, value), delete: (key) => store.deleteSetting(key) },
		busy: async () => null, log: () => {}, sanitize: (text) => text,
		schedule: (ms, run) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); },
		savedModel: () => store.getSetting("omo.model"),
		onChange: () => { for (const waiter of [...waiters]) waiter(); },
	});
	await gw.resumeUi();
	main = (await h.omo.command<{ sessionId: string }>("open_session", {
		sessionPath: join(h.sessionDir, "main.jsonl"), cwd: h.workDir, kind: "interactive", context: { zgw_conv: "conv-main" },
	})).sessionId;
	// The open WorkRouter.ensure sends (src/work.ts), without a saved model: none exists before the first account.
	work = (await h.omo.command<{ sessionId: string }>("open_session", {
		sessionPath: join(h.sessionDir, "work-1.jsonl"), cwd: h.workDir, permissionPreset: "read-only", kind: "worker", promptSurface: "app",
		retain_on_disconnect: true, auto_title: false, context: { zgw_role: "work", zgw_work: "work-1", zgw_conv: "conv-main" },
	})).sessionId;
}, 180_000);

afterAll(async () => {
	gw?.stop();
	store?.close();
	await h?.stop();
}, 180_000);

test("the first account gives the open main and work sessions a model; their next turn answers without restart or open_session", async () => {
	expect(await model(main)).toBe("unknown/unknown");
	expect(await model(work)).toBe("unknown/unknown");
	await svc.startLogin(FAKE_OAUTH_PROVIDER, MAC);
	await until("select", () => svc.view(MAC)?.prompt?.method === "select");
	await svc.answer(MAC, svc.view(MAC)?.prompt?.dialogId ?? "", MANUAL);
	await until("paste", () => svc.view(MAC)?.prompt?.method === "input");
	await svc.answer(MAC, svc.view(MAC)?.prompt?.dialogId ?? "", FAKE_CODE);
	await until("done", () => svc.view(MAC)?.phase === "done");
	const opened = opens.length;
	const mainTurn = await turn(main, "first main turn after the first account");
	const workTurn = await turn(work, "first work turn after the first account");
	expect(mainTurn.refused).toBeNull();
	expect(workTurn.refused).toBeNull();
	expect(mainTurn.credentials.length).toBeGreaterThan(0);
	expect(mainTurn.credentials.every((label) => /^access-\d+$/.test(label))).toBe(true);
	expect(workTurn.credentials.every((label) => /^access-\d+$/.test(label))).toBe(true);
	expect(await model(main)).toBe(`${FAKE_OAUTH_PROVIDER}/${FAKE_AUTH_MODEL}`);
	expect(await model(work)).toBe(`${FAKE_OAUTH_PROVIDER}/${FAKE_AUTH_MODEL}`);
	expect(opens.slice(opened).filter((id) => id === main || id === work)).toEqual([]);
}, 120_000);

test("a later account leaves sessions that already have a model on it", async () => {
	await svc.setApiKey(MAC, FAKE_KEY_PROVIDER, FAKE_KEY);
	expect(await model(main)).toBe(`${FAKE_OAUTH_PROVIDER}/${FAKE_AUTH_MODEL}`);
	expect(await model(work)).toBe(`${FAKE_OAUTH_PROVIDER}/${FAKE_AUTH_MODEL}`);
	const mainTurn = await turn(main, "main turn after a second account");
	expect(mainTurn.refused).toBeNull();
	expect(mainTurn.credentials.length).toBeGreaterThan(0);
	expect(mainTurn.credentials.includes("key")).toBe(false);
}, 120_000);
