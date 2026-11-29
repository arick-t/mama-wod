"""
CrossFit Ton Bridge Scraper - FIXED
NEW: Uses centralized WOD page: https://crossfittonbridge.co.uk/wod/
All workouts in one long list, easier to scrape.

Logic:
- Workout title = Date in bold (e.g., "Saturday 14th February")
- Workout content = Text below title
- Separator = "By Liv Phillips|February 13th, 2026" (or any name + next date)
  → STOP at this line, it marks the start of next workout
"""
import re
import requests
try:
    from ._polite import get as polite_get
except ImportError:
    from _polite import get as polite_get
from bs4 import BeautifulSoup
from datetime import datetime, timedelta

HEADERS = {
    'User-Agent': (
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
        'AppleWebKit/537.36 (KHTML, like Gecko) '
        'Chrome/120.0.0.0 Safari/537.36'
    ),
}

# A heading is a known section word at the start of a line, optionally followed by
# ":" / ":-" and a name on the same line ("Metcon:- Chipper", "Hero WOD:", "Strength:-").
HEADER_RE = re.compile(
    r'^(?P<head>hero\s+wod|team\s+wod|partner\s+wod|wod|strength(?:\s*&\s*skill)?|'
    r'met\s*con|metcon|warm[\s-]*up|conditioning|skill|gymnastics|accessory|'
    r'cool[\s-]*down|endurance|olympic(?:\s+lifting)?|finisher|core)'
    r'\s*(?::\s*-?|-|–)?\s*(?P<rest>.*)$',
    re.IGNORECASE,
)
# A line that names the format of the piece → shown as a sub heading, like myleo.
FORMAT_RE = re.compile(
    r'(\bamrap\b|\bemom\b|\be\d+mom\b|for\s+time|\brft\b|\btabata\b|'
    r'\brounds?\b.*:|\bevery\s+\d|\bon\s+the\s+minute|\bcap\b|\bchipper\b)',
    re.IGNORECASE,
)


def _header(line):
    """(title, rest) when the line opens a section, else None. Long lines are content."""
    s = (line or '').strip()
    if not s or len(s) > 70:
        return None
    m = HEADER_RE.match(s)
    if not m:
        return None
    rest = (m.group('rest') or '').strip()
    # "WOD 5 rounds of…" with no colon/dash is ordinary text, not a heading.
    sep = s[len(m.group('head')):len(s) - len(rest)] if rest else ':'
    if rest and not re.search(r'[:\-–]', sep):
        return None
    head = re.sub(r'\s+', ' ', m.group('head')).strip()
    lo = head.lower()
    if lo.replace(' ', '') == 'metcon':
        head = 'METCON'
    elif lo == 'wod':
        head = 'WOD'
    else:
        head = head[:1].upper() + head[1:]
    return head, rest


def post_lines(container):
    """Every visible line of a post, keeping the author's line breaks and keeping
    inline links/bold inside their line."""
    for br in container.find_all('br'):
        br.replace_with('\n')
    blocks = [p for p in container.find_all(['p', 'li', 'h2', 'h3', 'h4', 'h5'])
              if not p.find(['p', 'li'])] or [container]
    out = []
    for b in blocks:
        for raw in b.get_text('').split('\n'):
            t = raw.replace('\xa0', ' ').strip()
            if t:
                out.append(t)
    return out


def parse_sections(lines):
    """Sections in the shape the app renders: title, optional sub_title / sub_title2, lines."""
    sections = []
    cur = None
    for line in lines:
        h = _header(line)
        if h:
            title, rest = h
            cur = {'title': title, 'lines': []}
            if rest:
                cur['sub_title'] = rest.rstrip(':').strip()
            sections.append(cur)
            continue
        if cur is None:
            cur = {'title': 'WORKOUT', 'lines': []}
            sections.append(cur)
        # The first lines under a heading that name the piece or its format are sub headings.
        if not cur['lines'] and 'sub_title2' not in cur and len(line) <= 60:
            is_format = bool(FORMAT_RE.search(line))
            is_name = (not re.search(r'\d', line) and len(line) <= 40
                       and 'sub_title' not in cur and cur['title'].lower().startswith('hero'))
            if is_format or is_name:
                cur['sub_title2' if 'sub_title' in cur else 'sub_title'] = line.rstrip(':').strip()
                continue
        cur['lines'].append(line)
    sections = [s for s in sections if s['lines'] or s.get('sub_title')]
    return sections or [{'title': 'WORKOUT', 'lines': lines}]


def fetch_workout(date):
    """
    Fetch workout from centralized WOD page.
    Strategy: Find the article with matching date, then extract ONLY post-content div
    """
    date_str = date.strftime('%Y-%m-%d')
    url = "https://crossfittonbridge.co.uk/wod/"

    try:
        print(f"    -> Fetching {url}")
        r = polite_get(url, timeout=15, headers=HEADERS)

        if r.status_code != 200:
            print(f"    -> HTTP {r.status_code}")
            return None

        soup = BeautifulSoup(r.content, 'lxml')
        
        # Build target date pattern
        day_name = date.strftime('%A')  # Monday, Tuesday, etc.
        day_num = date.day
        month_name = date.strftime('%B')  # February, March, etc.
        
        # Ordinal suffix
        if 10 <= day_num % 100 <= 20:
            suffix = 'th'
        else:
            suffix = {1: 'st', 2: 'nd', 3: 'rd'}.get(day_num % 10, 'th')
        
        # Target: "Monday 16th February 2026"
        target_pattern = f"{day_name} {day_num}{suffix} {month_name}"
        print(f"    -> Looking for: '{target_pattern}'")
        
        # Find all articles
        articles = soup.find_all('article', class_='fusion-post-medium')
        print(f"    -> Found {len(articles)} articles")
        
        for article in articles:
            # Check title - EXACT class
            h2 = article.find('h2', class_='blog-shortcode-post-title')
            if not h2:
                continue
            
            title_text = h2.get_text(strip=True)
            
            # Match date
            if target_pattern.lower() in title_text.lower():
                print(f"    -> Matched article: {title_text}")
                
                # Extract ONLY fusion-post-content-container div
                content_div = article.find('div', class_='fusion-post-content-container')
                if not content_div:
                    print(f"    -> No fusion-post-content-container div found")
                    continue
                
                workout_lines = post_lines(content_div)

                if not workout_lines:
                    print(f"    -> No workout content")
                    return None
                
                print(f"    -> Extracted {len(workout_lines)} lines")
                
                # Parse into sections
                sections = parse_sections(workout_lines)
                total = sum(len(s['lines']) for s in sections)
                print(f"    -> SUCCESS: {len(sections)} sections, {total} lines")
                
                return {
                    'date':        date_str,
                    'source':      'tonbridge',
                    'source_name': 'CrossFit TonBridge',
                    'url':         url,
                    'sections':    sections,
                }
        
        print(f"    -> Date {date_str} not found")
        return None

    except requests.Timeout:
        print(f"    -> Timeout")
        return None
    except Exception as e:
        print(f"    -> Error: {e}")
        import traceback
        traceback.print_exc()
        return None


if __name__ == '__main__':
    print("Testing Tonbridge scraper...")
    result = fetch_workout(datetime.now())
    if result:
        print(f"\n✅ Success!")
        for s in result['sections']:
            sub = f" (sub_title: {s.get('sub_title')})" if s.get('sub_title') else ""
            print(f"[{s['title']}]{sub}: {len(s['lines'])} lines")
            for line in s['lines'][:3]:
                print(f"  {line}")
    else:
        print("❌ Failed")

