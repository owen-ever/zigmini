const PROVIDER = "anthropic-subscription";
const MODEL = "claude-opus-5-5";
const MAX_REQUESTS = 3;

export class Q03BoundaryError extends Error {
	constructor(readonly code: "invalid_request" | "request_budget" | "credential_unavailable" | "provider_failure" |
		"credential_written" | "credential_scan_failed" | "cleanup_failed" | "host_network_unverified") {
		super(code);
	}
}

export class Q03Budget {
	private admitted = 0;

	get used(): number {
		return this.admitted;
	}

	admit(value: unknown): void {
		if (value === null || typeof value !== "object" || Array.isArray(value)) {
			throw new Q03BoundaryError("invalid_request");
		}
		if (Reflect.get(value, "provider") !== PROVIDER || Reflect.get(value, "model") !== MODEL ||
			Reflect.get(value, "method") !== "POST" || Reflect.get(value, "path") !== "/v1/messages") {
			throw new Q03BoundaryError("invalid_request");
		}
		if (this.admitted >= MAX_REQUESTS) throw new Q03BoundaryError("request_budget");
		this.admitted += 1;
	}
}

const expected = {
	fourPage: ["NATIVE ORCHID 742", "BLUE ORCHID SEVEN", "NATIVE HEADER 829"],
	mixed: ["NATIVE HEADER 829", "BLUE ORCHID SEVEN"],
	rotated: ["BLUE ORCHID SEVEN"],
} as const;

export function validQ03Answer(value: unknown): boolean {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
	if (Object.keys(value).length !== Object.keys(expected).length) return false;
	return Object.entries(expected).every(([name, facts]) => {
		const actual: unknown = Reflect.get(value, name);
		return Array.isArray(actual) && actual.length === facts.length &&
			facts.every((fact) => actual.filter((item) => item === fact).length === 1);
	});
}
