"""F1-B5 (work 8a5b5044 final fix): rebuilds EVIDENCE/qa-index.json in place.

1. Every entry gets the source/input hashes the plan's verification strategy asks for:
   sourceSha        the commit the evidence ran on (the entry's worktreeHead; for this lane's entries, the commit given as argv[1])
   sourceDiffSha256 sha256 of the owner's uncommitted-file hash map (doneclaim.json sourceSha256) when that doneclaim names the
                    same commit, else null (the run had no recorded uncommitted bytes or ran on another attempt's commit)
   inputHash        sha256 of the canonical JSON {qaCommand, candidateEngine, sourceSha, sourceDiffSha256}
   evidenceSha256   {evidence file: sha256 of its bytes now}; an anchor (#heading or #L<n>) is not part of the file name
2. Adds the owner records of todos 18 and 20-30 (the table "Owner records of todos 18 and 20-30" in rows.md).
3. Adds one entry per section of rows.md (F1-B2/B3/B4 rows); an unmet row gets a status starting with "not covered". A section may name
   its own "Source" (the commit its runs used) and "Engine" (F1-r4: the T066 row ran on its own commit and engine revision 16); without
   them the entry takes argv[1] and the run records' engine.
4. Adds the skill rows the ffix-skills lane handed back (table "Skill rows from the ffix-skills lane"). F1-r2: a row the table marks
   "pass" gets its status from the H flow's own run (final-fix/F1-r2/skill-flow-rows.json): "pass" names the tools of the skill's
   derived requirement that the owner todo owns (plan-crosswalk tool rows), each of which ran in the flow; with none it reads "no derived
   need" (R2-N1). A row the table marks "not covered" keeps that status (an unmet need).
5. Marks every entry of todos 1, 8, 13, 14 and 16 that names the deleted adapter suite as superseded and adds the ffix-adapters
   lane's production-path evidence (ADAPTERS_REF, final-fix/F2-B1/README.md).
6. Adds the readiness rows of the F4-B3 lane (table "Readiness rows from the F4-B3 lane" in rows.md; evidence final-fix/F4-B3/, run
   commands from its runs.jsonl). An earlier entry the table names under "Supersedes" keeps its record and is marked superseded by the
   F4-B3 record (supersedingEvidence).
7. Adds the rows of the F2-r3 lane (table "Rows from the F2-r3 lane" in rows.md; evidence final-fix/F2-r3/, run commands from its
   runs.jsonl), read like the F4-B3 table (merge3).
8. Adds the rows of the G19 and P09 lanes (tables "Rows from the G19 lane" and "Rows from the P09 lane" in rows.md; operator decisions
   G19 (가) and P09 (가), merge4), read like the F4-B3 table. Their run records keep the lanes' own formats: G19's records.json maps
   each run id to its record, P09's records.jsonl names each run under "run".
A superseded entry names the record that supersedes it in supersedingEvidence (F2-B1 for the adapter suite, F4-B3 for readiness).
Entries this script added carry addedBy "F1-links"; a rerun replaces them and keeps every other entry.
Usage: python3 -I build_qa_index.py <commit of the code the F1-links runs used> <commit of the code the F1-r2 H flow run used>
"""
import hashlib, json, os, re, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
W = os.path.abspath(os.path.join(HERE, *[".."] * 6))
BASE = ".omo/evidence/agent-isolation/8a5b5044"
INDEX = os.path.join(W, BASE, "qa-index.json")
PLAN = os.path.expanduser("~/Developer/zigmini-gateway/.omo/plans/agent-isolation-review-20261114.md")
ADDED = "F1-links"
SOURCE = sys.argv[1]
FLOW_SOURCE = sys.argv[2]
PLAN_CROSSWALK = os.path.expanduser("~/Developer/zigmini-gateway/.omo/drafts/agent-isolation-review-20261114/plan-crosswalk.md")
FLOW_ROWS = os.path.join(W, BASE, "final-fix", "F1-r2", "skill-flow-rows.json")
FLOW_EVIDENCE = f"{BASE}/final-fix/F1-r2/README.md#r2-b2-browser-need-per-skill"
SKILLS_REF = "feat/agent-isolation-8a5b5044-ffix-skills"
ADAPTERS_REF = "feat/agent-isolation-8a5b5044-ffix-adapters"
SKILLS_RUN = "bun test test/unit/agent-isolation-t19.test.ts test/contract/agent-skill-registry.contract.test.ts"
SKILLS_EVIDENCE = f"{BASE}/final-fix/F1-B1/README.md#per-skill-result"
ADAPTERS_EVIDENCE = f"{BASE}/final-fix/F2-B1/README.md"
ADAPTER_SUITE = ("test/unit/agent-tool-adapters.test.ts", "test/unit/agent-tool-adapters.guards.ts", "test/mutation/agent-tool-adapters.test.ts")
READINESS = "F1-links/F4-B3"
READINESS_SOURCE = "07a2947707d3bf21ad28b575878ff46f2f0f588e"
READINESS_EVIDENCE = f"{BASE}/final-fix/F4-B3/README.md"
READINESS_RUNS = os.path.join(W, BASE, "final-fix", "F4-B3", "runs.jsonl")
# Fix lanes handed back with a rows.md table of seven columns (row, todo, scenario, evidence, status, runs, supersedes), by table heading.
LANES = {
    "Readiness rows from the F4-B3 lane": {"name": "F4-B3", "label": READINESS, "source": READINESS_SOURCE, "evidence": READINESS_EVIDENCE,
                                           "runs": READINESS_RUNS},
    "Rows from the F2-r3 lane": {"name": "F2-r3", "label": "F1-links/F2-r3", "source": "c130091700fddf43e160c6b87d83fcf16b9e68fb",
                                 "evidence": f"{BASE}/final-fix/F2-r3/README.md", "runs": os.path.join(W, BASE, "final-fix", "F2-r3", "runs.jsonl")},
    "Rows from the G19 lane": {"name": "G19", "label": "F1-links/G19", "source": "a93bcd423daf337e1df5f20c946852a687a90a02",
                               "evidence": f"{BASE}/final-fix/G19/README.md", "runs": os.path.join(W, BASE, "final-fix", "G19", "records.json")},
    "Rows from the P09 lane": {"name": "P09", "label": "F1-links/P09", "source": "e4db06a50d286edd70d6b404fd504b53b14d5dff",
                               "evidence": f"{BASE}/final-fix/P09/README.md", "runs": os.path.join(W, BASE, "final-fix", "P09", "records.jsonl")},
}


def lane_records(path):
    """Run name -> run record of a lane: a .jsonl file names each run under "name" (F4-B3, F2-r3) or "run" (P09); a .json file maps names."""
    if path.endswith(".jsonl"):
        records = [json.loads(line) for line in open(path, encoding="utf-8") if line.strip()]
        return {record.get("name") or record["run"]: record for record in records}
    return json.load(open(path, encoding="utf-8"))


def git(*args):
    return subprocess.run(["git", "-C", W, *args], capture_output=True, env={**os.environ, "GIT_MASTER": "1"}, check=True).stdout


def canon(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def digest(value):
    return hashlib.sha256(canon(value).encode()).hexdigest()


def file_sha(path):
    file = path.partition("#")[0]
    if os.path.isfile(os.path.join(W, file)):
        with open(os.path.join(W, file), "rb") as f:
            return hashlib.sha256(f.read()).hexdigest()
    for ref in (SKILLS_REF, ADAPTERS_REF):
        try:
            return hashlib.sha256(git("show", f"{ref}:{file}")).hexdigest()
        except subprocess.CalledProcessError:
            continue
    raise FileNotFoundError(file)


def plan_commands():
    commands, todo = {}, None
    for line in open(PLAN, encoding="utf-8"):
        start = re.match(r"^- \[[ x]\] (\d+)\. ", line)
        if start:
            todo = int(start.group(1))
        command = re.match(r"^\s+- QA command: (.*?)\. ", line)
        if todo and command:
            commands[todo] = command.group(1)
    return commands


def doneclaims():
    out = {}
    for task in range(1, 31):
        path = os.path.join(W, BASE, f"task-{task}", "doneclaim.json")
        if not os.path.exists(path):
            continue
        claim = json.load(open(path, encoding="utf-8"))
        head = claim.get("head") or claim.get("base")
        out[task] = {"head": head if isinstance(head, str) else None,
                     "diff": digest(claim["sourceSha256"]) if isinstance(claim.get("sourceSha256"), (dict, list)) else None}
    return out


def evidence_list(entry):
    value = entry["evidence"]
    return value if isinstance(value, list) else [value]


def hashed(entry, source, diff):
    command = entry.get("qaCommand") or entry.get("unitCommand")
    entry["sourceSha"] = source
    entry["sourceDiffSha256"] = diff
    entry["inputHash"] = digest({"qaCommand": command, "candidateEngine": entry.get("candidateEngine"), "sourceSha": source, "sourceDiffSha256": diff})
    entry["evidenceSha256"] = {path.partition("#")[0]: file_sha(path) for path in evidence_list(entry)}
    return entry


def same_commit(a, b):
    return bool(a and b) and (a.startswith(b) or b.startswith(a))


def tool_owners():
    """Tool name -> the todos plan-crosswalk.md assigns its tool row to (section "현재 93개")."""
    lines = open(PLAN_CROSSWALK, encoding="utf-8").read().splitlines()
    start = next(k for k, l in enumerate(lines) if l.startswith("## ") and "현재 93개" in l)
    owners = {}
    for line in lines[start + 1:]:
        if line.startswith("## "):
            break
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) > 3 and re.fullmatch(r"T\d{3}", cells[0]):
            owners[cells[1]] = {int(t) for t in re.findall(r"\d+", cells[3])}
    return owners


# Tools a registered agent calls inside an eval cell (the H flow's one eval step runs them); children start through task.
EVAL_TOOLS = {"bash", "grep", "monitor", "bash_output", "kill_bash", "workflow"}


def step_runs(step_tool, tool):
    return step_tool == tool or (tool in EVAL_TOOLS and step_tool == "eval") or (tool == "task" and step_tool.startswith("child:"))


def skill_status(table_status, flow, todo, owners):
    """R2-N1: what the H flow shows for owner todo `todo`: the derived tools it owns (task for named children, zgw_aside for a browser
    need) that ran, else no derived need. A table status other than pass is an unmet need and stays."""
    if not table_status.startswith("pass"):
        return table_status
    requirement = flow["requirement"]
    tools = set(requirement["tools"]) | ({"task"} if requirement["children"] else set()) | ({"zgw_aside"} if flow.get("browser") else set())
    unmet = {need["need"]: need for need in flow["unmet"]}
    needed = sorted(tool for tool in tools if todo in owners.get(tool, ()))
    ran = [tool for tool in needed if tool not in unmet and any(step["error"] is False and step_runs(step["tool"], tool) for step in flow["steps"])]
    if not needed:
        return f"no derived need: the skill's derived requirement names no tool of todo {todo}"
    missing = [tool for tool in needed if tool not in ran]
    if missing:
        return "not covered: " + "; ".join(f"{tool} is an unmet need ({unmet[tool]['reason']}; owner {unmet[tool]['owner']})" if tool in unmet
                                           else f"{tool} did not run in the H flow" for tool in missing)
    return f"pass ({', '.join(ran)} ran in the H flow)"


def rows_md():
    text = open(os.path.join(HERE, "rows.md"), encoding="utf-8").read()
    sections = re.split(r"^## ", text, flags=re.M)[1:]
    rows, links, skills, readiness = [], [], [], []
    for section in sections:
        head, _, body = section.partition("\n")
        row = re.fullmatch(r"(\S+) T(\d+) \((.+)\)", head.strip())
        if row:
            field = lambda name: (re.search(rf"^- {name}: (.*)$", body, re.M) or [None, ""])[1].strip()
            tests = re.findall(r"^  - `([^`]+)` :: (.+)$", body, re.M)
            rows.append({"anchor": f"{row.group(1).lower()}-t{row.group(2)}", "task": int(row.group(2)), "id": row.group(3),
                         "status": field("Status"), "verdict": field("Verdict"), "runs": [r.strip() for r in field("Runs").split(",") if r.strip()],
                         "source": field("Source") or None, "engine": field("Engine") or None,
                         "tests": [{"file": f, "name": n.strip()} for f, n in tests]})
        elif head.startswith("Owner records of todos 18 and 20-30"):
            for line in body.splitlines():
                cells = [c.strip() for c in line.strip().strip("|").split("|")]
                if len(cells) == 4 and re.fullmatch(r"\d+", cells[1]):
                    links.append({"id": cells[0].strip("`"), "task": int(cells[1]),
                                  "evidence": [p.strip().strip("`") for p in cells[2].split(",")], "basis": cells[3]})
        elif head.startswith("Skill rows from the ffix-skills lane"):
            for line in body.splitlines():
                cells = [c.strip() for c in line.strip().strip("|").split("|")]
                if len(cells) == 4 and re.fullmatch(r"S\d{2}", cells[0]):
                    skills.append({"id": cells[0], "skill": cells[1], "task": int(cells[2]), "status": cells[3]})
        elif any(head.startswith(heading) for heading in LANES):
            lane = next(LANES[heading] for heading in LANES if head.startswith(heading))
            for line in body.splitlines():
                cells = [c.strip() for c in line.strip().strip("|").split("|")]
                if len(cells) == 7 and re.fullmatch(r"\d+", cells[1]):
                    readiness.append({"lane": lane, "id": cells[0].strip("`"), "task": int(cells[1]), "scenario": cells[2],
                                      "evidence": [p.strip().strip("`") for p in cells[3].split(",")], "status": cells[4],
                                      "runs": [r.strip().strip("`") for r in cells[5].split(",")],
                                      "supersedes": [s.strip().strip("`") for s in cells[6].split(",") if s.strip() not in ("", "-")]})
    return rows, links, skills, readiness


def main():
    data = json.load(open(INDEX, encoding="utf-8"))
    commands, claims = plan_commands(), doneclaims()
    records = json.load(open(os.path.join(HERE, "runs", "records.json"), encoding="utf-8"))
    runs = records["runs"]
    kept = [e for e in data["entries"] if e.get("addedBy") != ADDED]
    rows, links, skills, readiness = rows_md()
    superseded_by_readiness = {(row["task"], old): row for row in readiness for old in row["supersedes"]}
    for entry in kept:
        if entry.get("supersededBy") in (ADDED, *(lane["label"] for lane in LANES.values())):
            entry["evidence"] = [p for p in evidence_list(entry) if p != entry.get("supersedingEvidence", ADAPTERS_EVIDENCE)]
            entry["evidence"] = entry["evidence"][0] if len(entry["evidence"]) == 1 else entry["evidence"]
            for key in ("superseded", "supersededBy", "supersedingEvidence"):
                entry.pop(key, None)
        if entry["task"] in (1, 8, 13, 14, 16) and any(name in json.dumps(entry) for name in ADAPTER_SUITE):
            entry["superseded"] = ("The adapter suite this record ran (" + ", ".join(ADAPTER_SUITE) + ") tested only the dead AgentToolAdapters class and is "
                                   f"deleted on {ADAPTERS_REF} (e34f5ccc); production-path evidence: final-fix/F2-B1/README.md.")
            entry["supersededBy"] = ADDED
            entry["supersedingEvidence"] = ADAPTERS_EVIDENCE
            entry["evidence"] = [*evidence_list(entry), ADAPTERS_EVIDENCE]
        elif (entry["task"], entry["id"]) in superseded_by_readiness:
            row = superseded_by_readiness[(entry["task"], entry["id"])]
            lane = row["lane"]
            entry["superseded"] = (f"{lane['name']} changed what this record asserted for {row['id']}: {row['status']} "
                                   f"({lane['evidence'].replace(BASE + '/', '')}).")
            entry["supersededBy"] = lane["label"]
            entry["supersedingEvidence"] = lane["evidence"]
            entry["evidence"] = [*evidence_list(entry), lane["evidence"]]
        claim = claims.get(entry["task"], {})
        hashed(entry, entry.get("worktreeHead"), claim.get("diff") if same_commit(claim.get("head"), entry.get("worktreeHead")) else None)
    missing = sorted(set(superseded_by_readiness) - {(e["task"], e["id"]) for e in kept})
    if missing:
        raise SystemExit(f"readiness rows supersede entries that do not exist: {missing}")
    added = []
    for link in links:
        claim = claims.get(link["task"], {})
        entry = {"task": link["task"], "id": link["id"], "scenario": f"QA-T{link['task']:02d}/{link['id']}/{{H,F,A}}",
                 "evidence": [f"{BASE}/{p}" for p in link["evidence"]], "worktreeHead": claim.get("head"), "qaCommand": commands.get(link["task"]),
                 "candidateEngine": None, "status": f"pass (owner record; {link['basis']})", "basis": link["basis"], "addedBy": ADDED}
        added.append(hashed(entry, claim.get("head"), claim.get("diff")))
    for row in rows:
        used = [runs[name] for name in row["runs"] if name in runs]
        source = row["source"] or SOURCE
        entry = {"task": row["task"], "id": row["id"], "scenario": f"QA-T{row['task']:02d}/{row['id']}/{{H,F,A}} (F1-links: {row['verdict']})",
                 "evidence": f"{BASE}/final-fix/F1-links/rows.md#{row['anchor']}", "worktreeHead": source,
                 "qaCommand": " ; ".join(r["command"] for r in used) or None, "candidateEngine": (row["engine"] or records["engine"]) if used else None,
                 "status": row["status"], "tests": row["tests"], "runs": row["runs"], "addedBy": ADDED}
        added.append(hashed(entry, source, None))
    flows = {row["id"]: row for row in json.load(open(FLOW_ROWS, encoding="utf-8"))["flows"]}
    owners = tool_owners()
    for skill in skills:
        flow = flows[skill["id"]]
        entry = {"task": skill["task"], "id": skill["id"], "scenario": f"QA-S-{skill['skill']}/H flow (F1-B1, browser need F1-r2)",
                 "evidence": [SKILLS_EVIDENCE, *([FLOW_EVIDENCE] if skill["task"] == 20 else [])], "worktreeHead": FLOW_SOURCE, "qaCommand": SKILLS_RUN,
                 "candidateEngine": None, "status": skill_status(skill["status"], flow, skill["task"], owners),
                 "tests": [{"file": "test/contract/agent-skill-registry.contract.test.ts", "name": f"QA-S-{flow['skill']}-H flow"}], "addedBy": ADDED}
        added.append(hashed(entry, FLOW_SOURCE, None))
    lane_runs = {lane["name"]: lane_records(lane["runs"]) for lane in LANES.values()}
    for row in readiness:
        lane = row["lane"]
        used = [lane_runs[lane["name"]][name] for name in row["runs"]]
        if any(run["exit"] != 0 for run in used):
            raise SystemExit(f"{lane['name']} row {row['id']} cites a run that did not pass: {[name for name, run in zip(row['runs'], used) if run['exit'] != 0]}")
        entry = {"task": row["task"], "id": row["id"], "scenario": row["scenario"], "evidence": [f"{BASE}/{p}" for p in row["evidence"]],
                 "worktreeHead": lane["source"], "qaCommand": " ; ".join(run["command"] for run in used), "candidateEngine": None,
                 "status": row["status"], "runs": [f"{lane['name']}/{name}" for name in row["runs"]], "addedBy": ADDED}
        added.append(hashed(entry, lane["source"], None))
    data["entries"] = kept + added
    data["hashes"] = "build_qa_index.py docstring (final-fix/F1-links)"
    with open(INDEX, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
        f.write("\n")
    statuses = [e["status"].split(" ")[0].rstrip(":") for e in added[len(links) + len(rows):len(links) + len(rows) + len(skills)]]
    print(json.dumps({"kept": len(kept), "links": len(links), "rows": len(rows), "skills": len(skills),
                      "laneRows": {lane["name"]: sum(1 for row in readiness if row["lane"] is lane) for lane in LANES.values()},
                      "skillStatus": {s: statuses.count(s) for s in sorted(set(statuses))},
                      "superseded": sum(1 for e in kept if e.get("supersededBy") == ADDED),
                      "supersededByLane": {lane["name"]: sum(1 for e in kept if e.get("supersededBy") == lane["label"]) for lane in LANES.values()},
                      "entries": len(data["entries"]),
                      "tasks": sorted({e["task"] for e in data["entries"]})}))


main()
