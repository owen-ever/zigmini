// Bug 729: the compiled Swift reader and fixture generator that all test files share. Each file used to compile both again, about
// 30 s of work that hit the 90 s command limit on a busy Mac. One finished build per exact input is kept next to the contract
// engine cache, with the same generations, atomic publish and removal of unused builds (test/fixtures/contract-engine.ts).
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256 } from "../../../../src/engine/artifact.ts";
import { defaultCacheRoot, ensureContractEngine, pruneContractEngines } from "../../contract-engine.ts";

export const PROGRAMS = ["document-reader", "generate"] as const;
const DIGESTS = "digests.json";

// The kernel wakes the waiter when the lock is free and frees the lock of a killed owner: the holder ends when its stdin closes.
const HOLDER = `use Fcntl ":flock"; $| = 1; open(my $lock, ">>", $ARGV[0]) or die "$!";
unless (flock($lock, LOCK_EX | LOCK_NB)) { print "waiting\\n"; flock($lock, LOCK_EX) or die "$!"; }
print "held\\n"; <STDIN>;`;

async function withLock(file: string, run: () => Promise<void>): Promise<void> {
	const holder = Bun.spawn(["/usr/bin/perl", "-e", HOLDER, file], { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
	try {
		const decoder = new TextDecoder();
		let said = "";
		for await (const chunk of holder.stdout) {
			said += decoder.decode(chunk);
			if (said.endsWith("held\n")) break;
			console.log("DOCUMENT_NATIVE_WAIT another process has the shared build");
		}
		if (!said.endsWith("held\n")) throw new Error(`document_native_lock_failed: exit ${await holder.exited}`);
		await run();
	} finally {
		await holder.stdin.end();
		await holder.exited;
	}
}

/** False only when both programs of the build at `dir` still have the digests recorded when it was made. */
function damaged(dir: string): boolean {
	try {
		const recorded = JSON.parse(readFileSync(join(dir, "omo", DIGESTS), "utf8")) as Record<string, unknown>;
		return PROGRAMS.some((name) => recorded[name] !== sha256(readFileSync(join(dir, "omo", name))));
	} catch {
		// A missing file or an unreadable record: the caller builds again.
		return true;
	}
}

/**
 * Copies the two programs built from the inputs of `key` into `to`; `compile` makes them in the folder it gets when no intact build
 * exists. The caller owns the copies, so nothing it does or removes reaches the shared build.
 */
export async function copySharedBuild(key: string, to: string, compile: (dir: string) => Promise<void>): Promise<void> {
	const root = process.env.ZGW_DOCUMENT_NATIVE_CACHE || join(defaultCacheRoot(), "zgw-document-native");
	const dir = join(root, key);
	mkdirSync(root, { recursive: true });
	await withLock(join(root, "build.lock"), async () => {
		// `dir` is a link to a generation. Without it ensureContractEngine makes a new one; it does not know the digests itself.
		if (damaged(dir)) rmSync(dir, { force: true });
		await ensureContractEngine(dir, key, null, async (made) => {
			mkdirSync(made);
			await compile(made);
			writeFileSync(join(made, DIGESTS), JSON.stringify(Object.fromEntries(PROGRAMS.map((name) => [name, sha256(readFileSync(join(made, name)))]))));
		});
		pruneContractEngines(root);
		for (const name of PROGRAMS) copyFileSync(join(dir, "omo", name), join(to, name));
	});
}
