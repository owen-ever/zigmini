export type OrderedRow = { dataset: Record<string, string | undefined>; parentNode: unknown; previousElementSibling: OrderedRow | null };
export type OrderedList = {
	lastElementChild: OrderedRow | null;
	removeChild(row: OrderedRow): unknown;
	appendChild(row: OrderedRow): unknown;
	insertBefore(row: OrderedRow, before: OrderedRow | null): unknown;
};
export function rowOrder(el: { dataset?: Record<string, string | undefined> }): number | null;
export function placeRow(list: OrderedList, row: OrderedRow, order: number | null): void;
export function unseenEvents<E extends { seq?: number }>(events: readonly E[], seen: ReadonlySet<number>): E[];
