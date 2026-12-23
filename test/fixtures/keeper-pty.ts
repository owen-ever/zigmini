import type { StartOptions } from "../../src/keeper/protocol.ts";

/** Stands in for the engine's pi-pty module in tests of the command keeper: a plain child process instead of a pseudo-terminal. */
export class TerminalSession {
	private child: Bun.Subprocess<"pipe", "pipe", "ignore"> | null = null;
	private readonly listeners: ((chunk: Uint8Array) => void)[] = [];
	constructor(private readonly options: StartOptions) {}
	get pid(): number | undefined { return this.child?.pid; }
	start(): void {
		this.child = Bun.spawn([this.options.command, ...this.options.args], { stdin: "pipe", stdout: "pipe", stderr: "ignore" });
		void (async () => { for await (const chunk of this.child!.stdout) for (const listener of this.listeners) listener(chunk); })();
	}
	onData(listener: (chunk: Uint8Array) => void): void { this.listeners.push(listener); }
	async waitExit(): Promise<{ exitCode: number }> { return { exitCode: await this.child!.exited }; }
	write(data: Uint8Array): void {
		this.child!.stdin.write(data);
		this.child!.stdin.flush();
	}
	resize(): void {}
	kill(signal: string): void { this.child!.kill(signal as NodeJS.Signals); }
}
