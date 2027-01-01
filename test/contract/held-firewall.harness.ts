import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { powershellCommand } from "../../src/runtime/windows-process.ts";
import { freePort, type SpawnedGateway, spawnQuestionGateway, startQuestionRpc, within } from "./question-notifications.harness.ts";

/** A gateway that takes the Windows branches and is still reading the firewall: its PowerShell answers only when the test says so. */
export interface HeldGateway {
	readonly gateway: SpawnedGateway;
	readonly web: string;
	/** The encrypted port of the phones. A Windows gateway without a saved choice opens no other one. */
	readonly app: string;
	readonly home: string;
	/** The numbers of the two ports for phones. */
	readonly ports: { readonly plain: number; readonly encrypted: number };
	/** Resolves once the gateway has asked for the firewall `count` times. The first look is the one of its start. */
	looks(count: number): Promise<void>;
	/** Ends every look, also later ones, with what PowerShell prints: "0" while the firewall is off, "" when it failed. */
	release(answer: string): void;
	stop(): Promise<void>;
}

/** Starts it on an isolated home, after `seed` wrote what the home has already, and waits for its look at the firewall. */
export async function startHeldGateway({ main, seed }: { readonly main?: string; readonly seed?: (root: string) => void } = {}): Promise<HeldGateway> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-held-firewall-")));
	const port = freePort(), lanPort = freePort(), tlsPort = freePort(), rpc = startQuestionRpc();
	const told = Promise.withResolvers<string>();
	const waiting: { readonly count: number; readonly resolve: () => void }[] = [];
	let asked = 0;
	const firewall = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async () => {
		asked += 1;
		for (const { count, resolve } of waiting) if (asked >= count) resolve();
		return new Response(await told.promise);
	} });
	const looks = (count: number) => {
		const { promise, resolve } = Promise.withResolvers<void>();
		waiting.push({ count, resolve });
		if (asked >= count) resolve();
		return within(promise, `look ${count} at the firewall`, 20_000);
	};
	const programs = join(root, "programs");
	mkdirSync(programs);
	writeFileSync(join(programs, powershellCommand("")[0]!), `#!/bin/sh\ncase "$*" in *HNetCfg.FwPolicy2*) exec curl -s ${firewall.url} ;; esac\nexit 1\n`, { mode: 0o755 });
	seed?.(root);
	const gateway = spawnQuestionGateway(root, port, lanPort, rpc.url, {
		main, tlsPort, preload: join(import.meta.dir, "../fixtures/windows-gateway-preload.ts"), path: `${programs}:${process.env.PATH}`,
	});
	const stop = async () => {
		told.resolve("");
		gateway.process.kill("SIGKILL");
		await gateway.process.exited;
		await firewall.stop(true);
		rpc.stop();
		rmSync(root, { recursive: true, force: true });
	};
	try {
		await Promise.race([looks(1), gateway.ready]);
	} catch (error) {
		await stop();
		throw error;
	}
	return { gateway, web: `http://127.0.0.1:${port}`, app: `https://127.0.0.1:${tlsPort}`, home: root, ports: { plain: lanPort, encrypted: tlsPort }, looks, release: told.resolve, stop };
}
