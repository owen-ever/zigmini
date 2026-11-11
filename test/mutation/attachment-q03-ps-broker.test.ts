import { expect, test } from "bun:test";
import { randomInt } from "node:crypto";
import { enumerateMutants, sampleMutants, type MutationOperator } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/q03-ps-broker.py";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);

const driver = `
import dataclasses,json,os,sys,types
source=json.loads(sys.stdin.read())["source"]
module=types.ModuleType("q03_broker_mutation")
sys.modules[module.__name__]=module
exec(compile(source,"<q03-broker>","exec"),module.__dict__)
assert module.authenticated("a"*64,"a"*64)
assert not module.authenticated("b"*64,"a"*64)
assert not module.authenticated(None,"a"*64)
assert module.valid_args(["-o","stat=,lstart=","-p","123"])==("stat=,lstart=",123)
assert module.valid_args(["-o","unapproved","-p","123"]) is None
assert module.valid_args(["-o","stat=","-p","0"]) is None
owner=module.process_info(os.getpid())
assert owner is not None
assert module.belongs_to(os.getpid(),owner)
assert not module.belongs_to(os.getpid(),dataclasses.replace(owner,start_seconds=owner.start_seconds+1))
assert module.authorized_registration(owner,owner)
assert not module.authorized_registration(owner,dataclasses.replace(owner,start_seconds=owner.start_seconds+1))
probed=[]
def observe(pid):
    probed.append(pid)
    return None
module.process_info=observe
assert not module.belongs_to(os.getppid(),owner)
assert not probed
owned_target=module.Process(4242,owner.pid,owner.uid,10,20)
reused_target=module.Process(4242,1,owner.uid,99,88)
target_reads=[owned_target,reused_target,reused_target]
def changing_info(pid):
    if pid==owner.pid:
        return owner
    if pid==4242:
        return target_reads.pop(0)
    return None
module.process_info=changing_info
assert hasattr(module,"owned_process")
before=module.owned_process(4242,owner)
assert before==owned_target
assert module.process_info(4242)!=before
`;

async function run(source: string): Promise<{ readonly exit: number; readonly assertion: boolean }> {
	const child = Bun.spawn(["/Library/Developer/CommandLineTools/usr/bin/python3", "-B", "-c", driver], {
		stdin: "pipe", stdout: "pipe", stderr: "pipe",
		env: { HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, PATH: "/usr/bin:/bin", LANG: "C" },
		signal: AbortSignal.timeout(10_000),
	});
	child.stdin.write(JSON.stringify({ source }));
	child.stdin.end();
	const [exit, stdout, stderr] = await Promise.all([
		child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
	]);
	if (stdout.trim()) throw new Error("unexpected_broker_guard_output");
	if (exit !== 0 && !/AssertionError/.test(stderr)) {
		throw new Error(`broker_guard_execution_failed:${stderr.replaceAll(process.env.HOME ?? "\0", "~").slice(0, 1200)}`);
	}
	return { exit, assertion: /AssertionError/.test(stderr) };
}

test("Q03 ps broker detects seeded authorization mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/q03-ps-broker.py", import.meta.url)).text();
	expect(await run(source)).toEqual({ exit: 0, assertion: false });
	const operators: readonly MutationOperator[] = [
		{ name: "skip-token", pattern: /return isinstance\(value, str\) and hmac\.compare_digest\(value, token\)/g, replace: () => "return True" },
		{ name: "allow-format", pattern: /form not in FORMATS/g, replace: () => "False" },
		{ name: "skip-owner-identity", pattern: /info == owner/g, replace: () => "True" },
		{ name: "reprobe-target", pattern: /return target if info == owner else None/g, replace: () => "return process_info(pid) if info == owner else None" },
		{ name: "allow-registration", pattern: /return peer == owner or belongs_to\(peer\.pid, owner\)/g, replace: () => "return True" },
		{ name: "inspect-runner", pattern: /if current == os\.getppid\(\):/g, replace: () => "if False:" },
	];
	const candidates = enumerateMutants([{ file, anchor: "class Process", lines: 75 }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 6);
	expect(sample).toHaveLength(6);
	const results = [];
	for (const mutant of sample) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		const result = await run(lines.join("\n"));
		results.push({ id: mutant.id, killed: result.exit !== 0 && result.assertion });
	}
	console.log("Q03_PS_BROKER_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
