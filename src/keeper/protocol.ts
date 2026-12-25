import { join } from "node:path";

/** Where the keepers of an installation listen; their command lines name it. */
export const keeperDir = (run: string): string => join(run, "keepers");

/**
 * Bug 704: the wire between an engine and its command keeper: one JSON object per line on a local socket, one connection per command.
 * An engine and a keeper can come from different versions (a command outlives updates), so a message is only ever extended with
 * optional fields; a line the reader does not know is skipped.
 */
export interface StartOptions {
	readonly command: string;
	readonly args: readonly string[];
	readonly cwd?: string;
	readonly env?: Readonly<Record<string, string | undefined>>;
	readonly cols: number;
	readonly rows: number;
	readonly timeoutMs?: number;
}

/** pi-pty's settled exit, passed through as it is. */
export type Exit = Readonly<Record<string, unknown>>;

export type Request =
	/** Stays open while the engine lives: a keeper without commands ends with it. */
	| { readonly op: "hold"; readonly secret: string }
	| { readonly op: "start"; readonly secret: string; readonly options: StartOptions }
	/** Only the token that `start` answered opens a command again; ids and pids open nothing. */
	| { readonly op: "attach"; readonly token: string }
	| { readonly op: "write"; readonly data: string }
	| { readonly op: "resize"; readonly cols: number; readonly rows: number }
	| { readonly op: "kill"; readonly signal: string }
	/** The engine has the exit; until then the keeper holds it for the engine that attaches next. */
	| { readonly op: "reaped" };

export type Reply =
	/** `keeper` is the keeper's process, the parent of the command; the size is the one the command sees now. */
	| { readonly ok: true; readonly token?: string; readonly keeper?: number; readonly pid?: number; readonly processGroupId?: number; readonly cols?: number; readonly rows?: number }
	| { readonly ok: false; readonly error: string }
	/** Output, base64. */
	| { readonly data: string }
	| { readonly exit: Exit };

export type Accepted = Extract<Reply, { readonly ok: true }>;

export const encode = (message: Request | Reply): string => `${JSON.stringify(message)}\n`;

/** Splits a byte stream into the messages it completes. Anyone of this user can open the socket: a line that is no message is skipped. */
export function decoder<T>(onMessage: (message: T) => void): (chunk: Uint8Array) => void {
	const text = new TextDecoder();
	let rest = "";
	return (chunk) => {
		const lines = (rest + text.decode(chunk, { stream: true })).split("\n");
		rest = lines.pop()!;
		for (const line of lines) {
			let message: T;
			try {
				message = JSON.parse(line) as T;
			} catch {
				continue;
			}
			onMessage(message);
		}
	};
}
