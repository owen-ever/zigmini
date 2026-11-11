import { realpathSync } from "node:fs";
import { isAbsolute, parse } from "node:path";
import { Q03BoundaryError } from "./live-q03-policy.ts";

/** Build the opt-in host-only network policy for an owned fixture. */
export function q03HostNetworkProfile(root: string, allowedTcpPort: number): string {
	if (!isAbsolute(root) || !Number.isSafeInteger(allowedTcpPort) || allowedTcpPort < 1 || allowedTcpPort > 65535) {
		throw new Q03BoundaryError("invalid_request");
	}
	const canonical = realpathSync(root);
	if (canonical === parse(canonical).root) throw new Q03BoundaryError("invalid_request");
	return `(version 1)(allow default)(deny network-outbound)` +
		`(allow network-outbound (remote ip "localhost:${allowedTcpPort}"))` +
		`(allow network-outbound (remote unix-socket (subpath ${JSON.stringify(canonical)})))`;
}
