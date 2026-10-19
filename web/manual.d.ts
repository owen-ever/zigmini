export type ManualLang = "ko" | "en";
export declare const MANUAL_PATH: string;
export declare const MANUAL_MISSING_TEXT: string;
export declare function manualUrl(lang: string): string;
export declare function otherLang(lang: string): ManualLang;
export declare function manualLinkLang(href: string | null | undefined): ManualLang | null;
export declare function manualFailureText(status: number): string;
