#!/usr/bin/env python3
"""token-chan scanner: per-day usage ledger from Claude Code session journals.

Streams ~/.claude/projects/**/*.jsonl, extracts one record per API response
(deduped by message id + request id) with the tools it called, plus a few
events (the person's messages, compactions, skills run by hand, the skills
listing), and writes data/ledger.json: sums by calendar day.

Only names (tools, skills, helper types, model ids), counts, sizes and times
are kept. Never message text, file contents, paths, prompts, descriptions or
session titles: the text of a tool's result is measured, then dropped.

A journal only grows, so a file read before is read again from where the last
read stopped. Standard library only. `--self-test` checks it on a made-up
journal in a temporary folder.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PRICES = ROOT / "tools" / "prices.json"
DATA = ROOT / "data"
# 2: the records carry the tools they called and the skill at work; the files
# keep their events and where their last read stopped.
CACHE_VERSION = 2
LEDGER_VERSION = 2

MIN_REWARM_WRITE = 20000
TTL_5M = 5 * 60
TTL_1H = 60 * 60
# A picture in a tool's result: its tokens are not in the journal, so a fixed
# guess in characters (about 1.4k tokens, a picture of about a megapixel).
IMAGE_CHARS = 5000
# Each day keeps its tools with the most characters by name; the rest is `other`.
TOP_TOOLS = 40

# Record layout (stored as lists in the cache to keep it small):
# 0 key, 1 ts(epoch s), 2 session, 3 sidechain(0/1), 4 model (a cloud prefix
# before `claude-` dropped), 5 input, 6 output, 7 cacheRead, 8 cacheWrite,
# 9 write5m, 10 write1h, 11 bucket unknown(0/1), 12 thinking tokens,
# 13 skill at work ('' for none), 14 calls [[tool, error 0/1, result chars]],
# 15 helpers called [type], 16 skills run by the Skill tool [name],
# 17 the helper's own type on a helper's response ('' on the main thread)
K, TS, SES, SIDE, MODEL, IN, OUT, CR, CW, W5, W1, UNK, THINK, SKILL, CALLS, AGENTS, INV, HELPER = range(18)
NUMS = (IN, OUT, CR, CW, W5, W1, THINK)

# Rows of bookkeeping (api-request blobs, data-flow records, titles...): large
# and of no use here. Every row this scan reads starts otherwise.
BOOKKEEPING = b'{"type":"'
WANTED = (b'"usage"', b'"type":"user"', b"compact_boundary", b"away_summary", b"skill_listing")
COMMAND = re.compile(r"<command-name>/?([^<\s]+)</command-name>")


def parse_ts(s):
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        return datetime.fromisoformat(s).timestamp()
    except Exception:
        return None


def num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else 0


def bare(model):
    """A model id without a cloud's prefix (`us.anthropic.claude-...`)."""
    i = model.find("claude-")
    return model[i:] if i > 0 else model


def short_id(text):
    """A short key that stands for an id without being it: for counting only."""
    return hashlib.sha1(text.encode("utf-8", "replace")).hexdigest()[:10]


def result_chars(content):
    if isinstance(content, str):
        return len(content)
    n = 0
    if isinstance(content, list):
        for b in content:
            if not isinstance(b, dict):
                continue
            if b.get("type") == "text":
                n += len(b.get("text") or "")
            elif b.get("type") == "image":
                n += IMAGE_CHARS
    return n


def text_of(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return " ".join(b.get("text") or "" for b in content
                        if isinstance(b, dict) and b.get("type") == "text")
    return ""


def is_human(o):
    """A message the person wrote: typed, from the desktop app, queued."""
    if o.get("isMeta") or o.get("isCompactSummary"):
        return False
    origin = o.get("origin")
    if isinstance(origin, dict):
        return origin.get("kind") == "human"
    return o.get("promptSource") in ("typed", "queued")


def new_state():
    return {"offset": 0, "recs": [], "pending": {},
            "ev": {"turns": [], "compacts": [], "away": [], "skills": [], "listing": None}}


def helper_of(path):
    """A helper's type, from the small file Claude Code keeps beside its
    journal (`agent-<id>.meta.json`); its description is not read."""
    meta = load_json(path[:-len(".jsonl")] + ".meta.json")
    kind = meta.get("agentType") if isinstance(meta, dict) else None
    return kind if isinstance(kind, str) and kind else "other"


def scan_file(path, in_subagent, state=None, helper=""):
    """Read one journal from `state`'s offset (all of it without a state) and
    return the state after it: records, calls still waiting for their result,
    events, and where this read stopped (after the last whole line)."""
    st = state or new_state()
    recs = {r[K]: r for r in st["recs"]}
    pending = st["pending"]  # tool_use id -> [record key, call index]
    ev = st["ev"]
    turn_ids = {t[1] for t in ev["turns"]}
    skill_ids = {(s[2], s[1]) for s in ev["skills"]}
    seen_calls = set()
    anon = len(recs)
    offset = st["offset"]
    try:
        fh = open(path, "rb")
    except OSError:
        return st
    with fh:
        fh.seek(offset)
        for raw in fh:
            if not raw.endswith(b"\n"):
                break  # a line still being written: read it next time
            offset += len(raw)
            if raw.startswith(BOOKKEEPING) or not any(w in raw for w in WANTED):
                continue
            try:
                o = json.loads(raw.decode("utf-8", "replace"))
            except Exception:
                continue  # broken line
            if not isinstance(o, dict):
                continue
            kind = o.get("type")
            side = bool(o.get("isSidechain") or in_subagent)
            m = o.get("message") if isinstance(o.get("message"), dict) else {}
            content = m.get("content")

            if kind == "assistant":
                u = m.get("usage")
                model = m.get("model") or ""
                if not isinstance(u, dict) or not model or model.startswith("<"):
                    continue  # synthetic / placeholder
                ts = parse_ts(o.get("timestamp") or "")
                if ts is None:
                    continue
                mid = m.get("id")
                rid = o.get("requestId")
                if mid or rid:
                    key = "%s|%s" % (mid or "", rid or "")
                else:
                    anon += 1
                    key = "anon|%s|%d" % (path, anon)
                cc = u.get("cache_creation")
                w5 = w1 = 0
                if isinstance(cc, dict):
                    w5 = num(cc.get("ephemeral_5m_input_tokens"))
                    w1 = num(cc.get("ephemeral_1h_input_tokens"))
                cw = num(u.get("cache_creation_input_tokens"))
                unknown = 0
                if cw and not (w5 or w1):
                    w5 = cw  # bucket unknown: priced as 5m, gap rule treats as unknown
                    unknown = 1
                details = u.get("output_tokens_details")
                think = num(details.get("thinking_tokens")) if isinstance(details, dict) else 0
                skill = o.get("attributionSkill")
                r = [key, ts, o.get("sessionId") or o.get("session_id") or "", 1 if side else 0,
                     bare(model), num(u.get("input_tokens")), num(u.get("output_tokens")),
                     num(u.get("cache_read_input_tokens")), cw, w5, w1, unknown, think,
                     skill if isinstance(skill, str) else "", [], [], [], helper if side else ""]
                old = recs.get(key)
                if old is None:
                    recs[key] = old = r
                else:
                    # streamed duplicates: keep the largest value per numeric field
                    for i in NUMS:
                        if r[i] > old[i]:
                            old[i] = r[i]
                    old[SKILL] = old[SKILL] or r[SKILL]
                for b in content if isinstance(content, list) else ():
                    if not isinstance(b, dict) or b.get("type") != "tool_use":
                        continue
                    tid = b.get("id") or ""
                    if tid in seen_calls or tid in pending:
                        continue
                    seen_calls.add(tid)
                    name = b.get("name") or "?"
                    inp = b.get("input") if isinstance(b.get("input"), dict) else {}
                    old[CALLS].append([name, 0, 0])
                    if name in ("Agent", "Task"):
                        kind_of = inp.get("subagent_type")
                        old[AGENTS].append(kind_of if isinstance(kind_of, str) and kind_of else "general-purpose")
                    if name == "Skill" and isinstance(inp.get("skill"), str):
                        old[INV].append(inp["skill"])
                    if tid:
                        pending[tid] = [key, len(old[CALLS]) - 1]

            elif kind == "user":
                blocks = [b for b in content if isinstance(b, dict) and b.get("type") == "tool_result"] \
                    if isinstance(content, list) else []
                if blocks:
                    for b in blocks:
                        p = pending.pop(b.get("tool_use_id") or "", None)
                        rec = recs.get(p[0]) if p else None
                        if rec is None or p[1] >= len(rec[CALLS]):
                            continue  # a result whose call this file does not hold
                        call = rec[CALLS][p[1]]
                        if b.get("is_error"):
                            call[1] = 1
                        call[2] += result_chars(b.get("content"))
                    continue
                if side:
                    continue
                ts = parse_ts(o.get("timestamp") or "")
                if ts is None:
                    continue
                ident = o.get("promptId") or o.get("uuid") or ""
                pid = short_id(ident) if ident else ""
                if is_human(o) and pid and pid not in turn_ids:
                    turn_ids.add(pid)
                    ev["turns"].append([ts, pid, short_id(o.get("sessionId") or "")])
                # Skills run by hand: the skill's own mark, or a slash command
                # that the merge counts only where it names a known skill.
                named = []
                invoked = o.get("invokedSkill")
                if isinstance(invoked, dict) and isinstance(invoked.get("name"), str):
                    named.append((invoked["name"], 0))
                text = text_of(content)
                if "<command-name>" in text:
                    named += [(n, 1) for n in COMMAND.findall(text)]
                for name, guess in named:
                    if pid and (pid, name) not in skill_ids:
                        skill_ids.add((pid, name))
                        ev["skills"].append([ts, name, pid, guess])

            elif kind == "system" and not side:
                ts = parse_ts(o.get("timestamp") or "")
                if ts is None:
                    continue
                uid = short_id(o.get("uuid") or str(ts))
                sub = o.get("subtype")
                if sub == "compact_boundary":
                    cm = o.get("compactMetadata") if isinstance(o.get("compactMetadata"), dict) else {}
                    ev["compacts"].append([ts, cm.get("trigger") or "", num(cm.get("preTokens")),
                                           num(cm.get("postTokens")), 1 if cm.get("precomputed") else 0, uid])
                elif sub == "away_summary":
                    ev["away"].append([ts, uid])

            elif kind == "attachment" and not side:
                a = o.get("attachment") if isinstance(o.get("attachment"), dict) else {}
                if a.get("type") != "skill_listing":
                    continue
                ts = parse_ts(o.get("timestamp") or "") or 0
                names = [n for n in a.get("names") or [] if isinstance(n, str)]
                if ev["listing"] is None or ts >= ev["listing"]["at"]:
                    ev["listing"] = {"at": ts, "count": num(a.get("skillCount")) or len(names),
                                     "chars": len(a.get("content") or ""), "names": names}

    st["offset"] = offset
    st["recs"] = list(recs.values())
    return st


def load_json(p):
    try:
        with open(p, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


def write_atomic(p, text):
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + ".tmp")
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    os.replace(tmp, p)


def price_for(prices, model, unpriced):
    models = prices.get("models", {})
    best = None
    for k in models:
        if model.startswith(k) and (best is None or len(k) > len(best)):
            best = k
    if best is None:
        unpriced.add(model)
        best = prices.get("fallback")
    return models.get(best) or {"input": 0, "output": 0, "cacheWrite5m": 0,
                                "cacheWrite1h": 0, "cacheRead": 0}


def ends_a_line(path, offset):
    """Whether the byte before `offset` ends a line: the file still holds
    what was read from it, only longer."""
    if offset <= 0:
        return True
    try:
        with open(path, "rb") as f:
            f.seek(offset - 1)
            return f.read(1) == b"\n"
    except OSError:
        return False


def read_all(proj, old_files):
    """Every journal under `proj`: unchanged files as cached, grown ones from
    where their last read stopped, the rest from the start."""
    new_files = {}
    counts = {"files": 0, "full": 0, "tail": 0}
    for dirpath, _dirs, names in os.walk(proj):
        in_sub = "subagents" in Path(dirpath).parts
        for n in names:
            if not n.endswith(".jsonl"):
                continue
            p = os.path.join(dirpath, n)
            try:
                st = os.stat(p)
            except OSError:
                continue
            counts["files"] += 1
            ent = old_files.get(p)
            if ent and ent.get("size") == st.st_size and ent.get("mtime") == st.st_mtime_ns:
                new_files[p] = ent
                continue
            helper = helper_of(p) if in_sub else ""
            if ent and ent.get("size", 0) < st.st_size and ends_a_line(p, ent.get("offset", 0)):
                state = scan_file(p, in_sub, {k: ent[k] for k in ("offset", "recs", "pending", "ev")}, helper)
                counts["tail"] += 1
            else:
                state = scan_file(p, in_sub, helper=helper)
                counts["full"] += 1
            state.update(size=st.st_size, mtime=st.st_mtime_ns)
            new_files[p] = state
    return new_files, counts


def merge(files):
    """All files as one: records deduped by message id + request id
    (field-wise max), events by their ids."""
    merged = {}
    turns, compacts, away, skills = {}, {}, {}, {}
    listing = None
    for ent in files.values():
        for r in ent["recs"]:
            old = merged.get(r[K])
            if old is None:
                merged[r[K]] = [list(x) if isinstance(x, list) else x for x in r]
                continue
            for i in NUMS:
                if r[i] > old[i]:
                    old[i] = r[i]
            if not r[SIDE]:
                old[SIDE] = 0
            old[SKILL] = old[SKILL] or r[SKILL]
            old[HELPER] = old[HELPER] or r[HELPER]
            # The copy that saw more of the calls and their results.
            if (len(r[CALLS]), sum(c[2] for c in r[CALLS])) > (len(old[CALLS]), sum(c[2] for c in old[CALLS])):
                old[CALLS] = [list(c) for c in r[CALLS]]
            for i in (AGENTS, INV):
                if len(r[i]) > len(old[i]):
                    old[i] = [list(x) if isinstance(x, list) else x for x in r[i]]
        ev = ent.get("ev") or {}
        for t in ev.get("turns", ()):
            turns.setdefault(t[1], t)
        for c in ev.get("compacts", ()):
            compacts.setdefault(c[5], c)
        for a in ev.get("away", ()):
            away.setdefault(a[1], a)
        for s in ev.get("skills", ()):
            skills.setdefault((s[2], s[1]), s)
        got = ev.get("listing")
        if got and (listing is None or got["at"] >= listing["at"]):
            listing = got
    recs = sorted(merged.values(), key=lambda r: r[TS])
    return recs, list(turns.values()), list(compacts.values()), list(away.values()), list(skills.values()), listing


def day_of(ts):
    return datetime.fromtimestamp(ts).strftime("%Y-%m-%d")


def build_ledger(prices, recs, turns, compacts, away, skills, listing, nfiles, events_out=None):
    unpriced = set()
    days = {}
    day_sessions = {}

    def day(ts):
        d = day_of(ts)
        e = days.get(d)
        if e is None:
            e = days[d] = {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0,
                           "usd": 0.0, "rewarms": 0, "wasteTokens": 0, "wasteUsd": 0.0,
                           "sessions": 0, "maxContext": 0,
                           "turns": 0, "steps": 0, "mainContext": 0, "subUsd": 0.0, "subTokens": 0,
                           "think": 0, "compactAuto": 0, "compactIdle": 0, "compactManual": 0,
                           "compactSaved": 0, "away": 0, "idleGaps1h": 0, "rewarmGaps": [],
                           "models": {}, "tools": {}, "skills": {}, "agents": {}, "ids": []}
        return d, e

    known_skills = set(listing["names"]) if listing else set()
    for r in recs:
        if r[INV]:
            known_skills.update(r[INV])
        if r[SKILL]:
            known_skills.add(r[SKILL])
    for s in skills:
        if not s[3]:
            known_skills.add(s[1])

    for r in recs:
        d, e = day(r[TS])
        pr = price_for(prices, r[MODEL], unpriced)
        usd = (r[IN] * pr["input"] + r[OUT] * pr["output"] + r[CR] * pr["cacheRead"]
               + r[W5] * pr["cacheWrite5m"] + r[W1] * pr["cacheWrite1h"]) / 1e6
        context = r[IN] + r[CR] + r[CW]
        e["input"] += r[IN]
        e["output"] += r[OUT]
        e["cacheRead"] += r[CR]
        e["cacheWrite"] += r[CW]
        e["usd"] += usd
        e["maxContext"] = max(e["maxContext"], context)
        e["think"] += r[THINK]
        if r[SIDE]:
            e["subUsd"] += usd
            e["subTokens"] += context + r[OUT]
            # What each kind of helper cost, from its own responses.
            a = e["agents"].setdefault(r[HELPER] or "other", [0, 0, 0.0])
            a[1] += context + r[OUT]
            a[2] += usd
        else:
            e["steps"] += 1
            e["mainContext"] += context
        if r[SES]:
            day_sessions.setdefault(d, set()).add(short_id(r[SES]))
        m = e["models"].setdefault(r[MODEL], [0, 0.0, 0])
        m[0] += 1
        m[1] += usd
        m[2] += r[OUT]
        for name, err, chars in r[CALLS]:
            t = e["tools"].setdefault(name, [0, 0, 0])
            t[0] += 1
            t[1] += err
            t[2] += chars
        for kind in r[AGENTS]:
            e["agents"].setdefault(kind, [0, 0, 0.0])[0] += 1
        for name in r[INV]:
            e["skills"].setdefault(name, [0, 0, 0.0])[0] += 1
        if r[SKILL]:
            s = e["skills"].setdefault(r[SKILL], [0, 0, 0.0])
            s[1] += 1
            s[2] += usd

    for ts, name, _pid, guess in skills:
        if guess and name not in known_skills:
            continue  # a slash command that is no skill (/model, /voice...)
        _d, e = day(ts)
        e["skills"].setdefault(name, [0, 0, 0.0])[0] += 1
    for ts, _pid, _ses in turns:
        day(ts)[1]["turns"] += 1
    for ts, trigger, pre, post, precomputed, _uid in compacts:
        _d, e = day(ts)
        if trigger == "manual":
            e["compactManual"] += 1
        elif precomputed:
            e["compactIdle"] += 1
        else:
            e["compactAuto"] += 1
        e["compactSaved"] += max(0, pre - post)
    for ts, _uid in away:
        day(ts)[1]["away"] += 1

    # Re-warm detection and pauses: main-conversation responses only, per session.
    last_ts = {}
    for r in recs:
        if r[SIDE] or not r[SES]:
            continue
        prev = last_ts.get(r[SES])
        last_ts[r[SES]] = r[TS]
        if prev is None:
            continue
        gap = r[TS] - prev
        if gap > TTL_1H:
            day(r[TS])[1]["idleGaps1h"] += 1
        if r[CW] < MIN_REWARM_WRITE:
            continue
        ttl = TTL_5M if (r[W5] > 0 and r[W1] == 0 and not r[UNK]) else TTL_1H
        if gap > ttl:
            pr = price_for(prices, r[MODEL], unpriced)
            wp = pr["cacheWrite1h"] if r[W1] > 0 else pr["cacheWrite5m"]
            waste = r[CW] * (wp - pr["cacheRead"]) / 1e6
            _d, e = day(r[TS])
            e["rewarms"] += 1
            e["wasteTokens"] += r[CW]
            e["wasteUsd"] += waste
            e["rewarmGaps"].append(round(gap / 60.0))
            if events_out is not None:
                events_out.append((r[CW], r[SES], gap / 60.0, r[TS], waste))

    for d, e in days.items():
        ids = day_sessions.get(d, set())
        e["sessions"] = len(ids)
        e["ids"] = sorted(ids)
        e["usd"] = round(e["usd"], 4)
        e["wasteUsd"] = round(e["wasteUsd"], 4)
        e["subUsd"] = round(e["subUsd"], 4)
        for m in e["models"].values():
            m[1] = round(m[1], 4)
        for s in e["skills"].values():
            s[2] = round(s[2], 4)
        for a in e["agents"].values():
            a[2] = round(a[2], 4)
        if len(e["tools"]) > TOP_TOOLS:
            ranked = sorted(e["tools"].items(), key=lambda kv: -kv[1][2])
            kept = dict(ranked[:TOP_TOOLS])
            rest = [0, 0, 0]
            for _n, t in ranked[TOP_TOOLS:]:
                rest = [a + b for a, b in zip(rest, t)]
            other = kept.setdefault("other", [0, 0, 0])
            kept["other"] = [a + b for a, b in zip(other, rest)]
            e["tools"] = kept

    keys = sorted(days)
    return {
        "version": LEDGER_VERSION,
        "builtAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "firstDay": keys[0] if keys else "",
        "lastDay": keys[-1] if keys else "",
        "filesRead": nfiles,
        "unpricedModels": sorted(unpriced),
        "water": prices.get("water") or {"mlPer1kOutputTokens": None, "source": "", "note": ""},
        # The skills Claude Code lists at the start of a session, the latest
        # list: their names, how many, and the listing's size in characters.
        "skillListing": ({"count": listing["count"], "chars": listing["chars"], "names": sorted(listing["names"])}
                         if listing else None),
        "days": {k: days[k] for k in keys},
    }


def run(proj, data, prices_path=PRICES, list_models=False, top=0, quiet=False):
    t0 = time.time()
    prices = load_json(prices_path) or {"models": {}, "fallback": None}
    cache_path = data / "scan-cache.json"
    cache = load_json(cache_path)
    if not isinstance(cache, dict) or cache.get("version") != CACHE_VERSION:
        cache = {"version": CACHE_VERSION, "files": {}}
    files, counts = read_all(proj, cache["files"])
    cache["files"] = files
    write_atomic(cache_path, json.dumps(cache, separators=(",", ":")))

    recs, turns, compacts, away, skills, listing = merge(files)
    if list_models:
        cnt = {}
        for r in recs:
            cnt[r[MODEL]] = cnt.get(r[MODEL], 0) + 1
        print(json.dumps(cnt, indent=1))

    events = []
    ledger = build_ledger(prices, recs, turns, compacts, away, skills, listing, counts["files"], events)
    write_atomic(data / "ledger.json", json.dumps(ledger, ensure_ascii=False, indent=1))

    if top:
        for cw, ses, gap, ts, waste in sorted(events, reverse=True)[:top]:
            print("rewarm %s session=%s gap=%.0f min tokens=%d waste=$%.4f"
                  % (day_of(ts), short_id(ses), gap, cw, waste))
    days = ledger["days"].values()
    if not quiet:
        print("days=%d files=%d full=%d tail=%d usd=%.2f wasteUsd=%.2f rewarms=%d time=%.1fs"
              % (len(ledger["days"]), counts["files"], counts["full"], counts["tail"],
                 sum(e["usd"] for e in days), sum(e["wasteUsd"] for e in days),
                 sum(e["rewarms"] for e in days), time.time() - t0))
    return ledger, counts


# ---------------------------------------------------------------- self-test

def _line(o):
    return json.dumps(o, separators=(",", ":")) + "\n"


def _assistant(ts, mid, blocks, usage, model="claude-opus-5-5", side=False, skill=None, session="s1"):
    o = {"parentUuid": "p", "isSidechain": side, "type": "assistant", "timestamp": ts,
         "sessionId": session, "requestId": "r-" + mid,
         "message": {"id": mid, "model": model, "content": blocks, "usage": usage}}
    if skill:
        o["attributionSkill"] = skill
    return o


def _user(ts, content, **extra):
    o = {"parentUuid": "p", "isSidechain": False, "type": "user", "timestamp": ts,
         "sessionId": "s1", "uuid": extra.pop("uuid", "u-" + ts), "message": {"role": "user", "content": content}}
    o.update(extra)
    return o


def self_test():
    """A made-up journal: every kind of row this scan reads, streamed
    duplicates, a cloud model id, bookkeeping, a line half written; then the
    journal grows and only its tail is read."""
    tmp = Path(tempfile.mkdtemp(prefix="token-chan-scan-"))
    try:
        proj = tmp / "projects" / "p"
        (proj / "s1" / "subagents").mkdir(parents=True)
        data = tmp / "data"
        prices = tmp / "prices.json"
        prices.write_text(json.dumps({"models": {"claude-opus-5-5": {
            "input": 4, "output": 20, "cacheWrite5m": 5, "cacheWrite1h": 8, "cacheRead": 0.2}},
            "fallback": "claude-opus-5-5"}), encoding="utf-8")
        usage = {"input_tokens": 10, "output_tokens": 100, "cache_read_input_tokens": 1000,
                 "cache_creation_input_tokens": 0, "output_tokens_details": {"thinking_tokens": 40}}
        human = {"kind": "human"}
        rows = [
            {"type": "data-flow-records", "records": ["x" * 50]},
            _user("2026-12-01T10:00:00Z", "hello", promptId="P1", promptSource="typed", origin=human),
            _user("2026-12-01T10:00:01Z", "<system-reminder>x</system-reminder>", promptId="P1",
                  promptSource="sdk", origin=human),
            _user("2026-12-01T10:00:02Z", "meta", promptId="P0", isMeta=True),
            _user("2026-12-01T10:00:03Z", "<task-notification>x", promptId="P9", origin={"kind": "task-notification"}),
            _assistant("2026-12-01T10:00:05Z", "m1", [{"type": "thinking", "thinking": "..."}], usage),
            _assistant("2026-12-01T10:00:05Z", "m1", [
                {"type": "tool_use", "id": "t1", "name": "Read", "input": {"file_path": "C:/secret/path"}},
                {"type": "tool_use", "id": "t2", "name": "mcp__tick__list", "input": {}}], usage),
            _user("2026-12-01T10:00:06Z", [{"type": "tool_result", "tool_use_id": "t1", "content": "a" * 700}]),
            _user("2026-12-01T10:00:07Z", [{"type": "tool_result", "tool_use_id": "t2", "is_error": True,
                                           "content": [{"type": "text", "text": "b" * 30}, {"type": "image"}]}]),
            _user("2026-12-01T10:01:00Z", "<command-name>/deep-research</command-name>", promptId="P2", origin=human),
            _user("2026-12-01T10:01:00Z", "skill text", promptId="P2", isMeta=True,
                  invokedSkill={"name": "deep-research", "path": "C:/secret/skill"}),
            _user("2026-12-01T10:01:01Z", "<command-name>/model</command-name>", promptId="P3", origin=human),
            _assistant("2026-12-01T10:02:00Z", "m2", [
                {"type": "tool_use", "id": "t3", "name": "Skill", "input": {"skill": "grow-review"}},
                {"type": "tool_use", "id": "t4", "name": "Agent",
                 "input": {"subagent_type": "Explore", "description": "secret", "prompt": "secret"}}],
                usage, model="us.anthropic.claude-opus-5-5-v1", skill="deep-research"),
            _user("2026-12-01T10:02:01Z", [{"type": "tool_result", "tool_use_id": "t3", "content": "ok"}]),
            {"parentUuid": "p", "isSidechain": False, "type": "attachment", "timestamp": "2026-12-01T10:00:00Z",
             "attachment": {"type": "skill_listing", "content": "c" * 3500, "skillCount": 3,
                            "names": ["deep-research", "grow-review", "docs"]}},
            {"parentUuid": None, "isSidechain": False, "type": "system", "subtype": "compact_boundary",
             "timestamp": "2026-12-01T12:00:00Z", "uuid": "c1",
             "compactMetadata": {"trigger": "auto", "preTokens": 200000, "postTokens": 20000, "precomputed": True}},
            {"parentUuid": None, "isSidechain": False, "type": "system", "subtype": "compact_boundary",
             "timestamp": "2026-12-01T12:30:00Z", "uuid": "c2",
             "compactMetadata": {"trigger": "manual", "preTokens": 50000, "postTokens": 10000}},
            {"parentUuid": "p", "isSidechain": False, "type": "system", "subtype": "away_summary",
             "timestamp": "2026-12-01T12:40:00Z", "uuid": "a1", "content": "secret"},
            # Back after two hours: the cache is written again.
            _assistant("2026-12-01T12:05:00Z", "m3", [{"type": "text", "text": "secret"}],
                       {"input_tokens": 5, "output_tokens": 10, "cache_read_input_tokens": 0,
                        "cache_creation_input_tokens": 30000,
                        "cache_creation": {"ephemeral_5m_input_tokens": 30000, "ephemeral_1h_input_tokens": 0}}),
        ]
        journal = proj / "s1.jsonl"
        with open(journal, "w", encoding="utf-8", newline="\n") as f:
            f.writelines(_line(o) for o in rows)
            f.write('{"parentUuid":"p","type":"user","timestamp":"2026-12-01T13:00:00Z"')  # half written
        helper = proj / "s1" / "subagents" / "agent-x.jsonl"
        helper.write_text(_line(_assistant("2026-12-01T10:02:10Z", "h1", [], usage, side=True)), encoding="utf-8")
        (proj / "s1" / "subagents" / "agent-x.meta.json").write_text(
            json.dumps({"agentType": "Explore", "description": "secret"}), encoding="utf-8")

        ledger, counts = run(proj, data, prices, quiet=True)
        d = ledger["days"]["2026-12-01"] if "2026-12-01" in ledger["days"] else next(iter(ledger["days"].values()))
        checks = [
            ("files read whole", counts["full"] == 2),
            ("turns: typed and desktop parts once, no meta or notices", d["turns"] == 3),
            ("steps: main responses, duplicates once", d["steps"] == 3),
            ("helper's response counted apart", d["subTokens"] == 1110 and d["subUsd"] > 0),
            ("thinking tokens", d["think"] == 120),
            ("cloud prefix dropped, the model priced", all(m.startswith("claude-") for m in d["models"])
             and not ledger["unpricedModels"]),
            ("Read: one call, its characters", d["tools"]["Read"] == [1, 0, 700]),
            ("MCP: an error, text and a picture", d["tools"]["mcp__tick__list"] == [1, 1, 30 + IMAGE_CHARS]),
            ("helper by type: the call, its own tokens and cost", list(d["agents"]) == ["Explore"]
             and d["agents"]["Explore"][:2] == [1, 1110] and d["agents"]["Explore"][2] > 0),
            ("skill by hand once, by the Skill tool once, /model no skill",
             d["skills"].get("deep-research", [0])[0] == 1 and d["skills"].get("grow-review", [0])[0] == 1
             and "model" not in d["skills"]),
            ("work under a skill", d["skills"]["deep-research"][1] == 1 and d["skills"]["deep-research"][2] > 0),
            ("compactions by kind", (d["compactIdle"], d["compactAuto"], d["compactManual"]) == (1, 0, 1)),
            ("compaction saved", d["compactSaved"] == 220000),
            ("away", d["away"] == 1),
            ("cold cache written again after a pause", d["rewarms"] == 1 and d["rewarmGaps"] == [123]),
            ("pause over an hour", d["idleGaps1h"] == 1),
            ("skill listing", ledger["skillListing"]["count"] == 3 and ledger["skillListing"]["chars"] == 3500),
        ]
        text = json.dumps(ledger) + (data / "scan-cache.json").read_text(encoding="utf-8")
        checks.append(("no text, path, prompt or description kept",
                       not any(word in text for word in ("secret", "aaaa", "hello", "C:/"))))

        # The journal grows: the half-written line is finished, the helper's
        # result comes, and only the new part is read.
        with open(journal, "a", encoding="utf-8", newline="\n") as f:
            f.write(',"sessionId":"s1","uuid":"u9","promptId":"P4","origin":{"kind":"human"},'
                    '"message":{"role":"user","content":"more"}}\n')
            f.write(_line(_user("2026-12-01T13:00:01Z", [{"type": "tool_result", "tool_use_id": "t4", "content": "d" * 50}])))
        ledger, counts = run(proj, data, prices, quiet=True)
        d = ledger["days"]["2026-12-01"] if "2026-12-01" in ledger["days"] else next(iter(ledger["days"].values()))
        checks += [
            ("grown file read from where it stopped", counts["tail"] == 1 and counts["full"] == 0),
            ("the finished line is a turn", d["turns"] == 4),
            ("a result joined to a call read before", d["tools"]["Agent"] == [1, 0, 50]),
            ("nothing counted twice", d["steps"] == 3 and d["tools"]["Read"] == [1, 0, 700]),
        ]
        ledger, counts = run(proj, data, prices, quiet=True)
        checks.append(("unchanged files not read", counts["tail"] == 0 and counts["full"] == 0))

        failed = [name for name, ok in checks if not ok]
        for name, ok in checks:
            print("%s %s" % ("ok  " if ok else "FAIL", name))
        print("self-test: %d of %d passed" % (len(checks) - len(failed), len(checks)))
        return 1 if failed else 0
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--projects", help="journals folder (default ~/.claude/projects)")
    ap.add_argument("--data", help="where ledger.json and the cache go (default the plugin's data/)")
    ap.add_argument("--list-models", action="store_true", help="print model ids found")
    ap.add_argument("--top", type=int, default=0, help="print N largest re-warm events")
    ap.add_argument("--self-test", action="store_true", help="check the scan on a made-up journal")
    args = ap.parse_args()
    if args.self_test:
        return self_test()
    proj = Path(args.projects) if args.projects else Path.home() / ".claude" / "projects"
    run(proj, Path(args.data) if args.data else DATA, list_models=args.list_models, top=args.top)
    return 0


if __name__ == "__main__":
    sys.exit(main())
