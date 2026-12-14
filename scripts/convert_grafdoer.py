"""One-off: move Grafdoer's November and December reports (old free-form format) into the
fixed template, so the demo has two months of history. Numbers that were only in
screenshots were typed in by hand below; each says which screenshot it came from.
"""
import os
import sys
from urllib.parse import urlparse

import openpyxl

sys.path.insert(0, os.path.dirname(__file__))
from make_template import build  # noqa: E402

UP = "/root/.claude/uploads/cae45bf1-0534-5310-8bf2-d18c4858d18f/"
NOV = UP + "75614897-Grafdoer_SEO_Report_November.xlsx"
DEC = UP + "394a7da9-Grafdoer_December_SEO_Report.xlsx"
OUT = os.path.join(os.path.dirname(__file__), "..", "samples")


def sheet(wb, *names):
    for n in wb.sheetnames:
        if n.strip().lower() in [x.lower() for x in names]:
            return wb[n]
    raise KeyError(names)


def keywords(wb):
    ws = sheet(wb, "All Non Branded Keyword", "All Non Branded Keywords")
    hdr = [str(c or "").strip().lower() for c in next(ws.iter_rows(min_row=1, max_row=1, values_only=True))]
    qi = hdr.index("top queries")
    out = []
    for r in ws.iter_rows(min_row=2, values_only=True):
        q = r[qi]
        if q is None:
            continue
        if isinstance(q, float) and q.is_integer():
            q = int(q)
        out.append((str(q).strip(), int(r[qi + 1]), int(r[qi + 2]), float(r[qi + 3])))
    return out


def tracked(wb):
    ws = sheet(wb, "Important Keyword")
    out = []
    for r in ws.iter_rows(min_row=3, values_only=True):
        if isinstance(r[0], (int, float)) and r[1]:
            out.append((str(r[1]).strip(), (r[2] or "").strip(), int(r[3]) if r[3] else None, int(r[4]) if r[4] else None))
    return out


def backlinks(wb):
    ws = sheet(wb, "Backlinks")
    sec, out = None, []
    names = {"classfield submission": "Classified Submission", "article submission": "Article Submission",
             "pdf and ppt": "PDF / PPT", "profile submission": "Profile Submission"}
    for r in ws.iter_rows(values_only=True):
        if r[0] is None and r[1] and str(r[1]).strip().lower() != "backlinks":
            sec = names.get(str(r[1]).strip().lower(), "Other")
            continue
        if isinstance(r[0], (int, float)) and r[1]:
            u = str(r[1]).strip()
            host = urlparse(u if "://" in u else "https://" + u).netloc.lower().removeprefix("www.")
            out.append((sec, host, (r[2] or "").strip()))  # login columns deliberately dropped
    return out


def november():
    wb = openpyxl.load_workbook(NOV, data_only=True)
    return {
        "info": {"client_name": "Grafdoer", "website": "https://grafdoer.com/", "report_month": "2026-11",
                 "period_start": "2026-10-21", "period_end": "2026-11-19", "period_days": 30, "prepared_by": "biztalbox",
                 "summary": "Grafdoer's organic visibility grew strongly this month: impressions and AI Overview impressions rose sharply "
                            "and average position improved. Clicks dipped as Google AI Overviews answered more searches on the results page."},
        "summary": {  # Performance Overview sheet + Search Console screenshots
            "impressions": (230000, 364000), "clicks": (3890, 3510), "ctr": (1.7, 1.0), "avg_position": (7.0, 5.8),
            "ai_impressions": (53100, 145000), "ai_clicks": (None, None),
            "image_impressions": (None, None), "image_clicks": (None, None), "image_position": (None, None),
            "active_users": (4600, 4700), "new_users": (4500, 4700), "engagement_sec": (38, 39)},
        "behaviour": {  # Clarity overview screenshot
            "sessions": 4906, "bot_sessions": 626, "unique_users": 3925, "new_user_sessions_pct": 85.83,
            "returning_sessions_pct": 14.17, "pages_per_session": 2.52, "scroll_depth_pct": 46.11, "active_time_sec": 48,
            "rage_clicks_pct": 0.10, "dead_clicks_pct": 7.77, "quick_backs_pct": 18.57, "excessive_scroll_pct": 0.02},
        "leads": {  # Clarity smart events screenshot (two whatsapp_click tags 62 + 119)
            "Contact Us": 220, "Request Quote": 151, "WhatsApp Click": 181, "Call Click": 84, "Form Submit": 68,
            "Add to Cart": None, "Outbound Click": 204},
        "regions": [("Delhi NCR", 676), ("Telangana", 321), ("Uttar Pradesh", 296), ("Maharashtra", 283),
                    ("Rajasthan", 279), ("Tamil Nadu", 225), ("Gujarat", 198)],
        "top_pages": [  # GA screenshot, titles shortened as shown
            ("Buy Grafdoer Bathroom Sanitaryware", 1800, 1100, 34.1), ("Bathroom Fittings Manufacturers", 690, 467, 28.5),
            ("Luxury Bathroom & Kitchen", 623, 145, 11.5), ("Grafdoer Bathroom Faucets", 574, 198, 28.1),
            ("Contact | Grafdoer", 536, 397, 1.7), ("Buy Grafdoer Kitchen Faucets", 440, 138, 11.9)],
        "keywords": keywords(wb), "tracked": tracked(wb), "backlinks": backlinks(wb),
        "highlights": [
            ("Highlight", "Impressions grew from 230K to 364K, a sign of much wider search visibility."),
            ("Highlight", "AI Overview impressions nearly tripled, from 53.1K to 145K."),
            ("Highlight", "Average position improved from 7.0 to 5.8."),
            ("Note", "Clicks dipped because Google AI Overviews answer more searches directly on the results page."),
            ("Action Plan", "Rewrite titles and meta descriptions of high-impression, low-CTR pages such as health faucet and wash basin."),
            ("Action Plan", "Push striking-distance keywords (positions 8–20) onto page 1 with internal links and content refreshes."),
        ],
    }


def december():
    wb = openpyxl.load_workbook(DEC, data_only=True)
    return {
        "info": {"client_name": "Grafdoer", "website": "https://grafdoer.com/", "report_month": "2026-12",
                 "period_start": "2026-11-20", "period_end": "2026-12-10", "period_days": 20, "prepared_by": "biztalbox",
                 "summary": "Grafdoer kept growing in organic visibility, AI search and new visitors over the last 20 days. "
                            "CTR and average position slipped slightly, so the next focus is turning impressions into clicks."},
        "summary": {  # Performance Overview sheet; C38 '54,00' corrected to 5400 (GA screenshot shows 5.4K)
            "impressions": (277000, 331000), "clicks": (2180, 2280), "ctr": (0.8, 0.7), "avg_position": (5.4, 6.2),
            "ai_impressions": (122000, 142000), "ai_clicks": (247, 261),
            "image_impressions": (None, 15400), "image_clicks": (None, 136), "image_position": (None, 1.6),
            "active_users": (3400, 5400), "new_users": (3400, 5400), "engagement_sec": (33, 35)},
        "behaviour": {  # Clarity overview screenshot
            "sessions": 4265, "bot_sessions": 372, "unique_users": 3609, "new_user_sessions_pct": 88.58,
            "returning_sessions_pct": 11.42, "pages_per_session": 2.08, "scroll_depth_pct": 42.82, "active_time_sec": 36,
            "rage_clicks_pct": 0.05, "dead_clicks_pct": 5.98, "quick_backs_pct": 13.86, "excessive_scroll_pct": 0},
        "leads": {"Contact Us": 164, "Request Quote": 107, "WhatsApp Click": 72, "Call Click": 53, "Form Submit": 51,
                  "Add to Cart": 17, "Outbound Click": 136},
        "regions": [("Delhi NCR", 384), ("Maharashtra", 221), ("Rajasthan", 220), ("Uttar Pradesh", 210),
                    ("Gujarat", 189), ("Telangana", 189), ("Karnataka", 169)],
        "top_pages": [
            ("Buy Grafdoer Bathroom Sanitaryware", 1400, 978, 40.6), ("Grafdoer Bathroom Faucets & Taps", 594, 157, 42.5),
            ("Contact | Grafdoer", 431, 309, 2.0), ("Bathroom Fittings Manufacturers", 352, 246, 10.4),
            ("Luxury Bathroom & Kitchen Sanitaryware", 335, 104, 12.0), ("Grafdoer One Piece Toilets", 183, 99, 24.4),
            ("Top 10 Sanitaryware Manufacturers", 173, 154, 38.0)],
        "keywords": keywords(wb), "tracked": tracked(wb), "backlinks": backlinks(wb),
        "highlights": [
            ("Highlight", "Impressions grew 19.49%, from 277K to 331K."),
            ("Highlight", "Clicks rose 4.59% to 2.28K, and AI Overview clicks rose from 247 to 261."),
            ("Highlight", "Active users grew 58.82% to 5,400."),
            ("Highlight", "Image search brought 136 clicks at an average position of 1.6."),
            ("Note", "CTR slipped from 0.8% to 0.7% and average position moved from 5.4 to 6.2."),
            ("Action Plan", "Improve CTR on high-impression pages with sharper titles and meta descriptions."),
            ("Action Plan", "Win back positions on keywords that dropped this month."),
        ],
    }


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for name, fn in (("Grafdoer_2026-11.xlsx", november), ("Grafdoer_2026-12.xlsx", december)):
        data = fn()
        build(os.path.join(OUT, name), data)
        print(name, {k: len(v) for k, v in data.items() if isinstance(v, (list, dict))})
