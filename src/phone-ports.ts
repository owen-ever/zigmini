import type { AccessRecord } from "./cli/access.ts";
import { answersLeft } from "./runtime/shutdown-request.ts";

/**
 * The two ports a phone can reach (work 56d17a48). The plain port speaks http: a reverse proxy, which may run on another device, or
 * Tailscale encrypts in front of it. The encrypted port speaks https with the computer's own certificate (src/app-tls.ts), for home Wi-Fi.
 */
export type SavedAccess = AccessRecord | null | "invalid";

export interface PhonePorts {
	readonly plain: boolean;
	readonly encrypted: boolean;
}

/**
 * Whether "Home Wi-Fi only" is the saved choice. Only then does a Mac close the plain port, and only then does a phone enrolled there have
 * to enroll again: while nothing is chosen, a proxy set up by hand may stand in front of that port.
 */
export function choseHomeWifi(access: SavedAccess): boolean {
	return access !== null && access !== "invalid" && access.choice === "lan";
}

/** Whether a phone enrolls on the encrypted port: with home Wi-Fi, and while nothing is chosen. An url written by hand stays plain. */
export function enrollsEncrypted(access: SavedAccess): boolean {
	return access === null || choseHomeWifi(access);
}

/**
 * Which ports are open. None while the app port is off: the encrypted port's number means nothing then (its default is the app port + 1).
 * Home Wi-Fi closes the plain port. While nothing is chosen a Mac keeps it open (choseHomeWifi); Windows does not, because no phone was ever
 * enrolled there. The encrypted port outlives a change of the method while a phone enrolled on it is registered.
 */
export function phonePorts(state: { readonly appPort: number; readonly access: SavedAccess; readonly encryptedPhone: boolean; readonly platform: string }): PhonePorts {
	if (!(state.appPort > 0)) return { plain: false, encrypted: false };
	const encrypted = enrollsEncrypted(state.access);
	const plainClosed = state.platform === "win32" ? encrypted : choseHomeWifi(state.access);
	return { plain: !plainClosed, encrypted: encrypted || state.encryptedPhone };
}

/** The numbers of the ports, for the rule of the Windows firewall. */
export function portNumbers(ports: PhonePorts, appPort: number, tlsPort: number): number[] {
	return [...(ports.plain ? [appPort] : []), ...(ports.encrypted ? [tlsPort] : [])];
}

export function encryptedUrl(plainUrl: string, tlsPort: number): string {
	return `https://${new URL(plainUrl).hostname}:${tlsPort}`;
}

/** The address a phone uses for a saved choice. access.json keeps the plain one, which an older version reads after a rollback. */
export function phoneUrl(record: AccessRecord, tlsPort: number): string {
	return enrollsEncrypted(record) ? encryptedUrl(record.url, tlsPort) : record.url;
}

export interface PhoneListener {
	readonly url: URL;
	readonly pendingRequests: number;
	publish(topic: string, text: string): unknown;
	/** Takes no new connection; `cut` ends the open ones too. */
	stop(cut?: boolean): unknown;
}

export type PhonePort = keyof PhonePorts;

export interface PhoneListenersDeps {
	readonly wanted: () => PhonePorts;
	/** Whether a closed port may open now; without it every one may. On Windows only a look at the firewall allows one (src/cli/windows-firewall.ts). */
	readonly mayOpen?: (port: PhonePort) => boolean;
	readonly openPlain: () => PhoneListener;
	readonly openEncrypted: () => PhoneListener;
}

/**
 * Closes a port. The answers under way still arrive, because one of them may be why the port closes: a phone that takes its request back. Then
 * the open chats end. One that stayed would get no event any more, and its phone would take it for a working connection.
 */
function close(listener: PhoneListener | null): null {
	if (listener === null) return null;
	listener.stop();
	void answersLeft(() => listener.pendingRequests).then(() => listener.stop(true));
	return null;
}

/** Owns both phone listeners and opens and closes them while the gateway runs. */
export class PhoneListeners {
	private plain: PhoneListener | null = null;
	private encrypted: PhoneListener | null = null;
	/** Why the wanted encrypted port is closed; the gateway keeps running without it. */
	problem: unknown = null;
	/** Wanted ports that stay closed because they may not open. */
	held: readonly PhonePort[] = [];

	constructor(private readonly deps: PhoneListenersDeps) {}

	/**
	 * Brings the listeners to the wanted set. An encrypted port that could not open is tried again at every call. `mayOpen` decides about
	 * closed ports only: one that is open stays open, because a proxy on this computer may use it whatever the firewall says.
	 */
	sync(mayOpen = this.deps.mayOpen): void {
		const wanted = this.deps.wanted();
		const held = (port: PhonePort) => wanted[port] && this[port] === null && mayOpen?.(port) === false;
		this.held = (["plain", "encrypted"] as const).filter(held);
		if (!wanted.plain) this.plain = close(this.plain);
		else if (!this.held.includes("plain")) this.plain ??= this.deps.openPlain();
		this.problem = null;
		if (!wanted.encrypted) this.encrypted = close(this.encrypted);
		if (!wanted.encrypted || this.held.includes("encrypted")) return;
		try {
			this.encrypted ??= this.deps.openEncrypted();
		} catch (error) {
			this.problem = error;
		}
	}

	isOpen(port: PhonePort): boolean {
		return this[port] !== null;
	}

	/** The open ports as `http:8701`, for the gateway log. */
	open(): string[] {
		return [this.plain, this.encrypted].flatMap((listener) => listener === null ? [] : [`${listener.url.protocol}${listener.url.port}`]);
	}

	get pendingRequests(): number {
		return (this.plain?.pendingRequests ?? 0) + (this.encrypted?.pendingRequests ?? 0);
	}

	publish(topic: string, text: string): void {
		this.plain?.publish(topic, text);
		this.encrypted?.publish(topic, text);
	}

	stop(): void {
		this.plain = close(this.plain);
		this.encrypted = close(this.encrypted);
	}
}
