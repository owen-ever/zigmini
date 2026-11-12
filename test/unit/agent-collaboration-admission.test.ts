import { test } from "bun:test";
import * as storage from "../../src/store.ts";
import { GUARDS } from "./agent-collaboration-admission.guards.ts";
import * as native from "../../host/omo-bridge/agent-collaboration.ts";
import * as sessions from "../../src/agent/collaboration-session.ts";
import { RESERVATION_GUARDS, type ReservationModules } from "../fixtures/agent-collaboration-admission-reservations.ts";

const modules: typeof storage = process.env.ADMISSION_MUTATION_SOURCE
	? await import(`${process.env.ADMISSION_MUTATION_SOURCE}/store.ts`) : storage;
for (const guard of GUARDS) test(guard.name, () => guard.run(modules));
const reservationModules: ReservationModules = {
	storage: modules,
	native: process.env.ADMISSION_MUTATION_NATIVE ? await import(process.env.ADMISSION_MUTATION_NATIVE) : native,
	sessions: process.env.ADMISSION_MUTATION_SOURCE ? await import(`${process.env.ADMISSION_MUTATION_SOURCE}/agent/collaboration-session.ts`) : sessions,
};
for (const guard of RESERVATION_GUARDS) test(guard.name, () => guard.run(reservationModules));
