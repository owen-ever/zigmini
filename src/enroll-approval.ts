import { randomBytes } from "node:crypto";
import { hashSecret, newDeviceCredentials } from "./devices.ts";

/**
 * A new phone is allowed on the computer (work 56d17a48): on the encrypted port a scanned QR code opens a request, and the phone gets its
 * credential only after somebody at the computer allowed it. Requests live in memory; a gateway restart ends them.
 */

/** From the scan, as long as the QR code itself: a forgotten request must not wait for a click hours later, and the user has to walk over. */
export const REQUEST_TTL_MS = 10 * 60 * 1000;

/** What the device lists show of a request. `accepted`: allowed, and the phone has not collected its credential yet. */
export interface OpenRequest {
	readonly id: string;
	readonly name: string;
	readonly model: string;
	readonly code: string;
	readonly status: "pending" | "accepted";
	readonly createdAt: string;
	readonly expiresAt: string;
	readonly enrollmentId: string;
	readonly encrypted: true;
}

export interface NewPhone {
	/** The id of the enrollment token, so `zigmini pair` finds the request of its own QR code. */
	readonly enrollmentId: string;
	readonly name: string;
	readonly model: string;
	/** The earlier registration of the same phone, removed when the phone uses the new one. */
	readonly replaces: string | null;
}

export interface Registration {
	readonly deviceId: string;
	readonly credential: string;
}

interface EnrollRequest extends NewPhone {
	readonly id: string;
	readonly claimHash: string;
	readonly code: string;
	readonly openedAt: number;
	readonly endsAt: number;
	state: "pending" | "accepted" | "denied";
	/** Made when the phone collects the approval; a repeated question after a lost answer gets the same one. */
	collected: Registration | null;
}

export interface EnrollRequestsDeps {
	readonly now: () => number;
	readonly schedule: (run: () => void, ms: number) => void;
	/** The device lists changed. */
	readonly changed: () => void;
}

const listed = (request: EnrollRequest): boolean => request.state !== "denied" && request.collected === null;

export class EnrollRequests {
	private readonly requests = new Map<string, EnrollRequest>();

	constructor(private readonly deps: EnrollRequestsDeps) {}

	/** `claim` is the phone's proof for its later questions; only its hash is kept. */
	open(phone: NewPhone): { readonly claim: string; readonly code: string; readonly msLeft: number } {
		const claim = randomBytes(32).toString("base64url");
		const { id, code } = newDeviceCredentials();
		const openedAt = this.deps.now();
		this.requests.set(id, { ...phone, id, claimHash: hashSecret(claim), code, openedAt, endsAt: openedAt + REQUEST_TTL_MS, state: "pending", collected: null });
		this.deps.schedule(() => this.end(id), REQUEST_TTL_MS);
		this.deps.changed();
		return { claim, code, msLeft: REQUEST_TTL_MS };
	}

	/** The request a phone asks about, or null when it ended. */
	find(claim: string): (EnrollRequest & { readonly msLeft: number }) | null {
		const hash = hashSecret(claim);
		const request = this.current().find((r) => r.claimHash === hash);
		return request === undefined ? null : Object.assign(request, { msLeft: request.endsAt - this.deps.now() });
	}

	/** The answer given on the computer. False when the request ended or has the other answer; the same answer twice is fine. */
	answer(id: string, allowed: boolean): boolean {
		const request = this.current().find((r) => r.id === id);
		const state = allowed ? "accepted" : "denied";
		if (request === undefined) return false;
		if (request.state !== "pending") return request.state === state;
		request.state = state;
		this.deps.changed();
		return true;
	}

	/**
	 * The phone gives up, also after it was allowed. Null when there is nothing to cancel; otherwise the registration it may have
	 * collected, which the caller takes back.
	 */
	cancel(claim: string): Pick<EnrollRequest, "collected"> | null {
		const request = this.find(claim);
		if (request === null || request.state === "denied") return null;
		this.end(request.id);
		return request;
	}

	/** Open requests for the device lists, oldest first. */
	list(): OpenRequest[] {
		return this.current().filter(listed).map((r) => ({
			id: r.id, name: r.name, model: r.model, code: r.code, status: r.state === "accepted" ? "accepted" : "pending",
			createdAt: new Date(r.openedAt).toISOString(), expiresAt: new Date(r.endsAt).toISOString(), enrollmentId: r.enrollmentId, encrypted: true,
		}));
	}

	/** A timer can be late (the computer slept), so the clock decides and not the timer. */
	private current(): EnrollRequest[] {
		const now = this.deps.now();
		return [...this.requests.values()].filter((r) => now < r.endsAt);
	}

	private end(id: string): void {
		const request = this.requests.get(id);
		this.requests.delete(id);
		if (request !== undefined && listed(request)) this.deps.changed();
	}
}
