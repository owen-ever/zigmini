export interface AccessBody {
	readonly access: { readonly choice: string; readonly url: string } | null;
	readonly appPort: number;
	readonly firewall?: { readonly state: "needed" | "asking" | "switching" | "public"; readonly ports: readonly number[]; readonly held: boolean; readonly text: string };
	readonly publicNetwork?: { readonly on: boolean; readonly canChange: boolean; readonly note: string | null };
	readonly unusedPorts?: { readonly ports: readonly number[]; readonly canClose: boolean; readonly text: string };
}

export interface FirewallView {
	readonly text: string;
	readonly problem: boolean;
	readonly canAsk: boolean;
	readonly waiting: boolean;
	readonly switching: boolean;
	readonly held: boolean;
}

export function firewallView(body: AccessBody | null | undefined): FirewallView | null;

export function untilAnswered(deps: {
	readonly read: () => Promise<AccessBody>;
	readonly sleep: () => Promise<unknown>;
	readonly gone: () => boolean;
}): Promise<AccessBody | null>;

export function mountPublicNetwork<Button extends { onclick: unknown }>(parts: {
	readonly row: { hidden: boolean };
	readonly button: Button;
	readonly status: { textContent: string | null };
	readonly t: (key: string) => string;
	readonly draw: (button: Button, on: boolean, locked: boolean) => void;
	readonly submit: (payload: { readonly publicNetwork: boolean }) => Promise<boolean>;
}): { render(answer: AccessBody | null, chosen: string): void };

export function mountUnusedPorts(parts: {
	readonly row: { hidden: boolean };
	readonly text: { textContent: string | null };
	readonly button: { hidden: boolean; disabled: boolean; onclick: unknown };
	readonly status: { textContent: string | null };
	readonly t: (key: string) => string;
	readonly submit: (payload: { readonly ask: true }) => Promise<boolean>;
	readonly closed: () => void;
}): { render(answer: AccessBody | null): void };
