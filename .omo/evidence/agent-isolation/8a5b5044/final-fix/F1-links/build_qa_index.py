"""F1-B5 (work 8a5b5044 final fix): rebuilds EVIDENCE/qa-index.json in place.

1. Every entry gets the source/input hashes the plan's verification strategy asks for:
   sourceSha        the commit the evidence ran on (the entry's worktreeHead; for this lane's entries, the commit given as argv[1])
   sourceDiffSha256 sha256 of the owner's uncommitted-file hash map (doneclaim.json sourceSha256) when that doneclaim names the
                    same commit, else null (the run had no recorded uncommitted bytes or ran on another attempt's commit)
   inputHash        sha256 of the canonical JSON {qaCommand, candidateEngine, sourceSha, sourceDiffSha256}
   evidenceSha256   {evidence file: sha256 of its bytes now}; an anchor (#heading or #L<n>) is not part of the file name
2. Adds the owner records of todos 18 and 20-30 (the table "Owner records of todos 18 and 20-30" in rows.md).
3. Adds one entry per section of rows.md (F1-B2/B3/B4 rows); an unmet row gets a status starting with "not covered".
4. Adds the skill rows the ffix-skills lane handed back (table "Skill rows from the ffix-skills lane"); their evidence is on that
   lane's branch (SKILLS_REF), hashed from there.
5. Marks every entry of todos 1, 8, 13, 14 and 16 that names the deleted adapter suite as superseded and adds the ffix-adapters
   lane's production-path evidence (ADAPTERS_REF, final-fix/F2-B1/README.md).
Entries this script added carry addedBy "F1-links"; a rerun replaces them and keeps every other entry.
Usage: python3 -I build_qa_index.py <commit of the code the F1-links runs used>
"""
import hashlib, json, os, re, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
W = os.path.abspath(os.path.join(HERE, *[".."] * 6))
BASE = ".omo/evidence/agent-isolation/8a5b5044"
INDEX = os.path.join(W, BASE, "qa-index.json")
PLAN = os.path.expanduser("~/Developer/zigmini-gateway/.omo/plans/agent-isolation-review-20261114.md")
ADDED = "F1-links"
SOURCE = sys.argv[1]
SKILLS_REF = "feat/agent-isolation-8a5b5044-ffix-skills"
ADAPTERS_REF = "feat/agent-isolation-8a5b5044-ffix-adapters"
SKILLS_RUN = "bun test test/unit/agent-isolation-t19.test.ts test/contract/agent-skill-registry.contract.test.ts"
SKILLS_EVIDENCE = f"{BASE}/final-fix/F1-B1/README.md#per-skill-result"
ADAPTERS_EVIDENCE = f"{BASE}/final-fix/F2-B1/README.md"
ADAPTER_SUITE = ("test/unit/agent-tool-adapters.test.ts", "test/unit/agent-tool-adapters.guards.ts", "test/mutation/agent-tool-adapters.test.ts")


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


def rows_md():
    text = open(os.path.join(HERE, "rows.md"), encoding="utf-8").read()
    sections = re.split(r"^## ", text, flags=re.M)[1:]
    rows, links, skills = [], [], []
    for section in sections:
        head, _, body = section.partition("\n")
        row = re.fullmatch(r"(\S+) T(\d+) \((.+)\)", head.strip())
        if row:
            field = lambda name: (re.search(rf"^- {name}: (.*)$", body, re.M) or [None, ""])[1].strip()
            tests = re.findall(r"^  - `([^`]+)` :: (.+)$", body, re.M)
            rows.append({"anchor": f"{row.group(1).lower()}-t{row.group(2)}", "task": int(row.group(2)), "id": row.group(3),
                         "status": field("Status"), "verdict": field("Verdict"), "runs": [r.strip() for r in field("Runs").split(",") if r.strip()],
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
    return rows, links, skills


def main():
    data = json.load(open(INDEX, encoding="utf-8"))
    commands, claims = plan_commands(), doneclaims()
    records = json.load(open(os.path.join(HERE, "runs", "records.json"), encoding="utf-8"))
    runs = records["runs"]
    kept = [e for e in data["entries"] if e.get("addedBy") != ADDED]
    for entry in kept:
        if entry.get("supersededBy") == ADDED:
            entry["evidence"] = [p for p in evidence_list(entry) if p != ADAPTERS_EVIDENCE]
            entry["evidence"] = entry["evidence"][0] if len(entry["evidence"]) == 1 else entry["evidence"]
            for key in ("superseded", "supersededBy"):
                entry.pop(key, None)
        if entry["task"] in (1, 8, 13, 14, 16) and any(name in json.dumps(entry) for name in ADAPTER_SUITE):
            entry["superseded"] = ("The adapter suite this record ran (" + ", ".join(ADAPTER_SUITE) + ") tested only the dead AgentToolAdapters class and is "
                                   f"deleted on {ADAPTERS_REF} (e34f5ccc); production-path evidence: final-fix/F2-B1/README.md.")
            entry["supersededBy"] = ADDED
            entry["evidence"] = [*evidence_list(entry), ADAPTERS_EVIDENCE]
        claim = claims.get(entry["task"], {})
        hashed(entry, entry.get("worktreeHead"), claim.get("diff") if same_commit(claim.get("head"), entry.get("worktreeHead")) else None)
    rows, links, skills = rows_md()
    added = []
    for link in links:
        claim = claims.get(link["task"], {})
        entry = {"task": link["task"], "id": link["id"], "scenario": f"QA-T{link['task']:02d}/{link['id']}/{{H,F,A}}",
                 "evidence": [f"{BASE}/{p}" for p in link["evidence"]], "worktreeHead": claim.get("head"), "qaCommand": commands.get(link["task"]),
                 "candidateEngine": None, "status": f"pass (owner record; {link['basis']})", "basis": link["basis"], "addedBy": ADDED}
        added.append(hashed(entry, claim.get("head"), claim.get("diff")))
    for row in rows:
        used = [runs[name] for name in row["runs"] if name in runs]
        entry = {"task": row["task"], "id": row["id"], "scenario": f"QA-T{row['task']:02d}/{row['id']}/{{H,F,A}} (F1-links: {row['verdict']})",
                 "evidence": f"{BASE}/final-fix/F1-links/rows.md#{row['anchor']}", "worktreeHead": SOURCE,
                 "qaCommand": " ; ".join(r["command"] for r in used) or None, "candidateEngine": records["engine"] if used else None,
                 "status": row["status"], "tests": row["tests"], "runs": row["runs"], "addedBy": ADDED}
        added.append(hashed(entry, SOURCE, None))
    skills_head = git("rev-parse", SKILLS_REF).decode().strip()
    for skill in skills:
        entry = {"task": skill["task"], "id": skill["id"], "scenario": f"QA-S-{skill['skill']}/H flow (ffix-skills lane, F1-B1)",
                 "evidence": SKILLS_EVIDENCE, "worktreeHead": skills_head, "qaCommand": SKILLS_RUN, "candidateEngine": None,
                 "status": skill["status"], "tests": [{"file": "test/contract/agent-skill-registry.contract.test.ts", "name": f"QA-S-{skill['skill']}-H flow"}],
                 "addedBy": ADDED}
        added.append(hashed(entry, skills_head, None))
    data["entries"] = kept + added
    data["hashes"] = "build_qa_index.py docstring (final-fix/F1-links)"
    with open(INDEX, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(json.dumps({"kept": len(kept), "links": len(links), "rows": len(rows), "skills": len(skills),
                      "superseded": sum(1 for e in kept if e.get("supersededBy") == ADDED), "entries": len(data["entries"]),
                      "tasks": sorted({e["task"] for e in data["entries"]})}))


main()
