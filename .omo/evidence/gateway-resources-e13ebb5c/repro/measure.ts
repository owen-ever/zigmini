// 개선 953: 컴퓨터를 한 번 재는 데 드는 CPU, 시간, 메모리를 재고, 잰 값을 맥의 다른 도구와 견줍니다. 맥에서만 돕니다.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { busyShare, SAMPLE_MS } from "../../../../src/heavy-capacity.ts";
import { DiskWriteRecord, HostResources } from "../../../../src/host-resources.ts";
import { parseWrittenBytes, runResourceCommand, sampleHost } from "../../../../src/runtime/resource-sample.ts";
import { processReader } from "../../../../src/runtime/tree-use.ts";

const MB = 1024 ** 2, GIB = 1024 ** 3;
const reader = processReader()!;
/** 이 프로세스와, 이 프로세스가 기다려 준 자식 프로세스의 CPU 시간. */
const cpuMs = () => reader.use(process.pid)!.cpuMs;
const home = tmpdir();
const print = (name: string, value: unknown) => console.log(`${name} ${JSON.stringify(value)}`);

for (let i = 0; i < 5; i += 1) await sampleHost(home);
const reads = 60, cpuBefore = cpuMs(), started = performance.now();
for (let i = 0; i < reads; i += 1) await sampleHost(home);
const cpuPerRead = (cpuMs() - cpuBefore) / reads;
print("COST", { reads, cpuMsPerRead: Math.round(cpuPerRead * 10) / 10, wallMsPerRead: Math.round((performance.now() - started) / reads * 10) / 10, percentOfOneCore: Math.round(cpuPerRead / SAMPLE_MS * 1e5) / 1e3 });

const watched = new HostResources({ host: () => sampleHost(home), engineBytes: async () => null, now: Date.now, log: console.error, platform: process.platform });
const footprint = () => { Bun.gc(true); return Math.round(reader.use(process.pid)!.bytes / MB * 10) / 10; };
for (let i = 0; i < 50; i += 1) await watched.tick();
const memory = [footprint()];
for (let round = 0; round < 3; round += 1) {
	for (let i = 0; i < 200; i += 1) await watched.tick();
	memory.push(footprint());
}
print("MEMORY_MB_AFTER_50_250_450_650_READS", memory);

const top = runResourceCommand(["/usr/bin/top", "-l", "2", "-s", "8", "-n", "0"], 30_000);
const before = await sampleHost(home);
const text = await top;
const after = await sampleHost(home);
const last = text.slice(text.lastIndexOf("Processes:"));
const idle = Number(/([\d.]+)% idle/.exec(last)?.[1]);
print("CPU_PERCENT", { ours: Math.round(busyShare(before.cpu, after.cpu)! * 1000) / 10, top: Math.round((100 - idle) * 10) / 10 });
print("RAM_GIB", { usedOurs: Math.round((after.memBytes - after.availableBytes) / GIB * 10) / 10, total: after.memBytes / GIB, top: /PhysMem: .*/.exec(last)?.[0] });
const [, size, , free] = (await runResourceCommand(["/bin/df", "-k", home])).trim().split("\n").at(-1)!.split(/\s+/);
print("DISK_GB", { totalOurs: after.diskTotalBytes / 1e9, totalDf: Number(size) * 1024 / 1e9, freeOurs: after.diskFreeBytes / 1e9, freeDf: Number(free) * 1024 / 1e9 });

const drives = () => runResourceCommand(["/usr/sbin/ioreg", "-r", "-c", "IOBlockStorageDevice", "-d", "2", "-l", "-w", "0"]);
const bothWays = (list: string) => [...list.matchAll(/"Bytes \((?:Read|Write)\)"=(\d+)/g)].reduce((sum, [, bytes]) => sum + Number(bytes), 0) / MB;
const [list, iostat] = await Promise.all([drives(), runResourceCommand(["/usr/sbin/iostat", "-Id"])]);
print("READ_AND_WRITTEN_MB_SINCE_START", { ours: Math.round(bothWays(list)), iostat: Number(iostat.trim().split(/\s+/).at(-1)) });
const folder = mkdtempSync(join(tmpdir(), "zgw-953-write-"));
try {
	const file = join(folder, "disk-writes.jsonl");
	const record = new DiskWriteRecord({ file, writtenBytes: () => watched.writtenBytes(), now: Date.now, log: console.error });
	await watched.tick();
	record.note();
	const writtenBefore = parseWrittenBytes(await drives());
	await runResourceCommand(["/bin/dd", "if=/dev/urandom", `of=${join(folder, "file")}`, "bs=1m", "count=300"], 30_000);
	await runResourceCommand(["/bin/sync"], 30_000);
	print("WRITTEN_MB_WHILE_300_MB_WERE_WRITTEN", Math.round((parseWrittenBytes(await drives()) - writtenBefore) / MB));
	await watched.tick();
	record.note();
	console.log(`RECORD_LINE ${readFileSync(file, "utf8").trimEnd()}`);
} finally {
	rmSync(folder, { recursive: true, force: true });
}
