/** A move of a part as the browser tells it (Element.getAnimations): one that glides the part names the property it moves. */
export interface PartMove { readonly transitionProperty?: string; readonly finished: Promise<unknown> }

/** Runs `after` when the picture of a part that has just closed is gone: at once where nothing glides. */
export function whenGone(part: { getAnimations?(): readonly PartMove[] }, after: () => void): void;
