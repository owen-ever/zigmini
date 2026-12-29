import { match } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { cssDeclared } from "../fixtures/web-page.ts";

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/style.css", anchor: ".layer { position: fixed;" },
];

// The manual's grid track must take its width from the overlay, not the
// intrinsic size of the English or Korean Markdown. Browser QA checks geometry.
export const GUARDS: readonly Guard<string>[] = [
	{ name: "the manual overlay has a viewport-bounded column even with wide content", run: (css) => {
		// The manual is a layer over the page; its own rule may only add to the layer's, not take the track back.
		const column = cssDeclared(css, ".layer.manual", "grid-template-columns") || cssDeclared(css, ".layer", "grid-template-columns");
		match(column, /^(?:minmax\(\s*0(?:px)?\s*,\s*1fr\s*\)|100%)$/,
			"an implicit or auto-minimum column lets either manual's content push the card off-screen");
	} },
];

export const load = (_src: string, root: string): Promise<string> => Bun.file(join(root, "web/style.css")).text();
