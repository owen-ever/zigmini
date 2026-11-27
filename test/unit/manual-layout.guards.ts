import { match } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/style.css", anchor: ".settings.manual {" },
];

// The manual's grid track must take its width from the overlay, not the
// intrinsic size of the English or Korean Markdown. Browser QA checks geometry.
export const GUARDS: readonly Guard<string>[] = [
	{ name: "the manual overlay has a viewport-bounded column even with wide content", run: (css) => {
		const rule = /\.settings\.manual\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
		match(rule, /\bgrid-template-columns\s*:\s*(?:minmax\(\s*0(?:px)?\s*,\s*1fr\s*\)|100%)\s*[;}]?/,
			"an implicit or auto-minimum column lets either manual's content push the card off-screen");
	} },
];

export const load = (_src: string, root: string): Promise<string> => Bun.file(join(root, "web/style.css")).text();
