"""
One-off parser for UpdraftPlus WordPress SQL dump (wpqt_posts).
Outputs curated inventory JSON — does not touch user_cv or cover letter context.
"""
import json
import os
import re
import html
from pathlib import Path
from datetime import datetime

_backup = os.environ.get("WP_BACKUP_DIR", "").strip()
if not _backup:
    raise SystemExit("Set WP_BACKUP_DIR to the UpdraftPlus SQL dump directory.")
BACKUP = Path(_backup)
OUT = Path(__file__).resolve().parents[1] / "data" / "portfolio_archive" / "alygen_wp_backup_inventory.json"

SKIP_TYPES = {
    "revision",
    "nav_menu_item",
    "custom_css",
    "customize_changeset",
    "oembed_cache",
    "user_request",
    "wp_block",
    "acf-field",
    "acf-field-group",
    "elementor_library",
    "wpcf7_contact_form",
    "wp_global_styles",
    "wp_template",
    "wp_template_part",
    "wp_navigation",
    "attachment",
    "shop_order",
    "shop_coupon",
    "vc_grid_item",
    "e-landing-page",
}

INTERESTING_TYPES = {
    "ohio_portfolio",
    "post",
    "page",
    "ufaq",
    "portfolio",
    "project",
}


def unescape_mysql(s: str) -> str:
    return (
        s.replace("\\'", "'")
        .replace('\\"', '"')
        .replace("\\\\", "\\")
        .replace("\\n", "\n")
        .replace("\\r", "\r")
        .replace("\\t", "\t")
    )


def split_sql_values(tuple_body: str) -> list[str]:
    """Split one SQL VALUES tuple on commas respecting quoted strings."""
    parts = []
    cur = []
    in_str = False
    esc = False
    for ch in tuple_body:
        if esc:
            cur.append(ch)
            esc = False
            continue
        if ch == "\\" and in_str:
            esc = True
            cur.append(ch)
            continue
        if ch == "'" and not esc:
            in_str = not in_str
            cur.append(ch)
            continue
        if ch == "," and not in_str:
            parts.append("".join(cur).strip())
            cur = []
            continue
        cur.append(ch)
    if cur:
        parts.append("".join(cur).strip())
    return parts


def parse_field(raw: str):
    raw = raw.strip()
    if raw.upper() == "NULL":
        return None
    if raw.startswith("'") and raw.endswith("'"):
        return unescape_mysql(raw[1:-1])
    try:
        return int(raw)
    except ValueError:
        return raw


def strip_html(text: str, limit: int = 400) -> str:
    if not text:
        return ""
    t = re.sub(r"<[^>]+>", " ", text)
    t = html.unescape(t)
    t = re.sub(r"\s+", " ", t).strip()
    return t[:limit] + ("…" if len(t) > limit else "")


def iter_post_tuples(sql_path: Path):
    in_posts = False
    with sql_path.open("r", encoding="utf-8", errors="replace") as f:
        for line in f:
            if line.startswith("# Table:"):
                in_posts = "wpqt_posts" in line and "postmeta" not in line
                continue
            if not in_posts:
                continue
            if not line.startswith("INSERT INTO `wpqt_posts`"):
                continue
            chunk = line
            # Updraft may split rows across lines; continue until semicolon
            while not chunk.rstrip().endswith(";"):
                chunk += next(f)
            inner = chunk.split("VALUES", 1)[1].strip().rstrip(";").strip()
            # split top-level tuples
            depth = 0
            start = None
            for i, ch in enumerate(inner):
                if ch == "(":
                    if depth == 0:
                        start = i + 1
                    depth += 1
                elif ch == ")":
                    depth -= 1
                    if depth == 0 and start is not None:
                        yield inner[start:i]
                        start = None


def main():
    rows = []
    type_counts = {}
    for tup in iter_post_tuples(BACKUP):
        fields = split_sql_values(tup)
        if len(fields) < 21:
            continue
        post_type = str(parse_field(fields[20]) or "")
        post_status = str(parse_field(fields[7]) or "")
        type_counts[post_type] = type_counts.get(post_type, 0) + 1
        if post_status not in ("publish", "private", "draft"):
            continue
        if post_type in SKIP_TYPES:
            continue
        title = str(parse_field(fields[5]) or "").strip()
        if not title or title in ("Auto Draft", "Default Kit"):
            continue
        content = str(parse_field(fields[4]) or "")
        excerpt = str(parse_field(fields[6]) or "")
        slug = str(parse_field(fields[11]) or "")
        post_date = str(parse_field(fields[2]) or "")
        if post_type not in INTERESTING_TYPES and post_type not in ("post", "page"):
            # keep unknown types only if slug suggests portfolio
            if "portfolio" not in post_type and "portfolio" not in slug:
                continue
        rows.append(
            {
                "wp_id": parse_field(fields[0]),
                "title": title,
                "slug": slug,
                "post_type": post_type,
                "status": post_status,
                "date": post_date[:10] if post_date else "",
                "excerpt_plain": strip_html(excerpt, 280),
                "summary_plain": strip_html(content or excerpt, 320),
                "guid": str(parse_field(fields[18]) or ""),
            }
        )

    rows.sort(key=lambda r: (r["post_type"], r["date"] or "", r["title"]), reverse=True)

    portfolio = [r for r in rows if r["post_type"] == "ohio_portfolio" and r["status"] == "publish"]
    pages = [r for r in rows if r["post_type"] == "page" and r["status"] == "publish"]
    posts = [r for r in rows if r["post_type"] == "post" and r["status"] == "publish"]

    OUT.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "source": {
            "site": "https://alyekseyenko.ovh",
            "backup_file": str(BACKUP),
            "backup_date": "2026-07-31",
            "note": "Archive only — may duplicate or predate user_cv.json; not auto-synced to CV or cover letter context.",
        },
        "stats": {
            "post_types_in_dump": dict(sorted(type_counts.items(), key=lambda x: -x[1])[:40]),
            "parsed_rows": len(rows),
            "ohio_portfolio_publish": len(portfolio),
            "pages_publish": len(pages),
            "posts_publish": len(posts),
        },
        "highlights": {
            "portfolio_items": portfolio[:80],
            "notable_pages": [
                p
                for p in pages
                if any(
                    k in (p["title"] + p["slug"]).lower()
                    for k in ("about", "portfolio", "servi", "contact", "home", "alygen", "design")
                )
            ][:30],
            "blog_posts": posts[:25],
        },
        "all_items": rows,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {OUT}")
    print(json.dumps(payload["stats"], indent=2))
    print(f"Portfolio sample titles: {[p['title'] for p in portfolio[:12]]}")


if __name__ == "__main__":
    main()
