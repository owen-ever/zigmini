import { Q03BoundaryError } from "./live-q03-policy.ts";

type ModelCall = (this: unknown, model: unknown, ...args: unknown[]) => unknown;
interface RuntimePrototype {
	stream: ModelCall;
	streamSimple: ModelCall;
}

export function installQ03ModelGuard(prototype: RuntimePrototype) {
	const originalStream = prototype.stream;
	const originalSimple = prototype.streamSimple;
	const guarded = (original: ModelCall): ModelCall => function (this: unknown, model: unknown, ...args: unknown[]) {
		if (model === null || typeof model !== "object" || Array.isArray(model) ||
			Reflect.get(model, "provider") !== "anthropic-subscription" || Reflect.get(model, "id") !== "claude-opus-5-5") {
			throw new Q03BoundaryError("invalid_request");
		}
		return Reflect.apply(original, this, [model, ...args]);
	};
	prototype.stream = guarded(originalStream);
	prototype.streamSimple = guarded(originalSimple);
	return {
		restore() {
			prototype.stream = originalStream;
			prototype.streamSimple = originalSimple;
		},
	};
}
