export const REQUESTS_PATH: string;
export const ARTIFACTS_PATH: string;
export const REQUEST_STATES: readonly RequestState[];
export const TERMINAL_STATES: readonly RequestState[];

export type RequestState = "queued" | "running" | "waiting_peer" | "waiting_owner" | "result_preparing" | "completed" | "failed" | "interrupted" | "cancel_requested" | "cancelled" | "unresolved_delivery" | "version_conflict";
export type RequestKind = "task" | "question";
export type StateTone = "ok" | "busy" | "warn" | "danger";

export interface CardActor { readonly kind: "main" | "agent"; readonly id: string | null }
export interface ResultFile { readonly artifactId: string; readonly name: string; readonly bytes: number | null; readonly sha256: string | null; readonly mediaType: string | null }
export interface CardResult { readonly resultId: string | null; readonly text: string; readonly files: ResultFile[] }
/** One request as the open conversation knows it from its events and the owner listing. */
export interface Card {
	readonly requestId: string;
	readonly rootId: string | null;
	readonly kind: RequestKind | null;
	readonly text: string | null;
	readonly files: string[];
	readonly actor: CardActor | null;
	/** The recipient agent of a sent request, from the owner listing; null until listed (F3 D5). */
	readonly targetAgent: string | null;
	readonly outgoing: boolean | null;
	readonly seq: number | null;
	readonly ts: string | null;
	readonly state: string | null;
	readonly revision: number | null;
	readonly resultId: string | null;
	readonly result: CardResult | null;
	readonly replied: boolean;
	readonly blocked: string | null;
	readonly deliveryUnknown: boolean;
	readonly listed: boolean;
}
export type Cards = Map<string, Card>;

export interface StoredEventLike { readonly type: string; readonly seq?: number; readonly ts?: string; readonly conv?: string; readonly data?: unknown }
export interface EventOutcome { readonly cards: Cards; readonly requestId: string | null; readonly change: "created" | "updated" | null; readonly notice: string | null }

/** True for the gateway's C-4 `notice {kind:"collaboration",requestId,direction}`, which the card already shows. */
export function isCollaborationFallback(event: StoredEventLike | null | undefined): boolean;

export interface CardNote { readonly text: string; readonly error: boolean }
export interface CardView {
	readonly requestId: string;
	readonly outgoing: boolean;
	readonly from: string;
	readonly to: string;
	readonly ts: string | null;
	readonly title: string;
	readonly kind: RequestKind | null;
	readonly kindLabel: string | null;
	readonly state: string | null;
	readonly stateLabel: string;
	readonly tone: StateTone;
	readonly uncertain: boolean;
	readonly text: string;
	readonly inputs: { readonly artifactId: string; readonly name: string; readonly bytes: null; readonly sha256: null }[];
	readonly result: { readonly text: string; readonly files: (ResultFile & { readonly size: string })[] } | null;
	readonly replied: boolean;
	readonly cancellable: boolean;
	readonly notes: CardNote[];
}
/** `unnamedAgent`: how a card names an agent the list does not carry; without it, as a deleted agent. */
export interface CardContext { readonly agents: readonly { readonly id: string; readonly name: string }[] | null; readonly agentId: string | null; readonly mainName: string; readonly unnamedAgent?: string | null }

export interface ApiRequest { readonly method: string; readonly path: string; readonly headers?: Record<string, string>; readonly body?: string }
export interface CancelOutcome { readonly ok: boolean; readonly state: string | null; readonly revision: number | null; readonly line: string }
export interface Outcome { readonly ok: boolean; readonly line: string }
export interface TargetOption { readonly id: string; readonly name: string; readonly checked: boolean; readonly missing: boolean | null }
export interface FileOriginTag { readonly origin: "user-upload" | "collaboration-copy"; readonly text: string; readonly tip: string }

export function isTerminal(state: unknown): boolean;
export function emptyCards(): Cards;
export function applyCollaborationEvent(cards: Cards, event: StoredEventLike): EventOutcome;
export function mergeRequestListing(cards: Cards, listing: unknown): { readonly cards: Cards; readonly changed: string[] };
/** A cancel receipt cancelOutcome accepted, applied through the request revision fence: an older receipt changes nothing. */
export function applyRequestReceipt(cards: Cards, requestId: string, receipt: unknown): { readonly cards: Cards; readonly changed: boolean };
export function stateTone(state: string | null): StateTone;
export function stateLabel(state: string | null): string;
export function cardView(card: Card, ctx: CardContext): CardView;
export function cancelRequest(card: Card | null | undefined): ApiRequest | null;
export function listingRequest(conv: string): ApiRequest;
export function artifactPath(artifactId: string): string;
/** `requestId` is the card the cancel was sent for; a receipt naming another request is a refusal for that card. */
export function cancelOutcome(status: number, body: unknown, requestId?: string | null): CancelOutcome;
export function downloadOutcome(name: string, status: number, body: unknown, digests: { readonly expected: string | null; readonly header: string | null; readonly computed: string | null }): Outcome;
export function listingOutcome(status: number, body: unknown): Outcome;
export function targetOptions(agents: unknown, selfId: string | null, saved: unknown): { readonly loaded: boolean; readonly options: TargetOption[] };
export function fileOriginLabel(row: { readonly origin?: string | null } | null | undefined): FileOriginTag | null;
export function fileDeleteText(row: { readonly origin?: string | null } | null | undefined): string;
