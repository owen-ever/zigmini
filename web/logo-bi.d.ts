import type { LogoArt } from "./logo.js";
import type { LogoState } from "./logo-state.js";
export function drawBi(page: { readonly dark: boolean; readonly state: LogoState }): LogoArt;
