// Bug 773 fixture for enumerateMutants (test/unit/mutation-enumerate.guards.ts). The guards read it as text; nothing imports it.
export interface Held { readonly recovered?: true; readonly state: "pending" | "live" }
export function settle(held: Held, limit: 1 | 2 = 1): true | null {
	const state: "pending" | "live" = held.state;
	if (state === "pending") return null;
	const done = true as true;
	const over = limit > 1; // true
	return done && !over ? true : null;
}
