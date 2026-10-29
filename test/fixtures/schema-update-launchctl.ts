#!/usr/bin/env bun
export {};
// Standalone PATH command for the owned-process QA service manager.
// No system launchctl fallback is allowed.
const url = process.env.ZGW_SCHEMA_SERVICE_URL;
const token = process.env.ZGW_SCHEMA_SERVICE_TOKEN;
if (!url || !token || !url.startsWith("http://127.0.0.1:")) throw new Error("owned_service_environment_required");
const response = await fetch(url, {
	method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
	body: JSON.stringify(process.argv.slice(2)), signal: AbortSignal.timeout(60_000),
});
if (!response.ok) throw new Error(`owned_service_http_${response.status}`);
const result: { code: number; stdout: string; stderr: string } = await response.json();
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exit(result.code);
