import { guardSpawn } from "./fixtures/isolated-home.ts";
import { PRODUCTION_INSTALL_ENV } from "./fixtures/production-env.ts";

// Loaded by bunfig.toml before every `bun test` file. Bug 255: a test that would start a gateway or a bridge on the
// installed gateway's home (~/.zigmini or the legacy home) fails before the child starts.
Object.assign(Bun, { spawn: guardSpawn(Bun.spawn), spawnSync: guardSpawn(Bun.spawnSync) });
// Bugs 306/309: no test child inherits the installed gateway's slot and file variables from a work session.
for (const key of PRODUCTION_INSTALL_ENV) delete process.env[key];
