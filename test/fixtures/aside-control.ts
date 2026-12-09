import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SimTab } from "./aside-browser-sim.ts";
import type { SimHookCall, SimMutation } from "./aside-cli-fake.ts";

const REPO = new URL("../../", import.meta.url).pathname;

/**
 * Agent isolation todo 20: the fake official CLI (test/fixtures/aside-cli-fake.ts) runs the adapter's real scripts on a simulated browser
 * and is steered by this control server: the open tabs, the confirmed account (which a test can hold), browser changes at exact hook
 * points and steps of the scripted model, and every page-side effect (DOM reads, clicks and fills, navigations, opened and closed tabs).
 */
export interface AsideControl {
	readonly url: string;
	readonly events: { readonly dom: string[]; readonly actions: string[]; readonly navigations: string[]; readonly opened: string[]; readonly closed: string[] };
	account: string;
	/** When set, the next account request waits for it (then it is cleared). */
	holdAccount: (() => Promise<void>) | null;
	onHook: (call: SimHookCall) => SimMutation[];
	onStep: (tag: string, step: number) => void;
}

export function asideControl(tabs: Record<string, SimTab>, openPage: Pick<SimTab, "title" | "text" | "items">): { control: AsideControl; stop: () => Promise<void> } {
	const control: AsideControl = { url: "", events: { dom: [], actions: [], navigations: [], opened: [], closed: [] }, account: "u0", holdAccount: null,
		onHook: () => [], onStep: () => {} };
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const url = new URL(request.url);
		if (url.pathname === "/tabs") return Response.json({ tabs, openPage });
		if (url.pathname === "/account") {
			const hold = control.holdAccount;
			control.holdAccount = null;
			if (hold) await hold();
			return new Response(`* ${control.account}  fixture  signed in  profiles: Profile 0`);
		}
		if (url.pathname === "/hook") return Response.json(control.onHook(await request.json() as SimHookCall));
		if (url.pathname === "/step") {
			control.onStep(url.searchParams.get("tag") ?? "", Number(url.searchParams.get("k")));
			return new Response("ok");
		}
		if (url.pathname === "/events") {
			const delta = await request.json() as Record<keyof AsideControl["events"], string[]>;
			for (const key of Object.keys(control.events) as (keyof AsideControl["events"])[]) control.events[key].push(...delta[key]);
			return new Response("ok");
		}
		return new Response("not found", { status: 404 });
	} });
	(control as { url: string }).url = `http://127.0.0.1:${server.port}`;
	return { control, stop: () => server.stop(true) };
}

/** Puts the fake CLI where the adapter runs the official one (`<home>/.local/bin/aside`), steered by the control server at `control`. */
export function fakeAsideCli(bin: string, control: string): void {
	mkdirSync(bin, { recursive: true });
	writeFileSync(join(bin, "aside"), `#!/bin/sh\nZGW_FAKE_ASIDE_CONTROL=${control} exec "${process.execPath}" "${join(REPO, "test/fixtures/aside-cli-fake.ts")}" "$@"\n`);
	chmodSync(join(bin, "aside"), 0o755);
}
