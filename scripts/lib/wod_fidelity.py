"""
Offline checks for the daily-workout readers. Called by scripts/wod-display-fidelity.test.js.

Never touches the network (owner, 2026-12-24: "no action on the pages on the internet — only
what we already hold"). It reads two things that are already on disk:
  - scripts/fixtures/scrapers/*.html — pages written down by hand from what the browser showed;
  - data/workouts.json — the ~14 days we keep, exactly as the app shows them today.

Prints one JSON object on stdout.
"""
import contextlib
import io
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'backend' / 'scrapers'))
sys.path.insert(0, str(ROOT / 'backend'))

import socket  # noqa: E402


def _no_network(*a, **k):
    raise RuntimeError('wod_fidelity: a network call was attempted — these checks are offline')


socket.socket.connect = _no_network          # belt and braces: any request fails loudly
socket.create_connection = _no_network

import myleo  # noqa: E402
import restoration  # noqa: E402
from html import escape  # noqa: E402

FIX = ROOT / 'scripts' / 'fixtures' / 'scrapers'


def quiet(fn, *a):
    with contextlib.redirect_stdout(io.StringIO()):
        return fn(*a)


def words(sections):
    """What the athlete reads, in order — titles, sub-titles, lines; spacing left out."""
    out = []
    for s in sections:
        out.append(('T', s.get('title', '')))
        if s.get('sub_title'):
            out.append(('S', s['sub_title']))
        out += [('L', l) for l in s.get('lines', []) if l.strip()]
    return out


def myleo_page_from_stored(w):
    """Write a stored myleo day back as the page it came from: one paragraph per run of lines
    between spacers, the section letter on the first. Used to prove the new reader keeps every
    word of every day we hold, in order."""
    paras = []
    for i, s in enumerate(w.get('sections', [])):
        head = [f"{chr(97 + i % 26)}) {s.get('title', '').lower()}"]
        if s.get('sub_title'):
            head.append(s['sub_title'])
        block = head
        for l in s.get('lines', []):
            if not l.strip():
                if block:
                    paras.append(block)
                block = []
                continue
            block.append(l[2:] if l.startswith('* ') else l)
        if block:
            paras.append(block)
    body = '\n'.join('<p>' + '<br>'.join(escape(x) for x in p) + '</p>' for p in paras)
    return f'<html><body><article>\n{body}\n</article></body></html>'


def main():
    out = {'myleo_fixtures': {}, 'myleo_stored': []}
    for f in sorted(FIX.glob('myleo-*.html')):
        r = quiet(myleo.parse_page, f.read_text(encoding='utf-8'), f.stem[6:16], 'fixture')
        out['myleo_fixtures'][f.stem] = r['sections'] if r else None

    data = json.loads((ROOT / 'data' / 'workouts.json').read_text(encoding='utf-8'))
    for day, ws in sorted(data.get('workouts', {}).items()):
        for w in ws:
            if w.get('source') != 'myleo':
                continue
            r = quiet(myleo.parse_page, myleo_page_from_stored(w), day, w.get('url', ''))
            got = words(r['sections']) if r else []
            want = [(k, v[2:] if v.startswith('* ') else v) for k, v in words(w['sections'])]
            got = [(k, v[2:] if v.startswith('* ') else v) for k, v in got]
            out['myleo_stored'].append({'date': day, 'same_words': got == want,
                                        'want': len(want), 'got': len(got)})
    out['restoration_stored'] = []
    for day, ws in sorted(data.get('workouts', {}).items()):
        for w in ws:
            if w.get('source') != 'restoration':
                continue
            before = w['sections']
            after = restoration.tidy_sections(before)
            # Every line the athlete reads before is read after, in order — less only an exact
            # quoted copy of the title, and the level names, which move up into the titles.
            want, labels = [], []
            for sec in before:
                lv = restoration._LEVELS_TITLE.match(sec.get('title', ''))
                if lv and sec.get('sub_title') and restoration._LEVEL_LABEL.match(sec['sub_title']):
                    labels.append(sec['sub_title'].rstrip(':').strip())
                for l in sec.get('lines', []):
                    if not l.strip() or (l[:1] in restoration._QUOTES and
                                         restoration._same_name(l, sec.get('title', ''))):
                        continue
                    if lv and restoration._LEVEL_LINE.match(l):
                        labels.append(l.rstrip(':').strip())
                        continue
                    want.append(l)
            got = [l for sec in after for l in sec['lines'] if l.strip()]
            titled = [t.split(' · ', 1)[1] for t in (s['title'] for s in after) if ' · ' in t]
            out['restoration_stored'].append({
                'date': day,
                'same_words': got == want,
                'levels_in_titles': titled == labels,
                'levels': len(labels),
                'no_label_left_as_a_line': not any(restoration._LEVEL_LINE.match(l)
                                                   for s in after for l in s['lines']),
                'no_empty_part': all(s['lines'] for s in after),
                'stable': restoration.tidy_sections(after) == after,
                'sections': after,
            })
    json.dump(out, sys.stdout, ensure_ascii=False)


if __name__ == '__main__':
    main()
