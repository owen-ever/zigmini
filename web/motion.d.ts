/** A move of a part as the browser tells it (Element.getAnimations): one that glides the part names the property it moves. */
export interface PartMove { readonly transitionProperty?: string; readonly finished: Promise<unknown> }

/** Runs `after` when the picture of a part that has just closed is gone: at once where nothing glides. */
export function whenGone(part: { getAnimations?(): readonly PartMove[] }, after: () => void): void;

/**
 * Gives the choice of a choice switch to its segment `to` with `choose` and lets the mark slide there from where it stood. At
 * once where nothing glides, where the choice stays and where the switch does not show.
 */
export function slideMark(to: Element, choose: () => void): void;

/** A move that can be ended where it leads. */
export interface EndableMove { readonly transitionProperty?: string; finish(): void }

/** Lets `part` stand at once where its moves lead: for the first value it shows. */
export function arrive(part: { getAnimations?(options: { subtree: boolean }): readonly EndableMove[] }): void;

/** Makes `parts` the children of `box`, in their order. A part that is there already is not taken out, so it keeps its move and its focus. */
export function keep<Part>(box: { readonly children: ArrayLike<Part>; insertBefore(part: Part, before: Part | null): unknown }, parts: readonly Part[]): void;
