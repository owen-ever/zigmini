"""F1-links crosswalk (final fix of work 8a5b5044; copy of todo 30's .t30-root/crosswalk_gen.py with the #anchor fix): joins plan-crosswalk.md rows to qa-index.json entries and task evidence; writes crosswalk.json/md.

Per (row, assigned task), todo 30 included:
  evidence  - a qa-index entry for the row (id, or its named scenario) whose status is not negative and whose evidence file exists
  negative  - only qa-index entries whose status says the task does not cover the row (status text kept as the gap reason)
  mention   - no qa-index entry; the row id or its named scenario appears in that task's evidence folder (unverified link)
  none      - nothing names the row
  no need   - (F1-r2, R2-N1) only qa-index entries whose status says the skill's derived requirement names no tool of the task
A qa-index entry marked `superseded` (F2-B1: it ran the deleted adapter suite; F4-B3: readiness changed what it asserted) is not
evidence by its own record: its link names the superseding record (the entry's `supersedingEvidence`) and is shown as such (F1-r2, R2-N2).
Todo 30 links only through task-30/crosswalk-t30.json: `evidence` when the named file exists and contains the proof text, else `none`
(its own crosswalk.md names every row, so a text mention never counts for todo 30).
A row is covered only when every assigned task is `evidence` or `no need`; every other row goes to the gap table.
"""
import json, os, re, sys
from collections import Counter

W = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), *[".."] * 6))
PC = os.path.expanduser("~/Developer/zigmini-gateway/.omo/drafts/agent-isolation-review-20261114/plan-crosswalk.md")
BASE = ".omo/evidence/agent-isolation/8a5b5044"
OUT = os.path.join(W, BASE, "final-fix", "F1-links")
T30 = os.path.join(W, BASE, "task-30")
NEGATIVE = re.compile(r"^\s*(not covered|not run|uncovered|gap\b|missing)", re.I)
NO_NEED = re.compile(r"^\s*no derived need", re.I)
SUPERSEDING = f"{BASE}/final-fix/F2-B1/README.md"

lines = open(PC, encoding="utf-8").read().splitlines()


def table(start_heading):
    i = next(k for k, l in enumerate(lines) if l.startswith("## ") and start_heading in l)
    rows = []
    for l in lines[i + 1:]:
        if l.startswith("## "):
            break
        if l.startswith("|") and not set(l.replace("|", "").strip()) <= set("-: ") and not l.startswith("| 감사 ID") and not l.startswith("| ID") \
                and not l.startswith("| 선언 ID"):
            rows.append([c.strip() for c in l.strip().strip("|").split("|")])
    return rows


def tasks_of(cell):
    return [int(t) for t in re.findall(r"\d+", cell)]


sections = {}
sections["audit"] = [{"id": r[0], "tasks": tasks_of(r[2]), "scenario": r[4]} for r in table("원본 136개")]
sections["added"] = [{"id": r[0], "tasks": tasks_of(r[1]), "scenario": r[2]} for r in table("부모 추가 12행")]
sections["tools"] = [{"id": r[0], "tool": r[1], "original83": r[2] == "YES", "tasks": tasks_of(r[3]), "scenario": r[4]} for r in table("현재 93개")]
sections["skills"] = [{"id": r[0], "skill": r[1], "tasks": tasks_of(r[3]), "scenario": r[4]} for r in table("스킬 31개")]

index = json.load(open(os.path.join(W, BASE, "qa-index.json"), encoding="utf-8"))["entries"]
OWN = json.load(open(os.path.join(T30, "crosswalk-t30.json"), encoding="utf-8"))["rows"]


def names(row):
    # The row id, and each named QA scenario of the row (QA-Txx/<name>/...), as their exact strings.
    found = {row["id"]}
    found.update(re.findall(r"QA-T\d+/[^/\s;]+", row["scenario"]))
    if "tool" in row:
        found.add(f"tool-{row['tool']}")
    if "skill" in row:
        found.add(f"QA-S-{row['skill']}")
    return found


text_cache = {}


def task_text(task):
    if task not in text_cache:
        root = os.path.join(W, BASE, f"task-{task}")
        chunks = []
        for d, _, fs in os.walk(root):
            for f in fs:
                if f.endswith((".md", ".json")):
                    try:
                        chunks.append((os.path.relpath(os.path.join(d, f), W), open(os.path.join(d, f), encoding="utf-8", errors="ignore").read()))
                    except OSError:
                        pass
        text_cache[task] = chunks
    return text_cache[task]


def paths(entry):
    value = entry["evidence"]
    return value if isinstance(value, list) else [value]


# Evidence that another final-fix lane committed on its own branch (read only; --also-ref <branch>, repeatable). It counts as present
# only when that branch has the file; the crosswalk notes which links rely on it until the lanes are integrated.
ALSO_REFS = [sys.argv[i + 1] for i, arg in enumerate(sys.argv[:-1]) if arg == "--also-ref"]
OTHER_REF_HITS = set()


def other_ref_text(file):
    import subprocess
    for ref in ALSO_REFS:
        shown = subprocess.run(["git", "-C", W, "show", f"{ref}:{file}"], capture_output=True, text=True, env={**os.environ, "GIT_MASTER": "1"})
        if shown.returncode == 0:
            OTHER_REF_HITS.add(f"{ref}:{file}")
            return shown.stdout
    return None


def heading_slug(line):
    text = re.sub(r"[^\w\- ]", "", line.lstrip("#").strip().lower())
    return re.sub(r"\s+", "-", text).strip("-")


def present(path):
    """An evidence path is present when its file exists; a `#anchor` must also name a heading of that file (GitHub-style slug,
    matched as whole hyphen-separated words, so `#g06` names `## RR-14, G06: cancelled activation`). F1-N1: the anchor used to be
    read as part of the file name, so every anchored path counted as missing. A line anchor `#L<n>` needs the file to have line n."""
    file, _, anchor = path.partition("#")
    full = os.path.join(W, file)
    if not os.path.isfile(full):
        text = other_ref_text(file)
        if text is None:
            return False
        return not anchor or any(f"-{anchor.lower()}-" in f"-{heading_slug(l)}-" for l in text.splitlines() if l.startswith("#"))
    if not anchor:
        return True
    line = re.fullmatch(r"L(\d+)", anchor)
    if line:
        return 0 < int(line.group(1)) <= len(open(full, encoding="utf-8").read().splitlines())
    slugs = [heading_slug(l) for l in open(full, encoding="utf-8") if l.startswith("#")]
    return any(f"-{anchor.lower()}-" in f"-{s}-" for s in slugs)


def own(row):
    entry = OWN.get(row["id"])
    path = os.path.join(W, entry["evidence"]) if entry else None
    if entry and os.path.exists(path) and entry["proof"] in open(path, encoding="utf-8").read():
        return {"state": "evidence", "evidence": [entry["evidence"]], "part": entry["part"]}
    return {"state": "none"}


def link(row, task):
    if task == 30:
        return own(row)
    keys = names(row)
    entries = [e for e in index if e["task"] == task and (e["id"] in keys or any(k in e.get("scenario", "") for k in keys if k.startswith("QA-")))]
    good = [e for e in entries if not NEGATIVE.match(str(e.get("status", ""))) and not NO_NEED.match(str(e.get("status", "")))
            and all(present(p) for p in paths(e))]
    if good:
        deferred = [str(e["notCoveredHere"]) for e in good if e.get("notCoveredHere")]
        plain = [e for e in good if not e.get("superseded")]
        superseded = [e for e in good if e.get("superseded")]
        superseding = {e.get("supersedingEvidence", SUPERSEDING) for e in superseded}
        evidence = sorted({p for e in plain for p in paths(e)} | superseding)
        return {"state": "evidence", "evidence": evidence, **({"deferred": deferred} if deferred else {}),
                **({"superseded": sorted({p for e in superseded for p in paths(e) if p not in superseding}), "supersededOnly": not plain,
                    "superseding": sorted(superseding)} if superseded else {})}
    if entries and all(NO_NEED.match(str(e.get("status", ""))) for e in entries):
        return {"state": "no need", "reason": sorted({str(e["status"]) for e in entries})}
    if entries:
        return {"state": "negative", "reason": sorted({str(e.get("status", "evidence file missing")) for e in entries})}
    for path, text in task_text(task):
        if any(k in text for k in keys):
            return {"state": "mention", "file": path}
    return {"state": "none"}


result, summary = {}, {}
for name, rows in sections.items():
    out = []
    for row in rows:
        links = {str(t): link(row, t) for t in row["tasks"]}
        states = [l["state"] for l in links.values()]
        verdict = "covered" if states and all(s in ("evidence", "no need") for s in states) else ("partial" if "evidence" in states else "not covered")
        out.append({**row, "links": links, "verdict": verdict})
    result[name] = out
    summary[name] = {"rows": len(rows), **Counter(r["verdict"] for r in out),
                     "linksViaSuperseding": sum(1 for r in out for l in r["links"].values() if l.get("supersededOnly")),
                     "linksNoNeed": sum(1 for r in out for l in r["links"].values() if l["state"] == "no need")}

tools = sections["tools"]
totals = {
    "auditPlusAdded": len(sections["audit"]) + len(sections["added"]),
    "audit": len(sections["audit"]), "added": len(sections["added"]),
    "toolRows": len(tools),
    "declared93": sum(1 for t in tools if int(t["id"][1:]) <= 93),
    "original83": sum(1 for t in tools if t["original83"]),
    "new5179": [t["id"] for t in tools if int(t["id"][1:]) > 93],
    "skills": len(sections["skills"]),
}
json.dump({"method": __doc__.strip(), "totals": totals, "summary": summary, **result}, open(os.path.join(OUT, "crosswalk.json"), "w", encoding="utf-8"),
          indent=1, ensure_ascii=False)


def cell(links):
    parts = []
    for t, l in sorted(links.items(), key=lambda x: int(x[0])):
        if l["state"] == "evidence" and t == "30":
            parts.append(f"T30: evidence `{l['evidence'][0].replace(BASE + '/', '')}` (its part only)")
        elif l["state"] == "evidence" and l.get("supersededOnly"):
            parts.append(f"T{t}: superseded record, superseding evidence " + ", ".join(f"`{p.replace(BASE + '/', '')}`" for p in l["superseding"]))
        elif l["state"] == "evidence":
            parts.append(f"T{t}: evidence `{l['evidence'][0].replace(BASE + '/', '')}`" + (" (part deferred)" if l.get("deferred") else "")
                         + (" (also superseded records)" if l.get("superseded") else ""))
        elif l["state"] == "no need":
            parts.append(f"T{t}: no derived need")
        elif l["state"] == "negative":
            parts.append(f"T{t}: NOT COVERED ({'; '.join(l['reason'])[:160]})")
        elif l["state"] == "mention":
            parts.append(f"T{t}: mentioned only `{l['file'].replace(BASE + '/', '')}` (unverified)")
        else:
            parts.append(f"T{t}: no record")
    return "; ".join(parts) or "-"


md = ["# F1-links: crosswalk rows linked to evidence (final fix, work 8a5b5044)", "",
      "Source: `.omo/drafts/agent-isolation-review-20261114/plan-crosswalk.md` and `qa-index.json`. Generator: `final-fix/F1-links/crosswalk_gen.py` (todo 30's generator with the `#anchor` fix). Method:", ""]
md += ["    " + l for l in __doc__.strip().splitlines()]
md += ["", "Attempt 3: todo 30 is included like any other task (attempt 2 skipped it, so its 6 rows were mapped to nothing; verifier W1). "
           "Its rows are mapped in `task-30/crosswalk-t30.json`, each to the record that proves todo 30's part.", "",
       "Attempt 1 counted any qa-index entry as a link whatever its status, and counted a plain tool or skill name anywhere in a task folder "
           "as a text link. Both over-counted (verifier V2: T024-T029 and T084-T086 linked to todo 4 through entries that say \"not covered by todo 4\"). "
           "This version counts only the evidence state above; a mention is reported, never counted as covered.", "",
       "## Totals computed from the data", "",
       f"- Audit rows {totals['audit']} + added rows {totals['added']} = {totals['auditPlusAdded']}.",
       f"- Tool rows {totals['toolRows']}: declared (T001-T093) {totals['declared93']}, original 83 kinds (`원래83` = YES) {totals['original83']}, "
       f"new in 5.1.79 {len(totals['new5179'])} ({', '.join(totals['new5179'])}).",
       f"- Skills {totals['skills']}.",
       f"- Evidence read from other lanes' branches (--also-ref {', '.join(ALSO_REFS) or 'none'}): {len(OTHER_REF_HITS)} files "
       f"({', '.join(sorted(OTHER_REF_HITS)) or 'none'}); these links hold only once those branches are integrated.", "",
       "| Section | Rows | Covered | Partial | Not covered | Links via a superseding record | Links with no derived need |",
       "| --- | --- | --- | --- | --- | --- | --- |"]
for name, s in summary.items():
    md.append(f"| {name} | {s['rows']} | {s.get('covered', 0)} | {s.get('partial', 0)} | {s.get('not covered', 0)} | {s['linksViaSuperseding']} | {s['linksNoNeed']} |")
own_rows = [(n, r) for n, rows in result.items() for r in rows if "30" in r["links"]]
md += ["", "## Todo 30's own rows", "", "| Row | Todo 30 state | Evidence | Todo 30's part | Row verdict |", "| --- | --- | --- | --- | --- |"]
for n, r in own_rows:
    l = r["links"]["30"]
    md.append(f"| {r['id']} | {l['state']} | {('`' + l['evidence'][0].replace(BASE + '/', '') + '`') if l['state'] == 'evidence' else '-'} | {l.get('part', '-')} | {r['verdict']} |")
md += ["",
       "## Gap table (every row that is not covered by evidence from all its assigned tasks)", "",
       "| Section | Row | Verdict | Per assigned task |", "| --- | --- | --- | --- |"]
for name, rows in result.items():
    for r in rows:
        if r["verdict"] != "covered":
            label = r["id"] + (f" {r['tool']}" if "tool" in r else f" {r['skill']}" if "skill" in r else "")
            md.append(f"| {name} | {label} | {r['verdict']} | {cell(r['links'])} |")
md += ["", "## Covered rows", "", "| Section | Row | Evidence |", "| --- | --- | --- |"]
for name, rows in result.items():
    for r in rows:
        if r["verdict"] == "covered":
            md.append(f"| {name} | {r['id']} | {cell(r['links'])} |")
open(os.path.join(OUT, "crosswalk.md"), "w", encoding="utf-8").write("\n".join(md) + "\n")
print(json.dumps({"totals": totals, "summary": summary}, ensure_ascii=False))
