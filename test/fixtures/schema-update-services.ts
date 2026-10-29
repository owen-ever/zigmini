#!/usr/bin/env bun
// Owned-process implementation of the service-manager boundary, never actual launchd.
import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, relative } from "node:path";
import type { Subprocess } from "bun";
import { within } from "../contract/harness.ts";
import type { SchemaUpdateEnvironment } from "./schema-update-environment.ts";

type Output = { readonly code: number; readonly stdout: string; readonly stderr: string };
type Job = {
	readonly args: string[];
	readonly env: Record<string, string>;
	readonly cwd: string;
	readonly label: string;
	proc: Subprocess<"ignore", "pipe", "pipe"> | null;
	drained: Promise<void>;
};

export function containedIn(root: string, file: string): boolean {
	const path = relative(realpathSync(root), realpathSync(file));
	return path !== ".." && !path.startsWith("../") && !isAbsolute(path);
}

export function ownedServiceLabel(prefix: string, label: string): boolean {
	return prefix.startsWith("com.zigmini.schema-qa.") && label.startsWith(`${prefix}.`);
}

export function createOwnedServices(root: string, prefix: string, environment: SchemaUpdateEnvironment, log: (text: string) => void) {
	const jobs = new Map<string, Job>();
	const all: Job[] = [];
	const changed = new Set<() => void>();
	const notify = () => { for (const listener of changed) listener(); };
	const stop = async (job: Job) => {
		const proc = job.proc;
		if (proc === null) return;
		if (proc.exitCode === null) proc.kill("SIGTERM");
		try { await within(proc.exited, "owned service stop", 15_000); }
		catch (error) {
			proc.kill("SIGKILL");
			await proc.exited;
			log(`forced service stop: ${job.label}\n`);
			if (!(error instanceof Error)) throw error;
		}
		await within(job.drained, "owned service descendants drained", 30_000);
		job.proc = null;
		notify();
	};
	const start = (job: Job) => {
		const proc = Bun.spawn(job.args, {
			cwd: job.cwd, env: { ...job.env, ...environment },
			stdin: "ignore", stdout: "pipe", stderr: "pipe",
		});
		job.proc = proc;
		const drain = async (stream: ReadableStream<Uint8Array>) => {
			for await (const bytes of stream) {
				log(`[${job.label}] ${new TextDecoder().decode(bytes)}`);
				notify();
			}
		};
		job.drained = Promise.all([drain(proc.stdout), drain(proc.stderr)]).then(() => {});
		void proc.exited.then(notify);
		all.push(job);
	};
	const answer = (code = 0, stdout = "", stderr = ""): Output => ({ code, stdout, stderr });
	const command = async (args: string[]): Promise<Output> => {
		const [action, target, path] = args;
		if (action === "bootstrap") {
			if (!path || !existsSync(path) || !containedIn(root, path)) return answer(1, "", "unowned plist");
			const read = Bun.spawn(["/usr/bin/plutil", "-convert", "json", "-o", "-", path], {
				cwd: root, env: environment, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			});
			const [text, code] = await Promise.all([new Response(read.stdout).text(), read.exited]);
			if (code !== 0) return answer(1, "", "invalid plist");
			const plist: { Label: string; ProgramArguments: string[]; EnvironmentVariables: Record<string, string>; WorkingDirectory: string } = JSON.parse(text);
			if (!ownedServiceLabel(prefix, plist.Label) || !containedIn(root, plist.WorkingDirectory) ||
				!Array.isArray(plist.ProgramArguments) || !plist.ProgramArguments.every((arg) => typeof arg === "string")) return answer(1, "", "unowned job");
			const previous = jobs.get(plist.Label);
			if (previous) await stop(previous);
			const job: Job = { args: plist.ProgramArguments, env: plist.EnvironmentVariables, cwd: plist.WorkingDirectory, label: plist.Label, proc: null, drained: Promise.resolve() };
			jobs.set(job.label, job);
			start(job);
			return answer();
		}
		const label = (action === "kickstart" ? args.at(-1) : target)?.split("/").at(-1) ?? "";
		if (!ownedServiceLabel(prefix, label)) return answer(1, "", "unowned label");
		const job = jobs.get(label);
		if (action === "print") {
			return job?.proc && job.proc.exitCode === null ? answer(0, `pid = ${job.proc.pid}\n`) : answer(1);
		}
		if (!job) return answer(1, "", "job absent");
		if (action === "bootout") { await stop(job); jobs.delete(label); return answer(); }
		if (action === "kickstart") { await stop(job); start(job); return answer(); }
		return answer(1, "", "unsupported service command");
	};
	const server = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		async fetch(request) {
			if (request.headers.get("authorization") !== `Bearer ${environment.ZGW_SCHEMA_SERVICE_TOKEN}`) return new Response("", { status: 403 });
			const args: unknown = await request.json();
			if (!Array.isArray(args) || !args.every((arg) => typeof arg === "string")) return new Response("", { status: 400 });
			return Response.json(await command(args));
		},
	});
	return {
		url: `http://127.0.0.1:${server.port}`,
		command,
		waitFor: async (predicate: () => boolean, label: string, timeoutMs = 120_000) => {
			if (predicate()) return;
			const signal = Promise.withResolvers<void>();
			const listener = () => { if (predicate()) signal.resolve(); };
			changed.add(listener);
			try { await within(signal.promise, label, timeoutMs); }
			finally { changed.delete(listener); }
		},
		async close() {
			try { for (const job of [...jobs.values()].reverse()) await stop(job); }
			finally { await server.stop(true); }
			return { processes: all.filter((job) => job.proc?.exitCode === null).length, services: 0 };
		},
	};
}
