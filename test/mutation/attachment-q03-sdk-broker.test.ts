import { expect, test } from "bun:test";
import { randomInt } from "node:crypto";
import { enumerateMutants, sampleMutants, type MutationOperator } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/q03-sdk-broker.py";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);

const driver = `
import json,os,sys,tempfile,types
source=json.loads(sys.stdin.read())["source"]
module=types.ModuleType("q03_sdk_broker_mutation")
sys.modules[module.__name__]=module
exec(compile(source,"<q03-sdk-broker>","exec"),module.__dict__)
root=os.path.realpath(tempfile.gettempdir())
relay="http://127.0.0.1:12345/synthetic"
env={"HOME":root,"TMPDIR":root,"CLAUDE_CODE_TMPDIR":root,"CLAUDE_TMPDIR":root,
     "ANTHROPIC_BASE_URL":relay,"CLAUDE_CODE_OAUTH_TOKEN":"synthetic",
     "ENABLE_TOOL_SEARCH":"false","CLAUDE_CODE_DISABLE_TERMINAL_TITLE":"1"}
base={"command":"/usr/bin/sandbox-exec","profile":"synthetic-profile","binary":"/synthetic-cli","args":[],"cwd":root,"env":env}
def valid(value):return module.valid_launch(value,root,"/synthetic-cli",relay,"synthetic-profile")
assert valid(base)
assert not valid({**base,"profile":"other"})
assert not valid({**base,"binary":"/other"})
assert not valid({**base,"cwd":"/"})
assert not valid({**base,"env":{**env,"ANTHROPIC_API_KEY":"forbidden"}})
assert not valid({**base,"env":{**env,"ANTHROPIC_BASE_URL":"https://example.test"}})
assert not valid({**base,"env":{**env,"HOME":"/"}})
assert not valid({**base,"env":{**env,"TMPDIR":"/"}})
assert not valid({**base,"env":{**env,"ENABLE_TOOL_SEARCH":"true"}})
assert not valid({**base,"env":{**env,"CLAUDE_CODE_DISABLE_TERMINAL_TITLE":"0"}})
a,b=os.pipe();c,d=os.pipe();e,f=os.pipe();regular=os.open("/dev/null",os.O_RDONLY)
try:
    assert module.valid_fds([a,d,f])
    assert not module.valid_fds([b,d,f])
    assert not module.valid_fds([regular,d,f])
    assert not module.valid_fds([a,d])
finally:
    for fd in (a,b,c,d,e,f,regular):os.close(fd)
`;

async function run(source: string, program = driver): Promise<{ readonly exit: number; readonly assertion: boolean; readonly lockViolation?: true }> {
	const child = Bun.spawn(["/Library/Developer/CommandLineTools/usr/bin/python3", "-B", "-c", program], {
		stdin: "pipe", stdout: "pipe", stderr: "pipe",
		env: { HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, PATH: "/usr/bin:/bin", LANG: "C" },
		signal: AbortSignal.timeout(10_000),
	});
	child.stdin.write(JSON.stringify({ source }));
	child.stdin.end();
	const [exit, stdout, stderr] = await Promise.all([
		child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
	]);
	if (stdout.trim()) throw new Error("unexpected_sdk_guard_output");
	if (stderr.includes("received_fd_leaked")) console.log("Q03_SDK_RECEIVE_FAILURE received_fd_leaked");
	if (stderr.includes("late_spawn_started")) console.log("Q03_SDK_SHUTDOWN_FAILURE late_spawn_started");
	if (stderr.includes("incorrect_spawn_set")) console.log("Q03_SDK_SHUTDOWN_FAILURE incorrect_spawn_set");
	if (stderr.includes("launch_lock_not_held")) console.log("Q03_SDK_SHUTDOWN_FAILURE launch_lock_not_held");
	if (stderr.includes("main_not_done")) console.log("Q03_SDK_SHUTDOWN_FAILURE main_not_done");
	if (stderr.includes("spawn_not_done")) console.log("Q03_SDK_SHUTDOWN_FAILURE spawn_not_done");
	const setupFailure = /AssertionError: (shutdown_setup_[A-Za-z0-9_,]+)/.exec(stderr);
	if (setupFailure) console.log(`Q03_SDK_SHUTDOWN_FAILURE ${setupFailure[1]}`);
	if (program === shutdownDriver && stderr.includes("AssertionError")) {
		const frames = stderr.split("\n").filter((line) => /File "<string>"|AssertionError/.test(line));
		console.log("Q03_SDK_SHUTDOWN_TRACE", JSON.stringify(frames));
	}
	if (exit !== 0 && !/AssertionError/.test(stderr)) {
		throw new Error(`sdk_guard_execution_failed:${stderr.replaceAll(process.env.HOME ?? "\0", "~").slice(0, 1200)}`);
	}
	return { exit, assertion: /AssertionError/.test(stderr), ...(stderr.includes("launch_lock_not_held") ? { lockViolation: true as const } : {}) };
}

test("Q03 SDK broker detects seeded launch and descriptor mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/q03-sdk-broker.py", import.meta.url)).text();
	expect(await run(source)).toEqual({ exit: 0, assertion: false });
	const operators: readonly MutationOperator[] = [
		{ name: "allow-env", pattern: /key in ALLOWED_ENV/g, replace: () => "True" },
		{ name: "allow-profile", pattern: /value\.get\("profile"\) != profile/g, replace: () => "False" },
		{ name: "allow-file-fd", pattern: /not \(stat\.S_ISFIFO\(mode\) or stat\.S_ISSOCK\(mode\)\)/g, replace: () => "False" },
		{ name: "allow-wrong-direction", pattern: /access != \(os\.O_RDONLY if index == 0 else os\.O_WRONLY\)/g, replace: () => "False" },
		{ name: "allow-relay", pattern: /env\.get\("ANTHROPIC_BASE_URL"\) == relay/g, replace: () => "True" },
		{ name: "allow-tool-search", pattern: /env\.get\("ENABLE_TOOL_SEARCH"\) == "false"/g, replace: () => "True" },
		{ name: "allow-title", pattern: /env\.get\("CLAUDE_CODE_DISABLE_TERMINAL_TITLE"\) == "1"/g, replace: () => "True" },
		{ name: "allow-home", pattern: /and under\(home, root\)/g, replace: () => "and True" },
	];
	const candidates = enumerateMutants([{ file, anchor: "def valid_fds", lines: 45 }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 5);
	expect(sample).toHaveLength(5);
	const results = [];
	for (const mutant of sample) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		const result = await run(lines.join("\n"));
		results.push({ id: mutant.id, killed: result.exit !== 0 && result.assertion });
	}
	console.log("Q03_SDK_BROKER_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});

const receiveDriver = `
import array,errno,json,os,socket,sys,types
source=json.loads(sys.stdin.read())["source"]
module=types.ModuleType("q03_sdk_receive_mutation")
sys.modules[module.__name__]=module
exec(compile(source,"<q03-sdk-broker>","exec"),module.__dict__)
def rights(fds):
    return [(socket.SOL_SOCKET,socket.SCM_RIGHTS,array.array("i",fds).tobytes())]
class Segments:
    def __init__(self,segments):self.segments=iter(segments)
    def recvmsg(self,*_args):
        item=next(self.segments)
        if isinstance(item,Exception):raise item
        return item
sender,receiver=socket.socketpair();original,writer=os.pipe();delivered=[]
try:
    sender.sendmsg([b'{"x":1}\\n'],rights([original]))
    value,delivered=module.receive(receiver)
    assert value=={"x":1}
    assert len(delivered)==1
    assert os.fstat(delivered[0]).st_ino==os.fstat(original).st_ino
finally:
    for fd in delivered:os.close(fd)
    os.close(original);os.close(writer);sender.close();receiver.close()
read_fd,write_fd=os.pipe()
try:
    conn=Segments([(b"{",rights([read_fd]),0,None),socket.timeout("synthetic")])
    try:module.receive(conn)
    except socket.timeout:pass
    else:raise AssertionError("receive_error_not_propagated")
    try:os.fstat(read_fd)
    except OSError as error:assert error.errno==errno.EBADF
    else:raise AssertionError("received_fd_leaked")
finally:
    try:os.close(read_fd)
    except OSError as error:
        if error.errno!=errno.EBADF:raise
    os.close(write_fd)
readers=[];writers=[];delivered=[]
try:
    for _ in range(4):
        a,b=os.pipe();readers.append(a);writers.append(b)
    conn=Segments([(b'{"x":',rights(readers[:3]),0,None),(b'1}\\n',rights(readers[3:]),0,None)])
    value,delivered=module.receive(conn)
    assert value is None
    assert delivered==readers
finally:
    for fd in readers+writers:os.close(fd)
`;

test("Q03 SDK broker detects receive cleanup and descriptor-limit mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/q03-sdk-broker.py", import.meta.url)).text();
	expect(await run(source, receiveDriver)).toEqual({ exit: 0, assertion: false });
	const operators: readonly MutationOperator[] = [
		{ name: "skip-error-cleanup", pattern: /if not transferred:/g, replace: () => "if False:" },
		{ name: "skip-fd-limit", pattern: /len\(fds\) > 3/g, replace: () => "False" },
	];
	const candidates = enumerateMutants([{ file, anchor: "def receive", lines: 55 }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 1);
	expect(sample).toHaveLength(1);
	const mutant = sample[0];
	if (!mutant) throw new Error("missing_receive_mutant");
	const lines = source.split("\n");
	expect(lines[mutant.line - 1]).toBe(mutant.before);
	lines[mutant.line - 1] = mutant.after;
	const result = await run(lines.join("\n"), receiveDriver);
	const killed = result.exit !== 0 && result.assertion;
	console.log("Q03_SDK_RECEIVE_MUTATION", JSON.stringify({
		seed, candidates: candidates.length, sampled: 1, results: [{ id: mutant.id, killed }], excluded: [],
	}));
	expect(killed).toBe(true);
});

const shutdownDriver = `
import errno,json,os,sys,tempfile,threading,types
source=json.loads(sys.stdin.read())["source"]
assert source.count("lock = threading.RLock()")==1
source=source.replace("lock = threading.RLock()","lock = observed_lock",1)
observed_lock=threading.RLock()
module=types.ModuleType("q03_sdk_shutdown_mutation")
module.observed_lock=observed_lock
sys.modules[module.__name__]=module
exec(compile(source,"<q03-sdk-broker>","exec"),module.__dict__)
module.print=lambda *_args,**_kwargs:None
root=os.path.realpath(tempfile.gettempdir())
module.__file__=os.path.join(root,"q03-sdk-broker.py")
os.chmod(root,0o700)
path=os.path.join(root,"shutdown.sock")
os.environ.update({"ATTACHMENT_Q03_SDK_TOKEN":"f"*64,"ATTACHMENT_Q03_SDK_ROOT":root,
    "ATTACHMENT_Q03_SDK_BINARY":"/bin/true","ATTACHMENT_Q03_SDK_RELAY":"synthetic",
    "ATTACHMENT_Q03_SDK_PROFILE":"synthetic"})
sys.argv=["broker",path]
registered=threading.Event();entered=threading.Event();release=threading.Event();lock_violation=threading.Event()
main_done=threading.Event();normal_done=threading.Event();spawn_done=threading.Event();launches=[];outcome=[]
runner=os.getppid();uid=os.getuid()
class Info:
    def __init__(self,pid,parent):self.pid=pid;self.parent=parent;self.uid=uid
owner=Info(101,102)
def process_info(pid):
    if pid==101:return owner
    if pid==102:return Info(102,runner)
    return None
class Loader:
    def exec_module(self,value):
        value.process_info=process_info
        value.authenticated=lambda supplied,token:True
        value.belongs_to=lambda peer,registered_owner:True
class Connection:
    def __init__(self,tag):self.tag=tag;self.op="register" if tag=="register" else "spawn";self.responses=[]
    def settimeout(self,_seconds):pass
    def getsockopt(self,*_args):return (101).to_bytes(4,sys.byteorder,signed=True)
    def sendall(self,data):
        self.responses.append(json.loads(data))
        if self.op=="register":registered.set()
    def recv(self,_size):return b""
    def shutdown(self,_how):pass
    def close(self):
        if self.tag=="normal":normal_done.set()
        if self.tag=="late":spawn_done.set()
register_conn=Connection("register");normal_conn=Connection("normal");spawn_conn=Connection("late")
all_fds=[];owned_fds={}
for tag in ("normal","late"):
    input_read,input_write=os.pipe();output_read,output_write=os.pipe();error_read,error_write=os.pipe()
    owned_fds[tag]=[input_read,output_write,error_write]
    all_fds.extend([input_read,input_write,output_read,output_write,error_read,error_write])
class StopLoop(Exception):pass
class Server:
    def __init__(self):self.count=0
    def bind(self,name):open(name,"a").close()
    def listen(self,_count):pass
    def close(self):pass
    def accept(self):
        self.count+=1
        if self.count==1:return register_conn,None
        if self.count==2:
            assert registered.wait(5)
            return normal_conn,None
        if self.count==3:
            assert normal_done.wait(5)
            return spawn_conn,None
        assert entered.wait(5)
        raise StopLoop()
class Child:
    pid=12345
    def poll(self):return 0
    def wait(self,timeout=None):return 0
def fake_popen(args,**_kwargs):
    if not observed_lock._is_owned():lock_violation.set()
    launches.append(args[-1])
    return Child()
def delayed_launch(value,*_args):
    if value["case"]=="late":
        entered.set()
        if not release.wait(5):raise AssertionError("launch_release_missing")
    return True
module.socket.socket=lambda *_args:Server()
module.importlib.util.spec_from_file_location=lambda name,path:types.SimpleNamespace(name=name,loader=Loader())
module.importlib.util.module_from_spec=lambda spec:types.ModuleType(spec.name)
module.receive=lambda conn:({"op":conn.op,"case":conn.tag,"token":"synthetic","env":{},"args":[conn.tag],"cwd":root},
    owned_fds[conn.tag] if conn.op=="spawn" else [])
module.valid_fds=lambda _fds:True
module.valid_launch=delayed_launch
module.subprocess.Popen=fake_popen
def drive():
    try:outcome.append("return_"+str(module.main()))
    except StopLoop:outcome.append("expected")
    except Exception as error:outcome.append(type(error).__name__)
    finally:main_done.set()
thread=threading.Thread(target=drive,daemon=True)
thread.start()
try:
    assert main_done.wait(2),"main_not_done"
    assert outcome==["expected"],"shutdown_setup_"+",".join(outcome)
    release.set()
    assert spawn_done.wait(2),"spawn_not_done"
    assert not lock_violation.is_set(),"launch_lock_not_held"
    assert launches==["normal"],"incorrect_spawn_set"
    assert normal_conn.responses==[{"code":0}]
    assert spawn_conn.responses==[{"code":2}]
finally:
    registered.set()
    normal_done.set()
    entered.set()
    release.set()
    thread.join(timeout=2)
    assert not thread.is_alive()
    for fd in all_fds:
        try:os.close(fd)
        except OSError as error:
            if error.errno!=errno.EBADF:raise
`;

test("Q03 SDK broker rejects a delayed spawn after shutdown", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/q03-sdk-broker.py", import.meta.url)).text();
	expect(await run(source, shutdownDriver)).toEqual({ exit: 0, assertion: false });
	const operators: readonly MutationOperator[] = [
		{ name: "skip-shutdown-check", pattern: /if closing:/g, replace: () => "if False:" },
		{ name: "invert-shutdown-check", pattern: /if closing:/g, replace: () => "if not closing:" },
		{ name: "deny-all-spawns", pattern: /if closing:/g, replace: () => "if True:" },
		{ name: "wrong-launch-lock", pattern: /with lock:/g, replace: () => "with threading.Lock():" },
	];
	const candidates = enumerateMutants([
		{ file, anchor: "if closing:", lines: 1 },
		{ file, anchor: 'child_env = dict(request["env"])', lines: 2 },
	], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 1);
	expect(sample).toHaveLength(1);
	const mutant = sample[0];
	if (!mutant) throw new Error("missing_shutdown_mutant");
	const lines = source.split("\n");
	expect(lines[mutant.line - 1]).toBe(mutant.before);
	lines[mutant.line - 1] = mutant.after;
	const result = await run(lines.join("\n"), shutdownDriver);
	const killed = result.exit !== 0 && result.assertion;
	if (mutant.operator === "wrong-launch-lock") expect(result.lockViolation).toBe(true);
	console.log("Q03_SDK_SHUTDOWN_MUTATION", JSON.stringify({
		seed, candidates: candidates.length, sampled: 1, results: [{ id: mutant.id, killed }], excluded: [],
	}));
	expect(killed).toBe(true);
});

const reapDriver = `
import errno,json,os,signal,sys,tempfile,threading,types
source=json.loads(sys.stdin.read())["source"]
assert source.count("lock = threading.RLock()")==1
source=source.replace("lock = threading.RLock()","lock = observed_lock",1)
observed_lock=threading.RLock()
module=types.ModuleType("q03_sdk_reap_mutation")
module.observed_lock=observed_lock
sys.modules[module.__name__]=module
exec(compile(source,"<q03-sdk-broker>","exec"),module.__dict__)
module.print=lambda *_args,**_kwargs:None
root=os.path.realpath(tempfile.gettempdir())
module.__file__=os.path.join(root,"q03-sdk-broker.py")
os.chmod(root,0o700)
path=os.path.join(root,"reap.sock")
os.environ.update({"ATTACHMENT_Q03_SDK_TOKEN":"f"*64,"ATTACHMENT_Q03_SDK_ROOT":root,
    "ATTACHMENT_Q03_SDK_BINARY":"/bin/true","ATTACHMENT_Q03_SDK_RELAY":"synthetic",
    "ATTACHMENT_Q03_SDK_PROFILE":"synthetic"})
sys.argv=["broker",path]
registered=threading.Event();reaped_done=threading.Event();killed_done=threading.Event();main_done=threading.Event()
waiter_polled=threading.Event();kill_after_reap=threading.Event();kill_lock_violation=threading.Event();poll_after_reap=threading.Event()
runner=os.getppid();uid=os.getuid();children={};signals=[]
class Info:
    def __init__(self,pid,parent):self.pid=pid;self.parent=parent;self.uid=uid
owner=Info(101,102)
def process_info(pid):
    if pid==101:return owner
    if pid==102:return Info(102,runner)
    return None
class Loader:
    def exec_module(self,value):
        value.process_info=process_info
        value.authenticated=lambda supplied,token:True
        value.belongs_to=lambda peer,registered_owner:True
class Connection:
    def __init__(self,tag):self.tag=tag;self.op="register" if tag=="register" else "spawn";self.responses=[]
    def settimeout(self,_seconds):pass
    def getsockopt(self,*_args):return (101).to_bytes(4,sys.byteorder,signed=True)
    def sendall(self,data):
        self.responses.append(json.loads(data))
        if self.op=="register":registered.set()
    def recv(self,_size):
        if self.tag=="reaped":assert waiter_polled.wait(2),"waiter_poll_missing"
        return b""
    def shutdown(self,_how):pass
    def close(self):
        if self.tag=="reaped":reaped_done.set()
        if self.tag=="killed":killed_done.set()
register_conn=Connection("register");reaped_conn=Connection("reaped");killed_conn=Connection("killed")
all_fds=[];owned_fds={}
for tag in ("reaped","killed"):
    input_read,input_write=os.pipe();output_read,output_write=os.pipe();error_read,error_write=os.pipe()
    owned_fds[tag]=[input_read,output_write,error_write]
    all_fds.extend([input_read,input_write,output_read,output_write,error_read,error_write])
class StopLoop(Exception):pass
class Server:
    def __init__(self):self.count=0
    def bind(self,name):open(name,"a").close()
    def listen(self,_count):pass
    def close(self):pass
    def accept(self):
        self.count+=1
        if self.count==1:return register_conn,None
        if self.count==2:
            assert registered.wait(5)
            return reaped_conn,None
        if self.count==3:
            assert reaped_done.wait(5)
            return killed_conn,None
        assert killed_done.wait(5)
        raise StopLoop()
class Child:
    def __init__(self,tag,pid):
        self.tag=tag;self.pid=pid;self.reaped=False;self.killed=False;self.polls=0
    def poll(self):
        if not observed_lock._is_owned():
            kill_lock_violation.set()
            return None
        if self.reaped:
            poll_after_reap.set()
            return 0 if self.tag=="reaped" else -9
        self.polls+=1
        if self.tag=="reaped":
            if self.polls==1:
                waiter_polled.set()
                return None
            self.reaped=True
            return 0
        if self.killed:
            self.reaped=True
            return -9
        return None
    def wait(self,timeout=None):
        if not observed_lock._is_owned():
            kill_lock_violation.set()
        self.reaped=True
        waiter_polled.set()
        return 0 if self.tag=="reaped" else -9
def fake_popen(args,**_kwargs):
    tag=args[-1]
    pid=20001 if tag=="reaped" else 20002
    child=Child(tag,pid)
    children[pid]=child
    return child
def fake_killpg(pgid,sig):
    if not observed_lock._is_owned():kill_lock_violation.set()
    child=children.get(pgid)
    if child is None or child.reaped:kill_after_reap.set()
    else:child.killed=True
    signals.append((pgid,sig))
module.socket.socket=lambda *_args:Server()
module.importlib.util.spec_from_file_location=lambda name,path:types.SimpleNamespace(name=name,loader=Loader())
module.importlib.util.module_from_spec=lambda spec:types.ModuleType(spec.name)
module.receive=lambda conn:({"op":conn.op,"case":conn.tag,"token":"synthetic","env":{},"args":[conn.tag],"cwd":root},
    owned_fds[conn.tag] if conn.op=="spawn" else [])
module.valid_fds=lambda _fds:True
module.valid_launch=lambda *_args:True
module.subprocess.Popen=fake_popen
module.os.killpg=fake_killpg
outcome=[]
def drive():
    try:outcome.append("return_"+str(module.main()))
    except StopLoop:outcome.append("expected")
    except Exception as error:outcome.append(type(error).__name__)
    finally:main_done.set()
thread=threading.Thread(target=drive,daemon=True)
thread.start()
try:
    assert main_done.wait(3),"reap_main_not_done"
    assert outcome==["expected"],"reap_setup_"+",".join(outcome)
    assert not kill_lock_violation.is_set(),"kill_lock_not_held"
    assert not kill_after_reap.is_set(),"kill_after_reap"
    assert not poll_after_reap.is_set(),"poll_after_reap"
    assert signals==[(20002,signal.SIGKILL)],"unexpected_signals_"+json.dumps(signals)
    assert reaped_conn.responses==[{"code":0}]
    assert killed_conn.responses==[{"code":-9}]
finally:
    registered.set()
    reaped_done.set()
    killed_done.set()
    waiter_polled.set()
    thread.join(timeout=2)
    assert not thread.is_alive()
    for fd in all_fds:
        try:os.close(fd)
        except OSError as error:
            if error.errno!=errno.EBADF:raise
`;

test("Q03 SDK broker serializes child reaping and killpg under the shared lock", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/q03-sdk-broker.py", import.meta.url)).text();
	expect(await run(source, reapDriver)).toEqual({ exit: 0, assertion: false });
	const operators: readonly MutationOperator[] = [
		{ name: "wrong-terminate-lock", pattern: /with lock:/g, replace: () => "with threading.Lock():" },
		{ name: "skip-active-guard", pattern: /if target not in active:/g, replace: () => "if False:" },
		{ name: "skip-poll-before-kill", pattern: /if code is None:/g, replace: () => "if True:" },
		{ name: "skip-terminate-discard", pattern: /active\.discard\(target\)/g, replace: () => "pass" },
	];
	const candidates = enumerateMutants([{ file, anchor: "def terminate", lines: 18 }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 4);
	expect(sample).toHaveLength(4);
	const results = [];
	for (const mutant of sample) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		const result = await run(lines.join("\n"), reapDriver);
		results.push({ id: mutant.id, killed: result.exit !== 0 && result.assertion });
	}
	console.log("Q03_SDK_REAP_MUTATION", JSON.stringify({
		seed, candidates: candidates.length, sampled: sample.length, results, excluded: [],
	}));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
