"""
The one door every scraper uses to read a source site.

Why it exists (owner, 2026-11-29): DUCK-WOD is a free, non-commercial aggregator that has
read these sites quietly for about a year. It must never burden the gyms it credits, and it
should stay as low-profile as it has always been. So every request:

- looks like the ordinary browser visit it always did (owner's decision: a named bot is
  what crawler lists catalogue — it would make us stand out, not behave better);
- is made at most once per run — a page read for one date is reused for the next
  (Ton Bridge and 1013 publish many days on one page; we used to fetch it 14 times);
- waits a moment between requests to the same site.

The real courtesy is volume: fetch_all.py asks only for what is missing or may still change.
robots.txt of every source was read on 2026-11-29; the pages we read are allowed.
"""
import os
import time
from urllib.parse import urlparse

import requests

USER_AGENT = (
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
    'AppleWebKit/537.36 (KHTML, like Gecko) '
    'Chrome/120.0.0.0 Safari/537.36'
)

# Seconds between two requests to the same host. Tests set DUCKWOD_POLITE_DELAY=0.
_DELAY = float(os.environ.get('DUCKWOD_POLITE_DELAY', '1.0'))

_cache = {}
_last_hit = {}
_count = {'requests': 0, 'reused': 0}


def get(url, timeout=15, headers=None):
    """Drop-in for requests.get(url, timeout=..., headers=...). `headers` is ignored:
    the User-Agent is always ours. Same URL in the same run → same response, no request."""
    if url in _cache:
        _count['reused'] += 1
        return _cache[url]
    host = urlparse(url).netloc
    wait = _DELAY - (time.monotonic() - _last_hit.get(host, -1e9))
    if wait > 0:
        time.sleep(wait)
    hdrs = {
        'User-Agent': USER_AGENT,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    }
    if host.endswith('crossfit.com'):
        # crossfit.com's cache serves a stale, workout-less copy to compressed requests
        # (checked 2026-11-29: gzip → 147 KB shell, identity → the real post).
        hdrs['Accept-Encoding'] = 'identity'
    try:
        r = requests.get(url, timeout=timeout, headers=hdrs)
    finally:
        _last_hit[host] = time.monotonic()
        _count['requests'] += 1
    _cache[url] = r
    return r


def stats():
    return dict(_count)
