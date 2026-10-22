export interface TurnStatsEvent {
	readonly conv?: string;
	readonly type: string;
	readonly seq?: number;
	readonly data?: {
		readonly itemId?: unknown;
		readonly messageSeq?: unknown;
		readonly turnId?: unknown;
		readonly stats?: unknown;
	};
}
export interface StatsBody {
	readonly ownerDocument: { createElement(tag: string): StatsLine };
	querySelector(selector: string): unknown;
	appendChild(line: StatsLine): unknown;
}
export interface StatsLine {
	className: string;
	readonly dataset: Record<string, string | undefined>;
	setAttribute(name: string, value: string): void;
}
export function turnStatsLabel(stats: unknown): string;
export function createTurnStats(): {
	reset(conv: string): void;
	accept(event: TurnStatsEvent, body?: StatsBody): void;
};
