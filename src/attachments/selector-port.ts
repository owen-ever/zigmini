import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { HostPicker, NativeSelector, sealOriginal, type PickerScope, type SelectedSource } from "./host-selector.ts";
import type { SelectorPort } from "./service.ts";

/** The packaged selector, or null when the file is absent, not a plain executable, or differs from the manifest hash. */
export function verifiedSelectorPort(options: Parameters<typeof hostSelectorPort>[0] & { readonly expectedSha256: string }): SelectorPort | null {
	let stat;
	try { stat = lstatSync(options.executable); } catch { return null; }
	if (!stat.isFile() || (stat.mode & 0o111) === 0) return null;
	if (createHash("sha256").update(readFileSync(options.executable)).digest("hex") !== options.expectedSha256) return null;
	return hostSelectorPort(options);
}

/** Loaded only on Darwin: host-selector binds libSystem when it is imported. */
export function hostSelectorPort(options: {
	readonly executable: string; readonly runtimeHome: string; readonly generation: string; readonly current: (scope: PickerScope) => boolean;
}): SelectorPort {
	const native = new NativeSelector(options.executable);
	const picker = new HostPicker({ native, runtimeHome: options.runtimeHome, generation: options.generation, current: options.current });
	return {
		open: scope => picker.create(scope),
		list: (scope, id, input) => picker.list(scope, id, input),
		resolve: (scope, id, token) => picker.resolveSelection(scope, id, token, true),
		scopeOf: (principal, id) => picker.scopeOf(principal, id),
		seal: (id, source: SelectedSource, signal, beforePublish) => sealOriginal(options.runtimeHome, id, source, native, signal, beforePublish),
	};
}
