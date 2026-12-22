// Bug 678 reproduction (work 3ce20281): the Claude account pool of the engine keeps a usage-limit block until its reset
// after the operator buys extra usage, and refuses the next turn locally ("No request was sent").
// Runs the engine's own modules with fake accounts, a fake usage reading and a fixed clock. No network, no real account.
// Usage: ENGINE=<engine package dir> bun repro-engine-pool.ts
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const engine = process.env.ENGINE;
if (!engine) throw new Error("set ENGINE to the engine package dir (the folder that holds node_modules)");
const dist = join(engine, "node_modules/@code-yeongyu/senpi/dist/core");
const sub = join(dist, "extensions/builtin/anthropic-subscription");
const { claudeWindowsFromUsage } = await import(join(dist, "subscription-limits/usage-endpoints.js"));
const { subscriptionLimits } = await import(join(dist, "subscription-limits/limit-store.js"));
const { usageShowsCapacity } = await import(join(dist, "subscription-limits/usage-capacity.js"));
const { selectAccount, isLimitLiftedEarly, AllAccountsBlockedError } = await import(join(sub, "affinity.js"));
const { unverifiedLimitBlock } = await import(join(sub, "limit-recheck.js"));
const { runFailover } = await import(join(sub, "failover.js"));
const { UsagePoller } = await import(join(dist, "subscription-limits/usage-poller.js"));

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-21T16:20:00.000Z");
const PROVIDER = "anthropic-subscription";

/** One Claude account held by a confirmed usage limit ("You've hit your limit") stored 3 hours ago, until its reset. */
function held(name: string) {
	return { name, source: "login", store: "claude-cli", dirId: `${name}-dir`, blockReason: "rate_limit", blockedAt: NOW - 3 * HOUR, blockedUntil: NOW + 9 * HOUR };
}

/** A usage-endpoint body after the operator bought extra usage: the 5-hour window is spent, extra usage can cover sends. */
function usageBody(fiveHourPercent: number) {
	return {
		five_hour: { utilization: fiveHourPercent, resets_at: new Date(NOW + 9 * HOUR).toISOString() },
		seven_day: { utilization: 61, resets_at: new Date(NOW + 80 * HOUR).toISOString() },
		extra_usage: { is_enabled: true, monthly_limit: 5000, used_credits: 0, utilization: 0 },
	};
}

/** Runs the pool once the way the lane does; counts the requests that reach Claude (runAttempt). */
async function turn(account: ReturnType<typeof held>, rechecked: Set<string> | undefined) {
	let requests = 0;
	let refusal = "";
	try {
		const stream = runFailover({
			accounts: [account],
			sessionKey: "repro-session",
			providerId: PROVIDER,
			now: () => NOW,
			persistBlocks: false,
			recheckedAccounts: rechecked,
			selectFn: (accounts: unknown[]) => selectAccount(accounts, { now: NOW, affinityKey: "repro-session" }),
			classify: () => ({ kind: "other", retryable: false }),
			runAttempt: async () => {
				requests += 1;
				return (async function* () { yield { type: "done" }; })();
			},
		});
		for await (const _event of stream) { /* drain */ }
	} catch (error) {
		refusal = error instanceof AllAccountsBlockedError ? "AllAccountsBlockedError (pool refused locally)" : String(error);
	}
	return { requests, refusal };
}

const report: Record<string, unknown> = {};

// Case 1: a reading newer than the block, stored as windows only (what the engine before bug 678's patch keeps of a body).
{
	const account = held("acct-a");
	const windows = claudeWindowsFromUsage(usageBody(100));
	subscriptionLimits.report(PROVIDER, account.name, { windows, reportedAt: new Date(NOW - 60_000) });
	const limits = subscriptionLimits.snapshot().find((entry: { account: string }) => entry.account === account.name);
	report.case1_windows_only_reading = {
		parsedWindowIds: windows.map((window: { id: string }) => window.id),
		parsedKeepsExtraUsage: JSON.stringify(windows).includes("extra"),
		usageShowsCapacity: usageShowsCapacity(limits, account.blockedAt, NOW),
		isLimitLiftedEarly: isLimitLiftedEarly(account, NOW),
		unverifiedLimitBlock: unverifiedLimitBlock(account, NOW),
		gatewayTurn: await turn(account, undefined),
		personTurn: await turn(account, new Set()),
	};
}

// Case 2 (control): the same reading, but the 5-hour window shows room again. The engine lifts the block by itself.
{
	const account = held("acct-b");
	subscriptionLimits.report(PROVIDER, account.name, { windows: claudeWindowsFromUsage(usageBody(40)), reportedAt: new Date(NOW - 60_000) });
	report.case2_window_shows_room = {
		isLimitLiftedEarly: isLimitLiftedEarly(account, NOW),
		gatewayTurn: await turn(account, undefined),
		personTurn: await turn(account, new Set()),
	};
}

// Case 3: no usage reading newer than the block (a failed poll). A person's turn gets one recheck; a gateway turn does not.
{
	const account = held("acct-c");
	report.case3_no_newer_reading = {
		unverifiedLimitBlock: unverifiedLimitBlock(account, NOW),
		gatewayTurn: await turn(account, undefined),
		personTurn: await turn(account, new Set()),
	};
}

// Case 4: the engine's own poller reads the account before the purchase (extra usage off) and after it (on); the block was
// stored between the two. Before bug 678's patch nothing lifts the block; with it the next turn sends one request.
{
	const account = held("acct-d");
	const dir = mkdtempSync(join(tmpdir(), "zgw-678-repro-"));
	const clock = { now: NOW - 4 * HOUR };
	const answers = [
		{ ...usageBody(100), extra_usage: { is_enabled: false, monthly_limit: 5000, used_credits: 5000, utilization: 100 } },
		usageBody(100),
	];
	const poller = new UsagePoller({
		store: subscriptionLimits, cachePath: join(dir, "subscription-usage.json"), now: () => clock.now,
		listAccounts: async () => [{ provider: PROVIDER, account: account.name, access: async () => ({ access: "fake-token" }) }],
		fetch: async () => answers.shift(),
	});
	try {
		await poller.pollOnce();
		clock.now = NOW - 60_000;
		await poller.pollOnce();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
	const limits = subscriptionLimits.snapshot().find((entry: { account: string }) => entry.account === account.name);
	report.case4_poll_after_charge = {
		storedExtraUsage: limits?.extraUsage ?? null,
		isLimitLiftedEarly: isLimitLiftedEarly(account, NOW),
		gatewayTurn: await turn(account, undefined),
		personTurn: await turn(account, new Set()),
	};
}

console.log(JSON.stringify(report, null, 2));
