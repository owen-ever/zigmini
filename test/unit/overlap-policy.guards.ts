import { expect } from "bun:test";
import type { Guard } from "../fixtures/mutation.ts";
import type { ResourceSample, OverlapState } from "../../src/runtime/overlap-policy.ts";

export interface Modules {
	readonly policy: typeof import("../../src/runtime/overlap-policy.ts");
	readonly resource: typeof import("../../src/runtime/resource-sample.ts");
}

const G = 1024 ** 3;
const H = 3_600_000;
export const SAMPLE: ResourceSample = {
	pressureLevel: 1, availableBytes: 6 * G, memBytes: 20 * G,
	swapUsedBytes: 4 * G, activeTreeRss: 4 * G, newTreeRss: null,
};

function start(policy: Modules["policy"], sample: ResourceSample = SAMPLE, now = 0): OverlapState {
	const initial = policy.initialOverlap(sample, now);
	if (!initial.allowed) throw new Error("fixture_refused");
	return initial.state;
}

function three(policy: Modules["policy"], state: OverlapState, sample: ResourceSample, now = 180_000) {
	let current = state;
	for (const time of [now - 120_000, now - 60_000]) current = policy.observe(current, sample, time).state;
	return policy.observe(current, sample, now);
}

export const POLICY_GUARDS: readonly Guard<Modules>[] = [
	{ name: "exports exact configured thresholds", run: ({ policy: p }) => {
		expect([p.GIB, p.NORMAL_PRESSURE, p.CRITICAL_PRESSURE, p.MIN_AVAILABLE_BYTES, p.MAX_TREE_MEMORY_RATIO,
			p.MAX_SWAP_GROWTH_BYTES, p.SAMPLE_INTERVAL_MS, p.VIOLATION_SAMPLES, p.SHORT_OVERLAP_MS,
			p.LONG_OVERLAP_MS, p.RESOURCE_GRACE_MS, p.CRITICAL_GRACE_MS])
			.toEqual([G, 1, 4, 2 * G, 0.6, G, 60_000, 3, H, 6 * H, 900_000, 300_000]);
	} },
	{ name: "allows six hours at available equality", run: ({ policy: p }) => {
		expect(p.initialOverlap(SAMPLE, 1234)).toEqual({ allowed: true, reason: "sufficient_resources", state: {
			start: 1234, deadline: 1234 + 6 * H, initialSwapUsedBytes: 4 * G, resourceViolations: 0, criticalViolations: 0,
		} });
	} },
	{ name: "allows six hours above available equality", run: ({ policy: p }) => {
		expect(start(p, { ...SAMPLE, availableBytes: 6 * G + 1 }).deadline).toBe(6 * H);
	} },
	{ name: "limits to one hour below tree reserve", run: ({ policy: p }) => {
		const result = p.initialOverlap({ ...SAMPLE, availableBytes: 6 * G - 1 }, 456);
		expect(result.allowed && [result.reason, result.state.deadline]).toEqual(["limited_resources", H + 456]);
	} },
	{ name: "limits warning pressure to one hour", run: ({ policy: p }) => {
		expect(start(p, { ...SAMPLE, pressureLevel: 2 }).deadline).toBe(H);
	} },
	{ name: "refuses critical even with ample memory", run: ({ policy: p }) => {
		expect(p.initialOverlap({ ...SAMPLE, pressureLevel: 4 }, 0)).toEqual({ allowed: false, reason: "critical_pressure" });
	} },
	{ name: "refuses less than two GiB", run: ({ policy: p }) => {
		expect(p.initialOverlap({ ...SAMPLE, availableBytes: 2 * G - 1 }, 0)).toEqual({ allowed: false, reason: "insufficient_available_memory" });
	} },
	{ name: "accepts exactly two GiB", run: ({ policy: p }) => {
		expect(start(p, { ...SAMPLE, availableBytes: 2 * G }).deadline).toBe(H);
	} },
	{ name: "two violations leave deadline unchanged", run: ({ policy: p }) => {
		const bad = { ...SAMPLE, pressureLevel: 2 };
		const first = p.observe(start(p), bad, 60_000);
		const second = p.observe(first.state, bad, 120_000);
		expect([first.reason, second.reason, second.state.deadline, second.state.resourceViolations]).toEqual([null, null, 6 * H, 2]);
	} },
	{ name: "third warning uses start plus hour floor", run: ({ policy: p }) => {
		const result = three(p, start(p, SAMPLE, 10_000), { ...SAMPLE, pressureLevel: 2 }, 190_000);
		expect([result.state.deadline, result.reason]).toEqual([H + 10_000, "resource_limits"]);
	} },
	{ name: "late violation uses now plus fifteen minutes", run: ({ policy: p }) => {
		const result = three(p, start(p), { ...SAMPLE, pressureLevel: 2 }, 2 * H);
		expect([result.state.deadline, result.reason]).toEqual([2 * H + 900_000, "resource_limits"]);
	} },
	{ name: "tree RSS strictly above sixty percent violates", run: ({ policy: p }) => {
		const result = three(p, start(p), { ...SAMPLE, newTreeRss: 8 * G + 1 });
		expect([result.state.deadline, result.reason]).toEqual([H, "resource_limits"]);
	} },
	{ name: "tree RSS equality and swap equality are good", run: ({ policy: p }) => {
		const result = three(p, start(p), { ...SAMPLE, newTreeRss: 8 * G, swapUsedBytes: 5 * G });
		expect([result.state.deadline, result.state.resourceViolations, result.reason]).toEqual([6 * H, 0, null]);
	} },
	{ name: "null new tree RSS contributes zero", run: ({ policy: p }) => {
		const sample = { ...SAMPLE, activeTreeRss: 12 * G, newTreeRss: null };
		const result = three(p, start(p), sample);
		expect([result.state.resourceViolations, result.reason]).toEqual([0, null]);
	} },
	{ name: "swap strictly above one GiB growth violates", run: ({ policy: p }) => {
		const result = three(p, start(p), { ...SAMPLE, swapUsedBytes: 5 * G + 1 });
		expect([result.state.deadline, result.reason]).toEqual([H, "resource_limits"]);
	} },
	{ name: "swap reduction does not violate", run: ({ policy: p }) => {
		expect(three(p, start(p), { ...SAMPLE, swapUsedBytes: 0 }).state.resourceViolations).toBe(0);
	} },
	{ name: "good observation resets both consecutive counters", run: ({ policy: p }) => {
		const bad = { ...SAMPLE, pressureLevel: 4 };
		const first = p.observe(start(p), bad, 60_000).state;
		const second = p.observe(first, bad, 120_000).state;
		const reset = p.observe(second, SAMPLE, 180_000);
		const next = p.observe(reset.state, bad, 240_000);
		expect([reset.state.resourceViolations, reset.state.criticalViolations, next.state.deadline, next.reason]).toEqual([0, 0, 6 * H, null]);
	} },
	{ name: "third critical overrides hour floor with five minutes", run: ({ policy: p }) => {
		const result = three(p, start(p), { ...SAMPLE, pressureLevel: 4 });
		expect([result.state.deadline, result.reason, result.state.criticalViolations]).toEqual([480_000, "critical_pressure", 3]);
	} },
	{ name: "critical streak resets independently of other violations", run: ({ policy: p }) => {
		const critical = { ...SAMPLE, pressureLevel: 4 };
		let state = p.observe(start(p), critical, 60_000).state;
		state = p.observe(state, critical, 120_000).state;
		state = p.observe(state, { ...SAMPLE, pressureLevel: 2 }, 180_000).state;
		const result = p.observe(state, critical, 240_000);
		expect([result.state.deadline, result.state.criticalViolations, result.state.resourceViolations, result.reason]).toEqual([H, 1, 4, null]);
	} },
	{ name: "mixed rule violations still count consecutive bad samples", run: ({ policy: p }) => {
		let state = p.observe(start(p), { ...SAMPLE, pressureLevel: 2 }, 60_000).state;
		state = p.observe(state, { ...SAMPLE, newTreeRss: 9 * G }, 120_000).state;
		const result = p.observe(state, { ...SAMPLE, swapUsedBytes: 6 * G }, 180_000);
		expect([result.state.deadline, result.reason]).toEqual([H, "resource_limits"]);
	} },
	{ name: "deadlines never extend or repeat notifications", run: ({ policy: p }) => {
		const bad = { ...SAMPLE, pressureLevel: 4 };
		const shortened = three(p, start(p), bad);
		const repeated = p.observe(shortened.state, bad, 240_000);
		const recovered = p.observe(repeated.state, SAMPLE, 300_000);
		const limited = three(p, start(p, { ...SAMPLE, pressureLevel: 2 }), { ...SAMPLE, pressureLevel: 2 }, 2 * H);
		expect([repeated.state.deadline, recovered.state.deadline, repeated.reason, recovered.reason, limited.state.deadline, limited.reason])
			.toEqual([480_000, 480_000, null, null, H, null]);
	} },
];

// Captured on this Mac, 2026-10-18, using vm_stat, sysctl vm.swapusage and ps -axo pid,ppid,rss.
export const VM_OUTPUT = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                    13507.
Pages active:                                 412623.
Pages inactive:                               411222.
Pages speculative:                               156.
Pages throttled:                                   0.
Pages wired down:                             279533.
Pages purgeable:                               13304.
"Translation faults":                    17401229867.
Pages copy-on-write:                      1483512431.
Pages zero filled:                       20784115294.
Pages reactivated:                        1341290576.
Pages purged:                              127952062.
File-backed pages:                            167864.
Anonymous pages:                              656137.
Pages stored in compressor:                   791575.
Pages occupied by compressor:                 412898.
Decompressions:                           1132675684.
Compressions:                             1303734434.
Pageins:                                   625317045.
Pageouts:                                     322710.
Swapins:                                     9512035.
Swapouts:                                   13155231.
`;
export const SWAP_OUTPUT = "vm.swapusage: total = 5120.00M  used = 4533.44M  free = 586.56M  (encrypted)\n";
export const PS_OUTPUT = `  PID  PPID    RSS
    1     0  16880
  523     1  15616
  526     1   6832
  528     1   7680
  529     1   3584
  532     1   5440
  536     1   4672
`;

const HOST_OS = {
	availableParallelism: () => 14,
	cpus: () => [{ times: { user: 100, nice: 1, sys: 40, idle: 800, irq: 2 } }, { times: { user: 300, nice: 0, sys: 60, idle: 200, irq: 0 } }],
	loadavg: () => { throw new Error("os_loadavg_used"); },
	freemem: () => { throw new Error("os_freemem_used"); },
};
const HOST_STATFS = (_path: string) => ({ bavail: 19653696, blocks: 120699413, bsize: 4096 });

const DRIVES = "/usr/sbin/ioreg -r -c IOBlockStorageDevice -d 2 -l -w 0";
/** An empty card reader, the drive of the Mac and a disk image, as ioreg lists them (other properties left out). */
const DRIVES_OUTPUT = `+-o AppleSDXCBlockStorageDevice  <class AppleSDXCBlockStorageDevice, id 0x100000bd6, registered, matched, active, busy 0 (0 ms), retain 10>
  |   "Protocol Characteristics" = {"Physical Interconnect"="Secure Digital","Physical Interconnect Location"="Internal"}
  +-o IOBlockStorageDriver  <class IOBlockStorageDriver, id 0x100000bd8, registered, matched, active, busy 0 (0 ms), retain 6>
        "Statistics" = {"Operations (Write)"=0,"Bytes (Read)"=0,"Bytes (Write)"=512,"Operations (Read)"=0}

+-o NS_01@1  <class IOEmbeddedNVMeBlockDevice, id 0x1000009e4, registered, matched, active, busy 0 (909 ms), retain 8>
  |   "Protocol Characteristics" = {"Physical Interconnect"="Apple Fabric","Physical Interconnect Location"="Internal"}
  +-o IOBlockStorageDriver  <class IOBlockStorageDriver, id 0x1000009e6, registered, matched, active, busy 0 (909 ms), retain 8>
        "Statistics" = {"Operations (Write)"=3808517467,"Bytes (Read)"=36295577513984,"Bytes (Write)"=41400614612992,"Operations (Read)"=2307038443}

+-o IODiskImageBlockStorageDeviceOutKernel  <class IODiskImageBlockStorageDeviceOutKernel, id 0x10062e34f, registered, matched, active, busy 0 (14 ms), retain 6>
  |   "Protocol Characteristics" = {"Physical Interconnect"="Virtual Interface","Physical Interconnect Location"="File"}
  +-o IOBlockStorageDriver  <class IOBlockStorageDriver, id 0x10062e350, registered, matched, active, busy 0 (13 ms), retain 8>
        "Statistics" = {"Operations (Write)"=12,"Bytes (Read)"=4096,"Bytes (Write)"=8192,"Operations (Read)"=1}
`;

/** Injected runner: replies per command, or fails when a reply is null. */
function hostRun(calls: string[], overrides: Readonly<Record<string, string | null>> = {}) {
	const replies: Record<string, string | null> = {
		"/usr/sbin/sysctl -n hw.memsize": "25769803776\n",
		"/usr/sbin/sysctl -n kern.memorystatus_vm_pressure_level": "1\n", "/usr/bin/vm_stat": VM_OUTPUT,
		"/usr/sbin/sysctl vm.swapusage": SWAP_OUTPUT.replace("4533.44M", "4201.69M"), [DRIVES]: DRIVES_OUTPUT, ...overrides,
	};
	return async (args: readonly string[]) => {
		const command = args.join(" ");
		calls.push(command);
		const reply = replies[command];
		if (reply === undefined || reply === null) throw new Error(`probe_failed:${command}`);
		return reply;
	};
}

export const RESOURCE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "parses captured sysctl numbers and whitespace", run: ({ resource: r }) => {
		expect([r.parseSysctlNumber("1\n"), r.parseSysctlNumber("25769803776\n")]).toEqual([1, 24 * G]);
	} },
	{ name: "parses captured available pages with advertised page size", run: ({ resource: r }) => {
		expect(r.parseAvailableBytes(VM_OUTPUT)).toBe(438189 * 16384);
		expect(r.parseAvailableBytes(VM_OUTPUT.replace("16384", "4096"))).toBe(438189 * 4096);
	} },
	{ name: "parses swap used rather than total in every macOS unit", run: ({ resource: r }) => {
		expect(r.parseSwapUsedBytes(SWAP_OUTPUT)).toBe(4533.44 * 1024 ** 2);
		for (const [unit, exponent] of [["K", 1], ["M", 2], ["G", 3], ["T", 4]] as const) {
			expect(r.parseSwapUsedBytes(`vm.swapusage: total = 99${unit} used = 1.5${unit} free = 97.5${unit}`)).toBe(1.5 * 1024 ** exponent);
		}
		expect(r.parseSwapUsedBytes("used = 0.00M")).toBe(0);
	} },
	{ name: "parses captured ps and converts KiB to bytes", run: ({ resource: r }) => {
		expect(r.parseProcessRss(PS_OUTPUT)).toEqual([
			{ pid: 1, ppid: 0, rssBytes: 16880 * 1024 }, { pid: 523, ppid: 1, rssBytes: 15616 * 1024 },
			{ pid: 526, ppid: 1, rssBytes: 6832 * 1024 }, { pid: 528, ppid: 1, rssBytes: 7680 * 1024 },
			{ pid: 529, ppid: 1, rssBytes: 3584 * 1024 }, { pid: 532, ppid: 1, rssBytes: 5440 * 1024 },
			{ pid: 536, ppid: 1, rssBytes: 4672 * 1024 },
		]);
	} },
	{ name: "sums root and unordered descendants without unrelated rows", run: ({ resource: r }) => {
		const rows = r.parseProcessRss(" PID PPID RSS\n 4 3 4\n 9 1 99\n 3 2 3\n 2 1 2\n 1 0 1\n");
		expect([r.treeRss(2, rows), r.treeRss(4, rows), r.treeRss(100, rows)]).toEqual([9 * 1024, 4 * 1024, 0]);
	} },
	{ name: "bounds traversal guard work even for cyclic process rows", run: ({ resource: r }) => {
		const rows = r.parseProcessRss("PID PPID RSS\n1 2 3\n2 1 4\n");
		let reads = 0;
		// Mutants that lose cycle detection must fail within a fixed operation budget,
		// rather than keeping this synchronous guard's event loop blocked forever.
		const bounded = new Proxy(rows, { get(target, property, receiver) {
			if (++reads > 1000) throw new Error("tree_guard_operation_budget_exceeded");
			return Reflect.get(target, property, receiver);
		} });
		expect(r.treeRss(1, bounded)).toBe(7 * 1024);
	} },
	{ name: "rejects incomplete and malformed command output", run: ({ resource: r }) => {
		for (const text of ["-1", "1x", "", "NaN"]) expect(() => r.parseSysctlNumber(text)).toThrow(r.ResourceParseError);
		expect(() => r.parseAvailableBytes("Pages free: 1.")).toThrow(r.ResourceParseError);
		expect(() => r.parseAvailableBytes(VM_OUTPUT.replace("page size of 16384 bytes", "unknown page size"))).toThrow(r.ResourceParseError);
		for (const name of ["free", "inactive", "speculative", "purgeable"]) {
			expect(() => r.parseAvailableBytes(VM_OUTPUT.replace(`Pages ${name}:`, `Missing ${name}:`))).toThrow(r.ResourceParseError);
		}
		expect(() => r.parseSwapUsedBytes("total = 5M")).toThrow(r.ResourceParseError);
		expect(() => r.parseProcessRss("PID PPID RSS\n1 two 3")).toThrow(r.ResourceParseError);
	} },
	{ name: "sampler uses one ps snapshot and nullable new tree", run: async ({ resource: r }) => {
		const calls: string[] = [];
		const run = async (args: readonly string[]) => {
			const command = args.join(" ");
			calls.push(command);
			switch (command) {
				case "sysctl -n kern.memorystatus_vm_pressure_level": return "1\n";
				case "sysctl -n hw.memsize": return "25769803776\n";
				case "vm_stat": return VM_OUTPUT;
				case "sysctl vm.swapusage": return SWAP_OUTPUT;
				case "ps -axo pid,ppid,rss": return PS_OUTPUT;
				default: throw new Error(`unexpected_probe:${command}`);
			}
		};
		const result = await r.sampleResources(523, 528, run);
		expect(result).toEqual({ pressureLevel: 1, memBytes: 24 * G, availableBytes: 438189 * 16384,
			swapUsedBytes: 4533.44 * 1024 ** 2, activeTreeRss: 15616 * 1024, newTreeRss: 7680 * 1024 });
		expect(calls).toHaveLength(5);
		expect((await r.sampleResources(523, null, run)).newTreeRss).toBeNull();
	} },
	{ name: "host sampler returns exact numbers from injected probes and never reads os.freemem or the load average", run: async ({ resource: r }) => {
		const calls: string[] = [];
		const result = await r.sampleHost("/runtime-home", hostRun(calls), HOST_OS, HOST_STATFS);
		expect(result).toEqual({ logicalCores: 14, cpu: { idleMs: 1_000, totalMs: 1_503 }, memBytes: 24 * G,
			pressureLevel: 1, availableBytes: 438189 * 16384, swapUsedBytes: 4201.69 * 1024 ** 2, diskFreeBytes: 19653696 * 4096, diskTotalBytes: 120699413 * 4096, diskWrittenBytes: 41400614613504 });
		expect([...calls].sort()).toEqual([
			"/usr/bin/vm_stat", DRIVES, "/usr/sbin/sysctl -n hw.memsize",
			"/usr/sbin/sysctl -n kern.memorystatus_vm_pressure_level", "/usr/sbin/sysctl vm.swapusage",
		]);
	} },
	{ name: "written bytes are those of the drives, and a disk image is no drive", run: ({ resource: r }) => {
		expect(r.parseWrittenBytes(DRIVES_OUTPUT)).toBe(41400614612992 + 512);
		for (const text of ["", DRIVES_OUTPUT.slice(DRIVES_OUTPUT.indexOf("+-o IODiskImage"))]) expect(() => r.parseWrittenBytes(text)).toThrow(r.ResourceParseError);
	} },
	{ name: "without the written bytes the host sampler still answers", run: async ({ resource: r }) => {
		for (const reply of [null, "no drives"]) {
			const sample = await r.sampleHost("/runtime-home", hostRun([], { [DRIVES]: reply }), HOST_OS, HOST_STATFS);
			expect([sample.diskWrittenBytes, sample.memBytes]).toEqual([null, 24 * G]);
		}
	} },
	{ name: "host sampler rejects vm_stat without a purgeable field", run: async ({ resource: r }) => {
		const run = hostRun([], { "/usr/bin/vm_stat": VM_OUTPUT.replace("Pages purgeable:", "Missing purgeable:") });
		const error = await r.sampleHost("/runtime-home", run, HOST_OS, HOST_STATFS).then(() => null, (e: unknown) => e);
		expect(error).toBeInstanceOf(r.ResourceParseError);
		expect((error as InstanceType<typeof r.ResourceParseError>).field).toBe("pages_purgeable");
	} },
	{ name: "host sampler rejects when any probe fails", run: async ({ resource: r }) => {
		for (const command of ["/usr/sbin/sysctl -n hw.memsize", "/usr/sbin/sysctl -n kern.memorystatus_vm_pressure_level", "/usr/bin/vm_stat", "/usr/sbin/sysctl vm.swapusage"]) {
			await expect(r.sampleHost("/runtime-home", hostRun([], { [command]: null }), HOST_OS, HOST_STATFS)).rejects.toThrow("probe_failed");
		}
	} },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	policy: await import(`${src}/runtime/overlap-policy.ts`),
	resource: await import(`${src}/runtime/resource-sample.ts`),
});
