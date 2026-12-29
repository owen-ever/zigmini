/** Draws the logo beside the name in `el`, which keeps the name as its text; it follows the colours of the page. */
export function mountLogo(el: HTMLElement, page: { readonly win: Window & typeof globalThis; readonly random?: () => number }): void;
