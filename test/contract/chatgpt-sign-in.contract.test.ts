// Improvement 1061 on the real gateway and the pinned engine: a ChatGPT sign-in goes the older way without a question, from the web page
// and from a phone; a Free or Go account is offered the newer way; and an account of the newer way changes over when its owner signs in
// again. OpenAI is made up; nothing leaves this computer.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { CHATGPT, type ChatgptWorld, type Login, newerAccount, newerWay, startChatgptWorld } from "./chatgpt-sign-in.harness.ts";

let world: ChatgptWorld;
const shape = async () => (await world.mac.accounts()).map(({ name, route, pinned, signedOut }) => [name, route, pinned, signedOut === true]);
const offered = async () => (await world.mac.accounts()).filter(({ oneMoreSignIn }) => oneMoreSignIn === true).map(({ name }) => name);

/** The browser on this computer comes back to the engine by itself. */
async function approve(view: Login, person: string, plan?: string): Promise<void> {
	expect((await fetch(world.approved(view, person, plan).replace("localhost", "127.0.0.1"))).status).toBe(200);
	expect(await world.mac.ended()).toMatchObject({ phase: "done" });
}

/** A gateway and an engine that find `auth` when they start: the engine doesn't see a change of its file by somebody else. */
async function startWith(auth: object): Promise<void> {
	await world.stop();
	world = await startChatgptWorld(auth);
}

async function removeAll(): Promise<void> {
	for (const { name } of await world.mac.accounts()) expect((await world.mac.call("POST", "/remove", { provider: CHATGPT, name })).status).toBe(200);
}

beforeAll(async () => { world = await startChatgptWorld({ ...newerAccount("mina"), pinned: "default" }); }, 180_000);
afterAll(async () => { await world?.stop(); }, 120_000);

test("1061: a cancelled sign-in again leaves the newer-way account as it was", async () => {
	expect(await shape()).toEqual([["default", "siwc", true, false]]);
	expect(await world.usage()).toMatchObject([{ name: "default", state: "not_shared", signInAgain: true }]);
	const before = world.stored();
	const view = await world.mac.press("default");
	expect(new URL(view.url!).searchParams.get("redirect_uri")).toBe(`http://localhost:${world.callbackPort}/auth/callback`);
	expect((await world.mac.call("POST", "/login/cancel")).status).toBe(200);
	expect(await world.mac.ended()).toMatchObject({ phase: "failed", error: "cancelled" });
	expect(world.stored()).toEqual(before!);
	expect(world.mac.views.filter(({ prompt }) => prompt?.method === "select")).toEqual([]);
}, 90_000);

test("1061: the newer way can't be picked by hand over the routes, and the running sign-in goes on", async () => {
	const view = await world.mac.press("default");
	for (const value of ["Continue with ChatGPT", "siwc"]) {
		const refused = await world.mac.call("POST", "/login/answer", { dialogId: view.prompt!.dialogId, value });
		expect([refused.status, refused.body.error]).toEqual([409, "sign_in_way_off"]);
		expect(refused.body.message).toContain("ChatGPT");
	}
	// Another person's browser: both accounts stay.
	await approve(view, "joon", "plus");
	expect(await shape()).toEqual([["default", "siwc", true, false], ["login-2", "legacy", false, false]]);
}, 90_000);

test("1061: the same person's sign-in again takes the place and the pin of the newer-way account", async () => {
	await approve(await world.mac.press("default"), "mina", "plus");
	expect(await shape()).toEqual([["login-2", "legacy", false, false], ["login-3", "legacy", true, false]]);
	expect(JSON.stringify(world.stored())).not.toContain("siwc");
	expect((await world.usage()).map(({ name, state, windows }) => [name, state, windows.map(({ usedPercent }) => usedPercent)])).toEqual([["login-2", "ok", [29]], ["login-3", "ok", [29]]]);
	expect(world.gatewayLog()).toContain('"action":"replace","outcome":"ok"');
	expect(world.gatewayLog()).not.toMatch(/@example\.com|fake-refresh|fake-newer/);
}, 90_000);

for (const [plan, offers] of [["free", true], ["go", true], ["plus", false], ["pro", false], ["some_new_plan", false], ["", false]] as const) {
	test(`1061: the plan ${plan === "" ? "that the token doesn't name" : plan} is ${offers ? "offered one more sign-in, which goes the newer way" : "not offered another sign-in"}, on the computer and on a phone`, async () => {
		for (const surface of ["mac", "phone"] as const) {
			await removeAll();
			const caller = world[surface];
			caller.views.length = 0;
			/** A phone's browser stops at an address that doesn't load there; its owner pastes it. */
			const finish = async (view: Login) => {
				if (surface === "mac") return approve(view, "sora", plan);
				expect((await caller.call("POST", "/login/answer", { dialogId: view.prompt!.dialogId, value: world.approved(view, "sora", plan) })).status).toBe(200);
				expect(await caller.ended()).toMatchObject({ phase: "done" });
			};
			const first = await caller.press();
			expect(newerWay(first)).toBe(false);
			await finish(first);
			expect([await shape(), await offered()]).toEqual([[["default", "legacy", false, false]], offers ? ["default"] : []]);
			if (!offers) {
				const refused = await caller.call("POST", "/login", { provider: CHATGPT, slotId: "default", oneMore: true });
				expect([refused.status, refused.body.error]).toEqual([409, "sign_in_way_off"]);
				continue;
			}
			// A cancelled one leaves the account and the offer.
			expect(newerWay(await caller.press("default", true))).toBe(true);
			expect((await caller.call("POST", "/login/cancel")).status).toBe(200);
			expect(await caller.ended()).toMatchObject({ phase: "failed", error: "cancelled" });
			expect([await shape(), await offered()]).toEqual([[["default", "legacy", false, false]], ["default"]]);
			await finish(await caller.press("default", true));
			expect([await shape(), await offered()]).toEqual([[["login-2", "siwc", false, false]], []]);
			expect(await world.usage()).toEqual([expect.objectContaining({ name: "login-2", state: "not_shared" })]);
			expect((await world.usage())[0]!.signInAgain).toBeUndefined();
			expect(caller.views.filter(({ prompt }) => prompt?.method === "select")).toEqual([]);
			// Its next sign-in again goes the newer way at once, in the same place.
			const again = await caller.press("login-2");
			expect(newerWay(again)).toBe(true);
			await finish(again);
			expect([await shape(), await offered()]).toEqual([[["login-2", "siwc", false, false]], []]);
		}
	}, 180_000);
}

test("1061: a signed-out newer-way account alone in the file leaves nothing of itself in the new sign-in", async () => {
	await startWith({ ...newerAccount("mina"), access: "", refresh: "", expires: 0, signedOut: true });
	// The page lists no account of a provider without a usable sign-in, so its owner presses Sign in; the engine still has the old one.
	expect(await shape()).toEqual([]);
	expect(world.stored()).toMatchObject({ route: "siwc", signedOut: true });
	await approve(await world.mac.press(), "mina", "plus");
	expect(await shape()).toEqual([["default", "legacy", false, false]]);
	expect(JSON.stringify(world.stored())).not.toMatch(/siwc|fake-client|signedOut/);
}, 240_000);

test("1061: an older newer-way account of the Free plan stays, and is offered one more sign-in once its plan is known", async () => {
	await startWith({ ...newerAccount("yuna"), pinned: "default" });
	const first = await world.mac.press("default");
	expect(newerWay(first)).toBe(false);
	await approve(first, "yuna", "free");
	expect([await shape(), await offered()]).toEqual([[["default", "siwc", true, false]], ["default"]]);
	const second = await world.mac.press("default", true);
	expect(newerWay(second)).toBe(true);
	await approve(second, "yuna");
	expect([await shape(), await offered()]).toEqual([[["default", "siwc", true, false]], []]);
	expect((await world.usage())[0]!.signInAgain).toBeUndefined();
}, 240_000);
