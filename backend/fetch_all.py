#!/usr/bin/env python3
"""
DUCK-WOD – Main Fetch Script

Keeps the last 14 Israel-calendar days of workouts from each source in data/workouts.json.

Gentle by design (owner, 2026-11-29 — a free, non-commercial aggregator must never burden
the gyms it credits). Each run asks a site only for what is still missing or may still change:

- a day we already hold, parsed by the current parser, is NEVER requested again;
- "today" is re-checked every run (a gym may publish or edit during the day);
- a missing day is retried for RETRY_DAYS days, then left alone;
- when a parser is improved its PARSER_VERSION goes up, and the stored days of that source
  are re-read ONCE so the fix reaches the history too;
- a failed re-read never deletes what we already hold.

The file is rewritten only when a workout actually changed, so a run that finds nothing new
makes no commit and no deploy.

"Today" = Israel date (Asia/Jerusalem) so the app and fetch use the same calendar day.
"""
import json, sys
from datetime import datetime, timedelta
from pathlib import Path


def today_israel():
    """Date string for today in Israel (YYYY-MM-DD). Matches frontend localDate when user is in Israel."""
    try:
        from zoneinfo import ZoneInfo
        return datetime.now(ZoneInfo('Asia/Jerusalem')).strftime('%Y-%m-%d')
    except Exception:
        return datetime.now().strftime('%Y-%m-%d')


sys.path.insert(0, str(Path(__file__).parent))

# Windows terminals may default to cp1255/cp1252 and crash on emoji output.
try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

from scrapers.myleo        import fetch_workout as fetch_myleo
from scrapers.crossfit_com  import fetch_workout as fetch_crossfit_com
from scrapers.restoration   import fetch_workout as fetch_restoration
from scrapers.cf1013        import fetch_workout as fetch_cf1013
from scrapers.tonbridge     import fetch_workout as fetch_tonbridge
from scrapers.heroes        import fetch_hero, fetch_all_heroes
from scrapers.benchmarks    import fetch_all_benchmarks, fetch_benchmarks_for_days
from scrapers.open_wods     import fetch_open, fetch_all_open
from scrapers._polite       import stats as polite_stats
from scrapers._notes        import mark_notes

DATA_DIR  = Path(__file__).parent.parent / 'data'
DATA_FILE = DATA_DIR / 'workouts.json'
DAYS       = 14
RETRY_DAYS = 3      # today + 2 days back: a late post is still picked up, older gaps are left alone

# Bump a source's number when its parser changes → its stored days are re-read once.
PARSER_VERSION = {
    'myleo': 2,        # 2026-11-29: underlined paragraph opens its own section
    'restoration': 2,  # 2026-11-29: reads the Wodify structure; links stay inside their line
    'tonbridge': 2,    # 2026-11-29: keeps the author's line breaks; "Metcon:- name" headings
    'crossfit_com': 2, # 2026-11-29: reads only the workout block; rest days and extras left out
}

# Text that is never part of a workout — page furniture the old parsers sometimes swallowed.
_NOT_A_WORKOUT = ('commented on:', 'comment url copied', 'see course photos',
                  'drill the movement', 'read more')
_WEEKDAYS = ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')


def looks_broken(w):
    lines = [l.lower() for s in w.get('sections', []) for l in s.get('lines', [])]
    if not lines:
        return True
    if lines[0].startswith('rest day') or lines[0].strip() in _WEEKDAYS:
        return True
    return any(any(m in l for m in _NOT_A_WORKOUT) for l in lines)

# Sites we read over the network. The other three come from the local warehouse
# (data/special_cache.json), cost no request, and are chosen once per day and kept.
WEB_SOURCES = {'myleo', 'crossfit_com', 'restoration', 'cf1013', 'tonbridge'}

SCRAPERS = [
    # (id, display_name, fetch_fn)
    ('myleo',        'myleo CrossFit',              fetch_myleo),
    ('crossfit_com', 'CrossFit.com',                fetch_crossfit_com),
    ('restoration',  'CrossFit Restoration',        fetch_restoration),
    ('cf1013',       'CrossFit 1013',               fetch_cf1013),
    ('tonbridge',    'CrossFit Ton Bridge',         fetch_tonbridge),
    ('hero',         'CrossFit Hero Workouts',      fetch_hero),
    ('benchmark',    'CrossFit Benchmark Workouts', None),
    ('open',         'CrossFit Open Workouts',      fetch_open),
]

# Sources that existed once and must not linger in the file.
RETIRED_SOURCES = {'panda', 'arch', 'linchpin', 'postal'}


def load():
    if DATA_FILE.exists():
        try:
            with open(DATA_FILE, encoding='utf-8') as f:
                return json.load(f)
        except json.JSONDecodeError as e:
            print(f"⚠️  JSON corrupt, starting fresh: {e}")
        except Exception as e:
            print(f"⚠️  Load error: {e}")
    return {'workouts': {}}


def _canon(workouts):
    return json.dumps(workouts, sort_keys=True, ensure_ascii=False)


def save(data, before):
    """Write only when a workout changed. `last_updated` alone is not a change: rewriting it
    used to commit — and redeploy the site — on runs that found nothing new."""
    if _canon(data['workouts']) == before:
        print("\n💤 Nothing changed — file left as is (no commit, no deploy).")
        return False
    DATA_DIR.mkdir(exist_ok=True, parents=True)
    data['last_updated'] = datetime.now().isoformat()
    with open(DATA_FILE, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    print(f"\n💾 Saved to {DATA_FILE.resolve()}")
    return True


def needs_fetch(src_id, date_str, stored, today, age_days):
    """Should this run ask for (source, day)? See the module docstring."""
    if stored is None:
        return age_days < RETRY_DAYS
    if stored.get('parser', 1) != PARSER_VERSION.get(src_id, 1):
        return True
    return src_id in WEB_SOURCES and date_str == today


def main():
    print("🦆 DUCK-WOD Fetcher")
    print("=" * 50)
    data = load()
    data.setdefault('workouts', {})
    before = _canon(data['workouts'])
    today = today_israel()
    stats = {'ok': 0, 'kept': 0, 'fail': 0, 'cached': 0, 'left': 0}

    try:
        print("\n📦 Special warehouses (refreshed monthly)...")
        fetch_all_heroes()
        fetch_all_benchmarks()
        fetch_all_open()
    except Exception as e:
        print(f"    ⚠️  Special warehouse refresh failed: {e}")

    try:
        from zoneinfo import ZoneInfo
        now_i = datetime.now(ZoneInfo('Asia/Jerusalem'))
    except Exception:
        now_i = datetime.now()
    dates = [now_i - timedelta(days=i) for i in range(DAYS)]

    for date_str in list(data['workouts']):
        data['workouts'][date_str] = [w for w in data['workouts'][date_str]
                                      if w.get('source') not in RETIRED_SOURCES]
        for w in data['workouts'][date_str]:
            if looks_broken(w):
                w['parser'] = 0        # re-read it once; dropped below if the site has nothing
                w['_broken'] = True

    # Benchmark: one per day, no name repeated inside the window. A day keeps its benchmark
    # once chosen — the old code re-shuffled the whole fortnight every midnight.
    held_names = {w['sections'][0]['title']
                  for ws in data['workouts'].values() for w in ws
                  if w.get('source') == 'benchmark' and w.get('sections')}
    bench_pool = None

    for age, date in enumerate(dates):
        date_str = date.strftime('%Y-%m-%d')
        day = data['workouts'].setdefault(date_str, [])
        print(f"\n📅 {date_str}")
        for src_id, src_name, fetch_fn in SCRAPERS:
            stored = next((w for w in day if w.get('source') == src_id), None)
            if not needs_fetch(src_id, date_str, stored, today, age):
                stats['cached' if stored else 'left'] += 1
                continue
            print(f"  ⬇ {src_name}...")
            try:
                if src_id == 'benchmark':
                    if bench_pool is None:
                        bench_pool = fetch_benchmarks_for_days(
                            [now_i - timedelta(days=i) for i in range(60)])
                    wod = next((b for b in bench_pool
                                if b['sections'][0]['title'] not in held_names), None)
                    if wod:
                        wod = dict(wod, date=date_str)
                        held_names.add(wod['sections'][0]['title'])
                else:
                    wod = fetch_fn(date)
            except Exception as e:
                print(f"    ❌ Exception: {e}")
                wod = None
            if wod and wod.get('sections') and any(s.get('lines') for s in wod['sections']):
                wod['parser'] = PARSER_VERSION.get(src_id, 1)
                if stored is not None:
                    day[day.index(stored)] = wod     # same place: order changes are not news
                else:
                    day.append(wod)
                stats['ok'] += 1
                print("    ✅ Success")
            elif stored is not None and stored.get('_broken'):
                day.remove(stored)
                stats['fail'] += 1
                print("    🧹 Stored entry was page furniture, not a workout — removed")
            elif stored is not None:
                # Keep it — and stamp the current parser so an old day the site no longer
                # serves is not asked for again on every run.
                stored['parser'] = PARSER_VERSION.get(src_id, 1)
                stats['kept'] += 1
                print("    ↩ No answer — keeping what we already have")
            else:
                stats['fail'] += 1
                print("    ❌ No workout returned")

    # Coaching notes ("Loading Notes:", "Stimulus:", "(Score is …)") are marked so the app
    # shows them as notes. Local and idempotent — no request, no change on the next run.
    for ws in data['workouts'].values():
        for w in ws:
            mark_notes(w.get('sections'))

    cutoff = (now_i - timedelta(days=DAYS)).strftime('%Y-%m-%d')
    for k in [k for k in data['workouts'] if k < cutoff]:
        del data['workouts'][k]

    save(data, before)

    counts = {}
    for wods in data['workouts'].values():
        for w in wods:
            counts[w['source']] = counts.get(w['source'], 0) + 1
    net = polite_stats()
    print("\n" + "=" * 50)
    print(f"✅ Fetched: {stats['ok']}   ↩ Kept on failure: {stats['kept']}   ❌ Missing: {stats['fail']}")
    print(f"💾 Already held: {stats['cached']}   ⏭  Not asked: {stats['left']}")
    print(f"🌐 Requests to source sites this run: {net['requests']} (reused in-run: {net['reused']})")
    print("\n📦 Per source:")
    labels = {s[0]: s[1] for s in SCRAPERS}
    for sid, cnt in sorted(counts.items()):
        print(f"  {labels.get(sid, sid)}: {cnt}")
    print("=" * 50)


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print("\n⚠️  Interrupted")
    except Exception as e:
        import traceback
        print(f"\n❌ Fatal: {e}")
        traceback.print_exc()
