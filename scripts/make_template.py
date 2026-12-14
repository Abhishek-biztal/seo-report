"""Build the fixed SEO report Excel template, optionally pre-filled with one month's data.

Usage:
    python3 scripts/make_template.py                 # writes templates/SEO_Report_Template.xlsx
    from make_template import build; build(path, data)  # filled copy

The sheet names, the key column of Summary/Behaviour, and the header rows are the
contract with src/lib/parseReport.ts. Change them in both places together.
"""
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

BRAND = "1F3A5F"
HEAD_FILL = PatternFill("solid", fgColor=BRAND)
HEAD_FONT = Font(bold=True, color="FFFFFF")
KEY_FILL = PatternFill("solid", fgColor="EEF2F7")
INPUT_FILL = PatternFill("solid", fgColor="FFFBEA")
THIN = Side(style="thin", color="D0D7E2")
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)

# key, label, unit, help
SUMMARY_METRICS = [
    ("impressions", "Impressions", "count", "Search Console > Search results > Total impressions"),
    ("clicks", "Clicks", "count", "Search Console > Search results > Total clicks"),
    ("ctr", "Average CTR (%)", "percent", "Write 0.7 for 0.7% (not 0.007)"),
    ("avg_position", "Average position", "position", "Search Console average position, e.g. 6.2"),
    ("ai_impressions", "AI Overview impressions", "count", "Search Console > Generative AI > impressions"),
    ("ai_clicks", "AI Overview clicks", "count", "Search Console > Generative AI > clicks"),
    ("image_impressions", "Image search impressions", "count", "Search type: Image / multimodal"),
    ("image_clicks", "Image search clicks", "count", "Search type: Image / multimodal"),
    ("image_position", "Image search avg. position", "position", ""),
    ("active_users", "Active users", "count", "Google Analytics > Reports snapshot"),
    ("new_users", "New users", "count", "Google Analytics > Reports snapshot"),
    ("engagement_sec", "Avg. engagement time (seconds)", "seconds", "Write 35 for 35s"),
]

BEHAVIOUR_METRICS = [
    ("sessions", "Sessions", "count"),
    ("bot_sessions", "Bot sessions excluded", "count"),
    ("unique_users", "Unique users", "count"),
    ("new_user_sessions_pct", "Sessions with new users (%)", "percent"),
    ("returning_sessions_pct", "Sessions with returning users (%)", "percent"),
    ("pages_per_session", "Pages per session", "number"),
    ("scroll_depth_pct", "Scroll depth (%)", "percent"),
    ("active_time_sec", "Active time per session (seconds)", "seconds"),
    ("rage_clicks_pct", "Rage clicks (%)", "percent"),
    ("dead_clicks_pct", "Dead clicks (%)", "percent"),
    ("quick_backs_pct", "Quick backs (%)", "percent"),
    ("excessive_scroll_pct", "Excessive scrolling (%)", "percent"),
]

LEAD_EVENTS = ["Contact Us", "Request Quote", "WhatsApp Click", "Call Click", "Form Submit", "Add to Cart", "Outbound Click"]
BACKLINK_TYPES = ["Classified Submission", "Article Submission", "PDF / PPT", "Profile Submission", "Guest Post", "Directory", "Social Bookmark", "Other"]
HIGHLIGHT_TYPES = ["Highlight", "Action Plan", "Note"]


def _header(ws, row, headers, widths):
    for i, (h, w) in enumerate(zip(headers, widths), start=1):
        c = ws.cell(row=row, column=i, value=h)
        c.fill, c.font, c.border = HEAD_FILL, HEAD_FONT, BOX
        c.alignment = Alignment(vertical="center")
        ws.column_dimensions[c.column_letter].width = w
    ws.freeze_panes = ws.cell(row=row + 1, column=1)


def _title(ws, text, note):
    ws["A1"] = text
    ws["A1"].font = Font(bold=True, size=14, color=BRAND)
    ws["A2"] = note
    ws["A2"].font = Font(italic=True, color="667085")


def _num_validation(ws, rng, decimal=True):
    dv = DataValidation(type="decimal" if decimal else "whole", operator="greaterThanOrEqual", formula1="0",
                        showErrorMessage=True, errorTitle="Number only", error="Type a plain number, e.g. 331000 (not 331k).")
    ws.add_data_validation(dv)
    dv.add(rng)


def _list_validation(ws, rng, items):
    dv = DataValidation(type="list", formula1='"' + ",".join(items) + '"', allow_blank=True)
    ws.add_data_validation(dv)
    dv.add(rng)


def build(path, data=None):
    d = data or {}
    wb = Workbook()

    # 1. How to fill
    ws = wb.active
    ws.title = "How to fill"
    lines = [
        ("SEO Report Template — biztalbox", True),
        ("Fill one copy of this file per client per month, then upload it in the admin panel.", False),
        ("", False),
        ("Rules", True),
        ("1. Do not rename sheets or change the header rows. The uploader reads them by name.", False),
        ("2. Numbers only: 331000 not '331k', 5400 not '5.4K', 35 not '35s', 0.7 for 0.7%.", False),
        ("3. Yellow cells are for you. Grey cells are fixed labels — leave them as they are.", False),
        ("4. Leave a cell empty if you do not have that number. Do not write 0 for 'unknown'.", False),
        ("5. Previous = the same-length period just before the current one (e.g. previous 30 days).", False),
        ("6. Keywords: paste the Search Console 'Queries' export (Top queries, Clicks, Impressions, CTR, Position).", False),
        ("7. Tracked Keywords: Page = Google results page (1, 2, 3…), Rank = position on that page (1–10).", False),
        ("8. Backlinks: never put logins or passwords in this file — it is shown to the client.", False),
        ("", False),
        ("Sheets", True),
        ("Report Info · Summary · Keywords · Tracked Keywords · Leads · Behaviour · Regions · Top Pages · Backlinks · Highlights", False),
    ]
    for i, (t, bold) in enumerate(lines, start=1):
        ws.cell(row=i, column=1, value=t).font = Font(bold=bold, size=13 if i == 1 else 11, color=BRAND if bold else "1F2937")
    ws.column_dimensions["A"].width = 110

    # 2. Report Info
    ws = wb.create_sheet("Report Info")
    _title(ws, "Report Info", "One value per row in column B.")
    _header(ws, 4, ["Field", "Value", "Example / help"], [26, 60, 50])
    info = d.get("info", {})
    fields = [
        ("client_name", "Client name", "Grafdoer"),
        ("website", "Website", "https://grafdoer.com/"),
        ("report_month", "Report month (YYYY-MM)", "2026-12"),
        ("period_start", "Current period start (YYYY-MM-DD)", "2026-11-20"),
        ("period_end", "Current period end (YYYY-MM-DD)", "2026-12-10"),
        ("period_days", "Days in period", "20"),
        ("prepared_by", "Prepared by", "biztalbox"),
        ("summary", "Executive summary", "2–4 sentences for the client"),
    ]
    for r, (key, label, help_) in enumerate(fields, start=5):
        a = ws.cell(row=r, column=1, value=label); a.fill = KEY_FILL; a.border = BOX
        b = ws.cell(row=r, column=2, value=info.get(key)); b.fill = INPUT_FILL; b.border = BOX
        b.alignment = Alignment(wrap_text=True, vertical="top")
        ws.cell(row=r, column=3, value=help_).font = Font(color="667085")
    ws.row_dimensions[12].height = 60

    # 3. Summary
    ws = wb.create_sheet("Summary")
    _title(ws, "Summary", "Headline numbers. Column A is a fixed key — do not edit it.")
    _header(ws, 4, ["Key", "Metric", "Previous period", "Current period", "Where to find it"], [20, 34, 18, 18, 58])
    summ = d.get("summary", {})
    for r, (key, label, unit, help_) in enumerate(SUMMARY_METRICS, start=5):
        for col, v in ((1, key), (2, label)):
            c = ws.cell(row=r, column=col, value=v); c.fill = KEY_FILL; c.border = BOX
        prev, cur = summ.get(key, (None, None))
        for col, v in ((3, prev), (4, cur)):
            c = ws.cell(row=r, column=col, value=v); c.fill = INPUT_FILL; c.border = BOX
            c.number_format = "#,##0.00" if unit in ("percent", "position") else "#,##0"
        ws.cell(row=r, column=5, value=help_).font = Font(color="667085")
    _num_validation(ws, f"C5:D{4 + len(SUMMARY_METRICS)}")

    # 4. Keywords
    ws = wb.create_sheet("Keywords")
    _title(ws, "Keywords", "Paste the Search Console Queries export here (non-branded). CTR is optional.")
    _header(ws, 4, ["Query", "Clicks", "Impressions", "CTR (%)", "Position"], [48, 12, 14, 12, 12])
    for r, row in enumerate(d.get("keywords", []), start=5):
        q, c, i, p = row
        ws.cell(row=r, column=1, value=q); ws.cell(row=r, column=2, value=c); ws.cell(row=r, column=3, value=i)
        ws.cell(row=r, column=4, value=round(c / i * 100, 2) if i else None); ws.cell(row=r, column=5, value=p)
    _num_validation(ws, "B5:E5000")

    # 5. Tracked Keywords
    ws = wb.create_sheet("Tracked Keywords")
    _title(ws, "Tracked Keywords", "Important keywords checked by hand. Page = results page, Rank = position on that page.")
    _header(ws, 4, ["Keyword", "Target URL", "Page", "Rank on page"], [40, 70, 10, 14])
    for r, row in enumerate(d.get("tracked", []), start=5):
        for col, v in enumerate(row, start=1):
            ws.cell(row=r, column=col, value=v)
    dv = DataValidation(type="whole", operator="between", formula1="1", formula2="10", showErrorMessage=True,
                        error="Page 1–10 and Rank 1–10.")
    ws.add_data_validation(dv); dv.add("C5:D3000")

    # 6. Leads
    ws = wb.create_sheet("Leads")
    _title(ws, "Leads", "Sessions per event from Microsoft Clarity Smart events (or GA4 key events). Add rows for other events.")
    _header(ws, 4, ["Event", "Sessions", "Counts as enquiry? (Yes/No)"], [30, 14, 28])
    leads = d.get("leads", {})
    for r, ev in enumerate(LEAD_EVENTS + [k for k in leads if k not in LEAD_EVENTS], start=5):
        ws.cell(row=r, column=1, value=ev).border = BOX
        c = ws.cell(row=r, column=2, value=leads.get(ev)); c.fill = INPUT_FILL; c.border = BOX
        ws.cell(row=r, column=3, value="No" if ev in ("Outbound Click", "Add to Cart") else "Yes").border = BOX
    _list_validation(ws, "C5:C60", ["Yes", "No"])
    _num_validation(ws, "B5:B60", decimal=False)

    # 7. Behaviour
    ws = wb.create_sheet("Behaviour")
    _title(ws, "Behaviour", "Microsoft Clarity dashboard numbers for the current period. Column A is a fixed key.")
    _header(ws, 4, ["Key", "Metric", "Value"], [26, 40, 16])
    beh = d.get("behaviour", {})
    for r, (key, label, unit) in enumerate(BEHAVIOUR_METRICS, start=5):
        for col, v in ((1, key), (2, label)):
            c = ws.cell(row=r, column=col, value=v); c.fill = KEY_FILL; c.border = BOX
        c = ws.cell(row=r, column=3, value=beh.get(key)); c.fill = INPUT_FILL; c.border = BOX
    _num_validation(ws, f"C5:C{4 + len(BEHAVIOUR_METRICS)}")

    # 8. Regions
    ws = wb.create_sheet("Regions")
    _title(ws, "Regions", "Top states or cities by sessions (Clarity > Region, or GA4).")
    _header(ws, 4, ["Region", "Sessions"], [34, 14])
    for r, (k, v) in enumerate(d.get("regions", []), start=5):
        ws.cell(row=r, column=1, value=k); ws.cell(row=r, column=2, value=v)
    _num_validation(ws, "B5:B200", decimal=False)

    # 9. Top Pages
    ws = wb.create_sheet("Top Pages")
    _title(ws, "Top Pages", "Optional. Google Analytics > Pages and screens (top 10).")
    _header(ws, 4, ["Page title or URL", "Views", "Active users", "Bounce rate (%)"], [60, 12, 14, 16])
    for r, row in enumerate(d.get("top_pages", []), start=5):
        for col, v in enumerate(row, start=1):
            ws.cell(row=r, column=col, value=v)
    _num_validation(ws, "B5:D200")

    # 10. Backlinks
    ws = wb.create_sheet("Backlinks")
    _title(ws, "Backlinks", "Links built this month. NEVER add emails, usernames or passwords — the client sees this.")
    _header(ws, 4, ["Type", "Website", "Live link"], [26, 40, 90])
    for r, row in enumerate(d.get("backlinks", []), start=5):
        for col, v in enumerate(row, start=1):
            ws.cell(row=r, column=col, value=v)
    _list_validation(ws, "A5:A3000", BACKLINK_TYPES)

    # 11. Highlights
    ws = wb.create_sheet("Highlights")
    _title(ws, "Highlights", "What the team wants the client to read. One point per row.")
    _header(ws, 4, ["Type", "Text"], [16, 120])
    for r, (t, txt) in enumerate(d.get("highlights", []), start=5):
        ws.cell(row=r, column=1, value=t)
        c = ws.cell(row=r, column=2, value=txt); c.alignment = Alignment(wrap_text=True, vertical="top")
    _list_validation(ws, "A5:A200", HIGHLIGHT_TYPES)

    wb.save(path)


if __name__ == "__main__":
    import os
    out = os.path.join(os.path.dirname(__file__), "..", "templates", "SEO_Report_Template.xlsx")
    build(out)
    print("wrote", os.path.abspath(out))
