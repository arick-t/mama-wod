"""
Mark coaching notes so the app shows them as notes (teal italic), not as exercises.

The app treats a line that starts with "*" as a note (index.html isAsteriskNoteLine).
This runs locally on stored workouts — it never contacts a source site — and it is
idempotent: a line already marked is left alone, so it can run on every fetch.

What counts as a note (owner, 2026-11-29: "Restoration writes NOTES explicitly and it shows
as part of the workout"):
  - a line opening with a note word and a colon: "Notes:", "Loading Notes:", "Intent:",
    "Primary Objective:", "Stimulus:", "Score:", "Flow:", "Coaching cues:", "Time Cap:" ...
  - every line after a bare notes heading ("Loading Notes:") until the next blank spacer
    or the end of the section — that is how Restoration lists its bullet notes;
  - a line that is entirely in parentheses: "(Score is Total Reps)", "(scale: C2B)";
  - "<something> Alternatives:", "Goals:", "Scoreboard:";
  - an explanatory sentence (50+ chars, ends with "."), or a long dash-led remark (60+).
What never counts: a line that opens with a number or a time — that is work to be done.
"""
import re

_NOTE_WORDS = (
    r'loading\s+notes?|coach(?:ing)?\s+(?:notes?|cues?)|athlete\s+notes?|notes?|intent|'
    r'primary\s+objective|secondary\s+objective|objectives?|stimulus(?:\s+and\s+strategy)?|'
    r'strategy|score|scoring|workout\s+flow|flow|cues?|tips?|focus|goal|purpose|'
    r'scaling|scale|time\s+cap|rest\s+between|why|goals?|scoreboard|'
    r'[\w\s]{0,30}alternatives?'
)
_NOTE_LEAD = re.compile(r'^(?:' + _NOTE_WORDS + r')\s*[:=\-–]', re.I)
_NOTE_HEADING = re.compile(r'^(?:' + _NOTE_WORDS + r')\s*:\s*$', re.I)
_WORK_LEAD = re.compile(r'^[\d:]')          # "10 Push-ups", ":30 hold", "2:00 Row"


def _is_note(line):
    s = line.strip()
    if not s or s.startswith('*'):
        return False
    if _NOTE_LEAD.match(s):
        return True
    if s.startswith('(') and s.endswith(')') and s.count('(') == s.count(')'):
        return True
    # An explanatory sentence: long, ends with a full stop, does not open with work.
    if len(s) >= 50 and s.endswith('.') and not _WORK_LEAD.match(s):
        return True
    # A long dash-led remark ("– Focus points here are …"). Short ones are options of work.
    if len(s) >= 60 and s[0] in '–—-' and not _WORK_LEAD.match(s.lstrip('–—- ')):
        return True
    return False


def mark_notes(sections):
    """Return the sections with note lines prefixed '* '. Exercises are never touched."""
    for sec in sections or []:
        lines = sec.get('lines') or []
        out = []
        in_block = False
        for ln in lines:
            if not isinstance(ln, str):
                out.append(ln)
                continue
            s = ln.strip()
            if s == '':
                in_block = False
                out.append(ln)
                continue
            if s.startswith('*'):
                out.append(ln)
                in_block = bool(_NOTE_HEADING.match(s.lstrip('* ').strip()))
                continue
            if _NOTE_HEADING.match(s):
                in_block = True
                out.append('* ' + s)
                continue
            if in_block and not _WORK_LEAD.match(s):
                out.append('* ' + s)
                continue
            in_block = False
            out.append('* ' + s if _is_note(s) else ln)
        sec['lines'] = out
    return sections
