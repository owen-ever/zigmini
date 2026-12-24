import { expect } from "bun:test";
import type * as Native from "../../host/omo-bridge/agent-collaboration.ts";
import type * as Sessions from "../../src/agent/collaboration-session.ts";
import type * as Storage from "../../src/store.ts";
import type { CollaborationBinding } from "../../src/agent/collaboration-types.ts";
import { admissionWorld } from "./agent-collaboration-admission-world.ts";

export type ReservationModules = { readonly native: typeof Native; readonly sessions: typeof Sessions; readonly storage: typeof Storage };
function fixture(m: typeof Native, binding: CollaborationBinding = {
	convId: "target", agentId: "agent", lifecycleEpoch: 1, inputId: "peer", activationId: "activation",
	sessionPath: "/fixture/session", durableSessionId: "native", gatewayGeneration: "generation:1", definitionSha: "definition", ownerInputRevision: 0,
}) {
	const entries: Record<string, unknown>[] = [], handlers = new Map<string, (data: unknown) => unknown>();
	const manager = { getSessionId: () => binding.durableSessionId, getSessionFile: () => binding.sessionPath,
		getEntries: (): readonly unknown[] | Promise<readonly unknown[]> => entries, getLeafId: () => entries.at(-1)?.id ?? null };
	const control = m.registerAgentCollaboration({ sessionKind: "interactive", sessionContext: { zgw_role: "agent", zgw_agent: "agent", zgw_conv: binding.convId },
		rpc: { handle(name, handler) { handlers.set(name, handler); } }, registerTool() {} });
	if (!control) throw new TypeError("fixture_registration_missing");
	control.start({ sessionManager: manager }); control.applied({ definitionSha: binding.definitionSha, fingerprint: "fingerprint" });
	const ticket = { identity: { role: "agent" as const, agentId: binding.agentId, convId: binding.convId, convEpoch: 1,
		lifecycleEpoch: binding.lifecycleEpoch, sessionPath: binding.sessionPath, durableSessionId: binding.durableSessionId,
		sessionIncarnation: "incarnation", gatewayGeneration: binding.gatewayGeneration, inputId: binding.inputId,
		activationId: binding.activationId, toolCallId: "binding", logicalCallId: "binding" }, binding,
		requestId: "request", rootId: "root", secret: "c".repeat(64), inputEvidence: "client_entry", reservationId: "reservation" };
	const { reservationId: _reservation, ...ordinary } = ticket;
	const owner = { ...ordinary, requestId: null, rootId: null,
		identity: { ...ticket.identity, activationId: null, inputId: "owner" },
		binding: { ...binding, inputId: "owner", activationId: null, ownerInputRevision: 1 } };
	const reservation = (action: "arm" | "release", input = ticket) => control.reservation({
		action, reservationId: input.reservationId, identity: input.identity });
	return { control, handlers, entries, manager, ticket, owner, reservation };
}

export const RESERVATION_GUARDS = [
	{
		name: "R1 exact unsent release preserves owner and permits only a fresh reservation",
		async run({ native }: ReservationModules) {
			// Given: native installed the peer reservation, then an actual owner binding replaced it.
			const f = fixture(native); f.control.bind(f.ticket); f.control.bind(f.owner);
			const owner = f.control.identity();
			// When: the exact never-armed reservation is released (work 0d5f1d7d: the release awaits its session read).
			expect(await f.reservation("release")).toEqual({ inputId: "peer", state: "released" });
			// Then: owner identity is untouched; the old ticket is dead, but a fresh ticket can bind the same input.
			expect(f.control.identity()).toEqual(owner);
			expect(() => f.control.bind(f.ticket)).toThrow("binding_conflict");
			expect(() => f.control.bind({ ...f.ticket, reservationId: "next" })).not.toThrow();
		},
	},
	{
		name: "R1 armed but unconsumed or unknown input cannot be released or rebound",
		async run({ native }: ReservationModules) {
			// Given: the dispatch arm crossed native, but no consumed entry or ACK is available.
			const f = fixture(native); f.control.bind(f.ticket); await f.reservation("arm"); f.control.bind(f.owner);
			// When: release attempts to mistake an empty transcript for never dispatched.
			await expect(f.reservation("release")).rejects.toThrow("reservation_conflict");
			// Then: the retired client input is still unavailable, even under a new reservation token.
			expect(() => f.control.bind({ ...f.ticket, reservationId: "next" })).toThrow("binding_conflict");
			expect(f.control.identity()?.inputId).toBe("owner");
		},
	},
	{
		name: "R1 an arm during the session read of a release decides, and the release is refused",
		async run({ native }: ReservationModules) {
			// Given: a release that waits for its session read (engine 5.1.188 reads entries asynchronously).
			const f = fixture(native), read = Promise.withResolvers<readonly unknown[]>(); f.control.bind(f.ticket);
			f.manager.getEntries = () => read.promise;
			const release = f.reservation("release");
			// When: the dispatch arms the same reservation before the read answers.
			expect(await f.reservation("arm")).toEqual({ inputId: "peer", state: "armed" });
			read.resolve([]);
			// Then: the armed input keeps its binding.
			await expect(release).rejects.toThrow("reservation_conflict");
			expect(f.control.identity()?.inputId).toBe("peer");
		},
	},
	{
		name: "R1 persisted input cannot be released even without a dispatch arm",
		async run({ native }: ReservationModules) {
			// Given: a native entry was observed for the reserved client identity.
			const f = fixture(native); f.control.bind(f.ticket);
			f.entries.push({ id: "actual-unit-entry", type: "message", message: { role: "user", clientInputId: "peer" } });
			f.control.bind(f.owner);
			// When: release arrives for that reservation.
			await expect(f.reservation("release")).rejects.toThrow("reservation_conflict");
			// Then: persisted identity remains retired.
			expect(() => f.control.bind({ ...f.ticket, reservationId: "next" })).toThrow("binding_conflict");
		},
	},
	{
		name: "R1 foreign identity cannot release a reservation or alter current owner",
		async run({ native }: ReservationModules) {
			// Given: an unarmed retired peer and a current owner.
			const f = fixture(native); f.control.bind(f.ticket); f.control.bind(f.owner);
			const owner = f.control.identity();
			// When: a foreign conversation supplies the right reservation selector with the wrong identity.
			await expect(f.control.reservation({ action: "release", reservationId: "reservation",
				identity: { ...f.ticket.identity, convId: "foreign" } })).rejects.toThrow("reservation_conflict");
			// Then: neither binding is changed or made reusable.
			expect(f.control.identity()).toEqual(owner);
			expect(() => f.control.bind({ ...f.ticket, reservationId: "next" })).toThrow("binding_conflict");
		},
	},
	{
		name: "R1 released peer identity cannot be repurposed as owner",
		async run({ native }: ReservationModules) {
			// Given: a legitimately released peer reservation.
			const f = fixture(native); f.control.bind(f.ticket); await f.reservation("release");
			// When: the same client input is proposed as an owner input.
			expect(() => f.control.bind({ ...f.owner, reservationId: "owner-reservation",
				identity: { ...f.owner.identity, inputId: "peer" }, binding: { ...f.owner.binding, inputId: "peer" } })).toThrow("binding_conflict");
			// Then: the legitimate peer can still reserve its original identity.
			expect(() => f.control.bind({ ...f.ticket, reservationId: "next" })).not.toThrow();
		},
	},
	{
		name: "R1 reservation grants no tool capability before arm",
		async run({ native }: ReservationModules) {
			// Given: a reserved native input exists, but the gateway has not armed dispatch.
			const f = fixture(native); f.control.bind(f.ticket);
			f.entries.push({ id: "actual-unit-entry", type: "message", message: { role: "user", clientInputId: "peer" } });
			await f.control.observeClientInput();
			// When: native tries to capture its collaboration capability.
			expect(() => f.control.capture()).toThrow("binding_unarmed");
			// Then: only the explicit dispatch arm permits capture.
			await f.reservation("arm"); expect(f.control.capture().identity.inputId).toBe("peer");
		},
	},
	...([false, true] as const).map(commitBeforeThrow => ({
		name: `R1 gateway release follows durable claim evidence when committed=${commitBeforeThrow}`,
		async run({ native, sessions, storage }: ReservationModules) {
			// Given: actual Store admission and the production native controller behind a wire-level unit lease.
			const w = admissionWorld(storage), item = w.enqueue("r1"), f = fixture(native, w.target);
			const lease = { sessionId: "handle", durableId: w.target.durableSessionId, sessionPath: w.target.sessionPath,
				agentId: w.target.agentId, incarnation: "incarnation", generation: w.target.gatewayGeneration, ownerInputRevision: 0,
				convEpoch: 1, current: () => true, async rpc(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
					switch (type) {
						case "get_state": return { sessionId: w.target.durableSessionId, sessionFile: w.target.sessionPath };
						case "list_sessions": return { sessions: [{ sessionId: "handle", sessionPath: w.target.sessionPath, status: "open" }] };
						case "extension_request": {
							const handler = f.handlers.get(String(params.name));
							if (!handler) throw new TypeError("fixture_handler_missing");
							return handler(params.data);
						}
						default: throw new TypeError("fixture_rpc_unexpected");
					}
				} };
			const service = new sessions.CollaborationSessions({ collaborationSession: () => lease }, w.store);
			try {
				// When: a callback fails before or after its durable transaction committed.
				await expect(service.bind("target", item.activation.inputId, { activationId: item.activation.id,
					requestId: item.request.id, rootId: item.request.rootId, claim(binding) {
						if (commitBeforeThrow) w.store.admitAgentInput(item.input, binding, w.gate);
						throw new Error("fixture_claim_failure");
					} })).rejects.toThrow("fixture_claim_failure");
				if (commitBeforeThrow) expect(f.control.identity()?.inputId).toBe(item.activation.inputId);
				// Then: only the definitely queued input gets a second reservation; no committed input is replayed.
				const again = service.bind("target", item.activation.inputId, { activationId: item.activation.id,
					requestId: item.request.id, rootId: item.request.rootId,
					claim(binding) { w.store.admitAgentInput(item.input, binding, w.gate); } });
				if (commitBeforeThrow) await expect(again).rejects.toThrow("binding_conflict");
				else await expect(again).resolves.toBeUndefined();
				expect(w.store.getAgentActivation(item.activation.id)?.state).toBe("attempted");
			} finally { w.close(); }
		},
	})),
] satisfies readonly { readonly name: string; readonly run: (modules: ReservationModules) => void | Promise<void> }[];
