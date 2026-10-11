export function panelShortcut(ev: Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "isComposing">, textSelected?: boolean): "events" | "inbox" | null;
export function hasTextSelection(selection: Pick<Selection, "rangeCount" | "isCollapsed"> | null, active: { selectionStart?: number | null; selectionEnd?: number | null } | null): boolean;
