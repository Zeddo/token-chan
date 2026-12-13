#!/usr/bin/env python3
"""token-chan scanner: per-day usage ledger from Claude Code session journals.

Streams ~/.claude/projects/**/*.jsonl, extracts one record per API response
(deduped by message id + request id), and writes data/ledger.json.
Standard library only.
"""
import argparse
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PRICES = ROOT / "tools" / "prices.json"
LEDGER = ROOT / "data" / "ledger.json"
CACHE = ROOT / "data" / "scan-cache.json"
CACHE_VERSION = 1

MIN_REWARM_WRITE = 20000
TTL_5M = 5 * 60
TTL_1H = 60 * 60

# Record layout (stored as lists in the cache to keep it small):
# 0 key, 1 ts(epoch s), 2 session, 3 sidechain(0/1), 4 model,
# 5 input, 6 output, 7 cacheRead, 8 cacheWrite, 9 write5m, 10 write1h
K, TS, SES, SIDE, MODEL, IN, OUT, CR, CW, W5, W1 = range(11)


def parse_ts(s):
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        return datetime.fromisoformat(s).timestamp()
    except Exception:
        return None


def num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else 0


def scan_file(path, in_subagent):
    """Return records of one journal file (deduped within the file)."""
    recs = {}
    anon = 0
    try:
        fh = open(path, "r", encoding="utf-8", errors="replace")
    except OSError:
        return []
    with fh:
        for line in fh:
            if '"usage"' not in line:
                continue
            try:
                o = json.loads(line)
            except Exception:
                continue  # broken line
            if not isinstance(o, dict):
                continue
            m = o.get("message")
            if not isinstance(m, dict):
                continue
            u = m.get("usage")
            if not isinstance(u, dict):
                continue
            model = m.get("model") or ""
            if not model or model.startswith("<"):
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
            if cw and not (w5 or w1):
                w5 = cw  # bucket unknown: priced as 5m, gap rule treats as unknown
                unknown = True
            else:
                unknown = False
            r = [key, ts, o.get("sessionId") or o.get("session_id") or "",
                 1 if (o.get("isSidechain") or in_subagent) else 0, model,
                 num(u.get("input_tokens")), num(u.get("output_tokens")),
                 num(u.get("cache_read_input_tokens")), cw, w5, w1]
            if unknown:
                r.append(1)
            old = recs.get(key)
            if old is None:
                recs[key] = r
            else:
                # streamed duplicates: keep the largest value per numeric field
                for i in (IN, OUT, CR, CW, W5, W1):
                    if r[i] > old[i]:
                        old[i] = r[i]
    return list(recs.values())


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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--projects", help="journals folder (default ~/.claude/projects)")
    ap.add_argument("--list-models", action="store_true", help="print model ids found")
    ap.add_argument("--top", type=int, default=0, help="print N largest re-warm events")
    args = ap.parse_args()

    t0 = time.time()
    proj = Path(args.projects) if args.projects else Path.home() / ".claude" / "projects"
    prices = load_json(PRICES) or {"models": {}, "fallback": None}

    cache = load_json(CACHE)
    if not isinstance(cache, dict) or cache.get("version") != CACHE_VERSION:
        cache = {"version": CACHE_VERSION, "files": {}}
    old_files = cache["files"]
    new_files = {}

    nfiles = 0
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
            nfiles += 1
            ent = old_files.get(p)
            if ent and ent.get("size") == st.st_size and ent.get("mtime") == st.st_mtime_ns:
                new_files[p] = ent
            else:
                new_files[p] = {"size": st.st_size, "mtime": st.st_mtime_ns,
                                "recs": scan_file(p, in_sub)}
    cache["files"] = new_files
    write_atomic(CACHE, json.dumps(cache, separators=(",", ":")))

    # Cross-file dedupe by message id + request id (field-wise max).
    merged = {}
    for ent in new_files.values():
        for r in ent["recs"]:
            old = merged.get(r[K])
            if old is None:
                merged[r[K]] = list(r)
            else:
                for i in (IN, OUT, CR, CW, W5, W1):
                    if r[i] > old[i]:
                        old[i] = r[i]
                if not r[SIDE]:
                    old[SIDE] = 0
    recs = sorted(merged.values(), key=lambda r: r[TS])

    if args.list_models:
        cnt = {}
        for r in recs:
            cnt[r[MODEL]] = cnt.get(r[MODEL], 0) + 1
        print(json.dumps(cnt, indent=1))

    unpriced = set()
    days = {}
    day_sessions = {}

    def day_of(ts):
        return datetime.fromtimestamp(ts).strftime("%Y-%m-%d")

    for r in recs:
        d = day_of(r[TS])
        e = days.setdefault(d, {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0,
                                "usd": 0.0, "rewarms": 0, "wasteTokens": 0, "wasteUsd": 0.0,
                                "sessions": 0, "maxContext": 0})
        pr = price_for(prices, r[MODEL], unpriced)
        e["input"] += r[IN]
        e["output"] += r[OUT]
        e["cacheRead"] += r[CR]
        e["cacheWrite"] += r[CW]
        e["usd"] += (r[IN] * pr["input"] + r[OUT] * pr["output"] + r[CR] * pr["cacheRead"]
                     + r[W5] * pr["cacheWrite5m"] + r[W1] * pr["cacheWrite1h"]) / 1e6
        e["maxContext"] = max(e["maxContext"], r[IN] + r[CR] + r[CW])
        if r[SES]:
            day_sessions.setdefault(d, set()).add(r[SES])

    # Re-warm detection: main-conversation responses only, per session.
    last_ts = {}
    events = []
    for r in recs:
        if r[SIDE] or not r[SES]:
            continue
        prev = last_ts.get(r[SES])
        last_ts[r[SES]] = r[TS]
        if prev is None or r[CW] < MIN_REWARM_WRITE:
            continue
        ttl = TTL_5M if (r[W5] > 0 and r[W1] == 0 and len(r) <= 11) else TTL_1H
        gap = r[TS] - prev
        if gap > ttl:
            pr = price_for(prices, r[MODEL], unpriced)
            wp = pr["cacheWrite1h"] if r[W1] > 0 else pr["cacheWrite5m"]
            waste = r[CW] * (wp - pr["cacheRead"]) / 1e6
            e = days[day_of(r[TS])]
            e["rewarms"] += 1
            e["wasteTokens"] += r[CW]
            e["wasteUsd"] += waste
            events.append((r[CW], r[SES], gap / 60.0, r[TS], waste))

    for d, e in days.items():
        e["sessions"] = len(day_sessions.get(d, ()))
        e["usd"] = round(e["usd"], 4)
        e["wasteUsd"] = round(e["wasteUsd"], 4)

    keys = sorted(days)
    ledger = {
        "builtAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "firstDay": keys[0] if keys else "",
        "lastDay": keys[-1] if keys else "",
        "filesRead": nfiles,
        "unpricedModels": sorted(unpriced),
        "water": prices.get("water") or {"mlPer1kOutputTokens": None, "source": "", "note": ""},
        "days": {k: days[k] for k in keys},
    }
    write_atomic(LEDGER, json.dumps(ledger, ensure_ascii=False, indent=1))

    if args.top:
        for cw, ses, gap, ts, waste in sorted(events, reverse=True)[:args.top]:
            print("rewarm %s session=%s gap=%.0f min tokens=%d waste=$%.4f"
                  % (day_of(ts), ses[:8], gap, cw, waste))
    tot = sum(e["usd"] for e in days.values())
    wst = sum(e["wasteUsd"] for e in days.values())
    print("days=%d files=%d usd=%.2f wasteUsd=%.2f rewarms=%d time=%.1fs"
          % (len(days), nfiles, tot, wst, sum(e["rewarms"] for e in days.values()),
             time.time() - t0))
    return 0


if __name__ == "__main__":
    sys.exit(main())
