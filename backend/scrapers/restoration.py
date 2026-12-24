"""
CrossFit Restoration Scraper
URL: crossfitrestoration.com/wod-{month}-{day}-{year}/

CRITICAL FIX: Don't remove ALL <header> tags - only site-header/page-header.
Content is often inside <header class="entry-header"> in WordPress!
"""
import re
import requests
try:
    from ._polite import get as polite_get
except ImportError:
    from _polite import get as polite_get
from bs4 import BeautifulSoup, NavigableString
from datetime import datetime

HEADERS = {
    'User-Agent': (
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
        'AppleWebKit/537.36 (KHTML, like Gecko) '
        'Chrome/120.0.0.0 Safari/537.36'
    ),
}

MONTHS = {
    1:'january',  2:'february', 3:'march',    4:'april',
    5:'may',      6:'june',     7:'july',      8:'august',
    9:'september',10:'october', 11:'november', 12:'december',
}

DATE_HDR = re.compile(
    r'crossfit\s*[–\-—]\s*(mon|tue|wed|thu|fri|sat|sun)',
    re.IGNORECASE,
)

SECTION_HINTS = [
    'warm', 'strength', 'skill', 'wod', 'metcon', 'conditioning',
    'amrap', 'emom', 'for time', 'tabata', 'gymnastics', 'olympic',
    'accessory', 'cool down', 'power', 'endurance', 'barbell',
]

NAV_WORDS = {
    'home', 'about', 'contact', 'wod', 'schedule', 'membership',
    'coaches', 'crossfit', 'restoration', 'blog', 'gallery',
    'register', 'login', 'shop', 'search', 'skip to content',
}


def make_url(date):
    return (
        f"https://crossfitrestoration.com/"
        f"wod-{MONTHS[date.month]}-{date.day}-{date.year}/"
    )


def parse_sections(lines):
    """
    Restoration uses bold text for section headers.
    We preserve bold lines by injecting a marker "__BOLD__" before their text.
    """
    sections = []
    cur = {'title': 'WORKOUT', 'lines': []}

    for line in lines:
        # Subheader from Wodify (div.soswodify_component_name) – always a section title
        is_subheader = line.startswith("__SUBHEADER__")
        if is_subheader:
            line = line.replace("__SUBHEADER__", "", 1).strip()
        # Bold markers coming from HTML (<strong>/<b>)
        is_bold = False
        if line.startswith("__BOLD__"):
            is_bold = True
            line = line.replace("__BOLD__", "", 1).strip()

        lo = line.lower()
        is_hdr = False

        if is_subheader and line:
            is_hdr = True
        # Any bold line = subheader (so we don't miss any)
        elif is_bold and line:
            is_hdr = True
        # ALL-CAPS short text (e.g., "STRENGTH")
        elif line.isupper() and 3 <= len(line) <= 60 and not re.search(r'\d', line):
            is_hdr = True
        
        # Contains section keywords AND is reasonably short (< 80 chars)
        #    AND doesn't look like a workout line (no "x 10 reps" pattern)
        elif len(line) < 80 and any(kw in lo for kw in SECTION_HINTS):
            # Exclude lines that are clearly workout instructions
            # (e.g., "10 min AMRAP" vs "Power Clean")
            if not re.search(r'\d+\s*(min|rep|round|x\b|second|meter|cal)', lo):
                is_hdr = True
            # BUT: "For time (Time)" or "Power Clean (In 15-20 minutes...)" ARE headers
            # Pattern: starts with keyword, may have parentheses
            elif any(lo.startswith(kw) for kw in ['warm', 'strength', 'skill', 'for time',
                                                     'power clean', 'back squat', 'deadlift',
                                                     'snatch', 'clean and jerk']):
                is_hdr = True
        
        if is_hdr:
            if cur['lines']:
                sections.append(cur)
            cur = {'title': line.strip(), 'lines': []}  # Keep original case
        else:
            cur['lines'].append(line)
    
    if cur['lines']:
        sections.append(cur)
    
    return sections or [{'title': 'WORKOUT', 'lines': lines}]


# ── Wodify structure (2026-11-29) ─────────────────────────────────────────────
# Restoration publishes through the Wodify plugin, which marks every part explicitly:
#   .sos_wodify_section_section  → .soswodify_section_title  ("Warm-up", "PRVN Reset")
#                                  .soswodify_section_comment (paragraphs; "–" between blocks)
#   .soswodify_component_show_wrapper → .soswodify_component_name ("Bench Press (Every 3:00 x 5 Sets")
#                                       .soswodify_component_wrapper / _comment (paragraphs)
# Exercise names inside a line are links to demo videos — they stay inside their line.
_SCORE_SUFFIX = re.compile(r'\s*\((checkmark|time|reps|rounds?\s*\+\s*reps|load|weight|distance|calories|other|no score)\)\s*$', re.I)
_BLOCK_SEP = {'–', '-', '—', '+'}


def _para_lines(el):
    """Visible lines of an element: one per <p>/<li>, <br> breaks kept, inline links kept inline."""
    for br in el.find_all('br'):
        br.replace_with('\n')
    blocks = [p for p in el.find_all(['p', 'li']) if not p.find(['p', 'li'])]
    if not blocks:
        blocks = [el]
    out = []
    for b in blocks:
        for raw in b.get_text('').split('\n'):
            t = re.sub(r'\s+', ' ', raw.replace('\xa0', ' ')).strip()
            if t:
                out.append(t)
    return out


def _starts_block(line):
    """A short line with no leading count/time names the block under it ("General Warm-Up")."""
    s = line.strip()
    return (len(s) <= 45 and not re.match(r'^[\d:•*(]', s) and not s.endswith('.')
            and not re.search(r'\d+\s*(lb|kg|%)', s, re.I))


def _comment_sections(title, lines):
    """Section comment → one or more sections. '–' separates blocks; a block that opens
    with a name becomes its own titled section, otherwise a spacer keeps the rhythm."""
    sections = [{'title': title, 'lines': []}]
    new_block = True
    for ln in lines:
        if ln in _BLOCK_SEP:
            if ln == '+':
                sections[-1]['lines'].append('+')
            else:
                new_block = True
            continue
        cur = sections[-1]
        if new_block and _starts_block(ln):
            if not cur['lines'] and 'sub_title' not in cur:
                cur['sub_title'] = ln.rstrip(':')
            else:
                sections.append({'title': ln.rstrip(':'), 'lines': []})
            new_block = False
            continue
        if new_block and cur['lines'] and cur['lines'][-1] != '':
            cur['lines'].append('')
        new_block = False
        cur['lines'].append(ln)
    return [s for s in sections if s['lines']]


def _component_section(comp):
    name_el = comp.find(class_='soswodify_component_name')
    if not name_el:
        return None
    inner = _para_lines(name_el.__copy__()) if name_el.find('p') else []
    own = ''.join(t for t in name_el.find_all(string=True, recursive=False)).strip()
    own = re.sub(r'\s+', ' ', own) or (inner.pop(0) if inner else '')
    own = _SCORE_SUFFIX.sub('', own).strip().rstrip(':').strip()
    sub = None
    if ' (' in own:                      # "Bench Press (Every 3:00 x 5 Sets" → name + format
        own, sub = own.split(' (', 1)
        sub = sub.rstrip(')').strip() or None
    lines = list(inner)
    if lines and lines[-1].endswith(')') and lines[-1].count(')') > lines[-1].count('('):
        lines[-1] = lines[-1][:-1]       # the format's closing ")" lands on its last line
    for w in comp.find_all(class_=['soswodify_component_wrapper']):
        lines += _para_lines(w)
    lines = ['' if l in ('–', '-', '—') else l for l in lines]
    if not sub and lines and _starts_block(lines[0]):
        sub = lines.pop(0).rstrip(':')   # "For Quality" names how the piece is done
    sec = {'title': own or 'WORKOUT', 'lines': lines}
    if sub:
        sec['sub_title'] = sub
    return sec if lines or sub else None


def parse_wodify(soup):
    """Sections from the Wodify wrapper, or None when the page doesn't use it."""
    wrap = soup.find(class_='soswodify_wod_wrapper')
    if not wrap:
        return None
    sections = []
    for el in wrap.find_all(class_=['sos_wodify_section_section', 'soswodify_component_show_wrapper']):
        classes = el.get('class') or []
        if 'sos_wodify_section_section' in classes:
            t_el = el.find(class_='soswodify_section_title')
            title = re.sub(r'\s+', ' ', t_el.get_text('').strip()) if t_el else 'WORKOUT'
            if title.endswith('-'):          # Wodify truncates "Warm-up" to "Warm-"
                title = title + 'up' if title.lower() == 'warm-' else title.rstrip('-')
            c_el = el.find(class_='soswodify_section_comment')
            if c_el:
                sections += _comment_sections(title or 'WORKOUT', _para_lines(c_el))
        else:
            sec = _component_section(el)
            if sec:
                sections.append(sec)
    return sections or None


# ── Tidy for reading (owner, 2026-12-24: "Restoration is hard to show clearly") ──────────
# Pure: sections in, sections out, every word kept except an exact copy of the title.
# Restoration publishes one "[<Name>: Levels]" part holding five versions of the workout
# one after another — Level 2, Level 1, Masters 55+, Competitor, Hotel Gym / Travel — and the
# app drew them as one long list in which "Level 1:" looked like one more movement.
_LEVELS_TITLE = re.compile(r'^\[(.+?):\s*Levels?\]$', re.I)
_LEVEL_LABEL = re.compile(
    r'^(Level\s*\d+|Masters(?:\s*\d+\+?)?|Competitor|Hotel\s+Gym\s*/\s*Travel|Travel|Scaled|'
    r'Intermediate|Beginner|Rx\+?)\s*:?\s*$', re.I)
_LEVEL_LINE = re.compile(_LEVEL_LABEL.pattern.replace(r'\s*:?\s*$', r'\s*:\s*$'), re.I)  # a line needs its colon
_WARMUP_STEP = re.compile(r'^(?:Then\s+)?Specific\s+[A-Za-z/&\- ]{2,40}$')
_QUOTES = '"“”\'‘’'


def _same_name(text, title):
    return text.strip().strip(_QUOTES).strip().lower() == title.strip().lower()


def tidy_sections(sections):
    out = []
    for sec in sections or []:
        title = sec.get('title', '')
        lines = list(sec.get('lines') or [])
        sub = sec.get('sub_title')
        # The workout's name repeated under its own title ("Sleigh Ride" / “Sleigh Ride”).
        if sub and _same_name(sub, title):
            sub = None
        lines = [l for l in lines if not (l[:1] in _QUOTES and _same_name(l, title))]
        # A warm-up's second step ("Specific Barbell Prep") gets the gap the first one has.
        spaced = []
        for l in lines:
            if _WARMUP_STEP.match(l) and spaced and spaced[-1] != '':
                spaced.append('')
            spaced.append(l)
        lines = spaced

        m = _LEVELS_TITLE.match(title)
        if not m:
            new = dict(sec, lines=lines)
            new.pop('sub_title', None)
            if sub:
                new['sub_title'] = sub
            out.append(new)
            continue

        # One part per level, each under its own name, so a level reads as its own workout.
        name = m.group(1).strip()
        fmt = None if (sub and _LEVEL_LABEL.match(sub)) else sub
        parts = []
        cur = {'label': sub.rstrip(':').strip() if (sub and _LEVEL_LABEL.match(sub)) else None,
               'lines': []}
        for l in lines:
            if _LEVEL_LINE.match(l):
                parts.append(cur)
                cur = {'label': l.rstrip(':').strip(), 'lines': []}
            else:
                cur['lines'].append(l)
        parts.append(cur)
        for p in parts:
            body = p['lines']
            while body and body[0] == '':
                body.pop(0)
            while body and body[-1] == '':
                body.pop()
            if not body:
                continue
            piece = {'title': f"{name} · {p['label']}" if p['label'] else f"{name}: Levels",
                     'lines': body}
            if fmt:
                piece['sub_title'] = fmt
            out.append(piece)
    return out



def fetch_workout(date):
    date_str = date.strftime('%Y-%m-%d')
    url = make_url(date)

    try:
        print(f"    → Fetching {url}")
        r = polite_get(url, timeout=15, headers=HEADERS)

        if r.status_code == 404:
            print(f"    → 404 – no WOD for {date_str}")
            return None
        if r.status_code != 200:
            print(f"    → HTTP {r.status_code}")
            return None

        soup = BeautifulSoup(r.text, 'html.parser')

        # Preferred path: the Wodify structure names every section explicitly.
        wodify = parse_wodify(soup)
        if wodify:
            wodify = tidy_sections(wodify)
            print(f"    → Wodify: {len(wodify)} sections")
            return {
                'date':        date_str,
                'source':      'restoration',
                'source_name': 'CrossFit Restoration',
                'url':         url,
                'sections':    wodify,
            }

        # ── MINIMAL cleanup - remove ONLY obvious noise ───────────────────────
        # Remove scripts, styles, iframes
        for tag in soup.find_all(['script', 'style', 'iframe', 'noscript', 'form']):
            tag.decompose()
        
        # Remove ALL images
        for img in soup.find_all(['img', 'picture', 'figure']):
            img.decompose()
        
        # Remove ONLY page-level nav/footer (with specific classes)
        # NOT all <nav>/<header> tags (content might be inside them!)
        NAV_FOOTER_RE = re.compile(
            r'site-header|page-header|main-header|site-navigation|'
            r'primary-navigation|site-footer|page-footer|main-footer', re.I
        )
        for tag in soup.find_all(class_=NAV_FOOTER_RE):
            tag.decompose()
        for tag in soup.find_all(id=NAV_FOOTER_RE):
            tag.decompose()
        
        # Remove only OBVIOUS junk divs
        SAFE_JUNK_RE = re.compile(
            r'^(sidebar|comment-|widget-|share-buttons|social-share|'
            r'breadcrumb|cookie-notice|popup-|modal-)', re.I
        )
        for tag in soup.find_all(class_=SAFE_JUNK_RE):
            tag.decompose()

        body = soup.find('body') or soup

        # Subheaders from Wodify plugin: div.soswodify_component_name (first line = title, rest = content)
        for tag in body.find_all(class_=lambda c: c and 'soswodify_component_name' in c):
            for br in tag.find_all('br'):
                br.replace_with('\n')
            # Preserve bold inside this div so "8 rounds for time (Time)" etc. become section headers
            for bold_tag in tag.find_all(['strong', 'b']):
                txt = bold_tag.get_text(" ", strip=True)
                if txt:
                    bold_tag.replace_with(NavigableString("\n__BOLD__" + txt + "\n"))
            raw = tag.get_text(separator='\n', strip=False)
            lines = [l.strip() for l in raw.split('\n') if l.strip()]
            if not lines:
                tag.decompose()
                continue
            first = lines[0]
            # Prefer subtitle in parentheses e.g. "Bench Press ("Tempo Pause Bench Press" -> "Tempo Pause Bench Press"
            if ' ("' in first:
                parts = first.split(' ("', 1)
                if len(parts) > 1:
                    after = parts[1].split('"')[0].strip()
                    if after:
                        first = after
            if first and ' (' in first:
                first = (first.split(' (')[0].strip() or first)
            if first and first.endswith(' ('):
                first = first[:-2].strip()
            subheader = "\n__SUBHEADER__" + first + "\n"
            rest = "\n".join(lines[1:]) + "\n" if len(lines) > 1 else ""
            tag.replace_with(NavigableString(subheader + rest))

        # Preserve bold headings: inject marker so parse_sections can treat them as subheaders.
        for tag in body.find_all(['strong', 'b']):
            txt = tag.get_text(" ", strip=True)
            if not txt:
                continue
            tag.replace_with("\n__BOLD__" + txt + "\n")

        raw_lines = [
            l.strip()
            for l in body.get_text(separator='\n').split('\n')
            if l.strip() and len(l.strip()) > 1
        ]

        print(f"    → {len(raw_lines)} raw lines after cleanup")

        # Find date marker
        start_idx = 0
        for i, line in enumerate(raw_lines):
            if DATE_HDR.search(line):
                start_idx = i + 1
                print(f"    → Date marker at line {i}: '{line}'")
                break
        else:
            print(f"    → No date marker – using full body")

        # Collect; STOP at "Intermediate"
        workout_lines = []
        for line in raw_lines[start_idx:]:
            lo = line.lower().strip()

            if lo == 'intermediate' or lo.startswith('intermediate '):
                print(f"    → Stopped at 'Intermediate'")
                break
            
            # STOP at "Prev" (navigation footer starts here)
            if lo == 'prev' or lo == 'previous':
                print(f"    → Stopped at navigation footer")
                break

            if any(lo.startswith(s) for s in [
                'leave a reply', 'leave a comment', 'post comment',
                'logged in', 'your email', 'required fields',
                'subscribe', 'newsletter', 'copyright', 'privacy',
                'share this', 'filed under', 'tagged',
                'related posts', 'quick links', 'get in touch',
            ]):
                print(f"    → Stopped at: '{line[:60]}'")
                break

            if lo in NAV_WORDS:
                continue
            if re.match(r'^wod[-–]', lo):
                continue
            if len(line) > 200:
                continue

            workout_lines.append(line)

        workout_lines = workout_lines[:60]

        if not workout_lines:
            print(f"    → No workout content after filtering")
            return None

        sections = parse_sections(workout_lines)
        total = sum(len(s['lines']) for s in sections)
        print(f"    → SUCCESS: {len(sections)} sections, {total} lines")

        return {
            'date':        date_str,
            'source':      'restoration',
            'source_name': 'CrossFit Restoration',
            'url':         url,
            'sections':    sections,
        }

    except requests.Timeout:
        print(f"    → Timeout")
        return None
    except Exception as e:
        print(f"    → Error: {e}")
        import traceback; traceback.print_exc()
        return None
