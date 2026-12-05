"""Build curated portfolio archive from WP inventory + overlap hints vs user_cv.json."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INV = ROOT / "data" / "portfolio_archive" / "alygen_wp_backup_inventory.json"
CV = ROOT / "user_cv.json"
OUT = ROOT / "data" / "portfolio_archive" / "alygen_portfolio_archive.json"

CV_OVERLAP_PATTERNS = [
    r"neural\s*scout",
    r"linkedin.*scout",
    r"alygen.*crm",
    r"zohosync",
    r"sentinel",
    r"jinai",
    r"habitarmos",
    r"habitai",
    r"orcamentos",
    r"estores.*tecnicos",
    r"field.*pwa",
    r"innovation\s*hub",
    r"lfg.*valorant",
    r"praxis",
    r"riskyfractor",
    r"container\s*risk",
]
_local_overlap = ROOT / "data" / "portfolio_archive" / "overlap.local.json"
if _local_overlap.exists():
    CV_OVERLAP_PATTERNS.extend(json.loads(_local_overlap.read_text(encoding="utf-8")))

CREATIVE_TAGS = {
    "generative": [r"p5js", r"generative", r"nft", r"typography", r"shader", r"m0nk", r"bjorn", r"nightfall", r"celestial"],
    "3d": [r"3d", r"crystalline", r"charm of freya"],
    "events": [r"pcd@", r"processing community", r"facilita", r"indomitable", r"humanity", r"connection@"],
    "web_design": [r"website", r"e-commerce", r"catalog", r"portfolio web", r"restaurant", r"arkitek", r"skuba", r"verit"],
    "ux_ui": [r"ux/ui", r"impulso", r"mirror"],
    "agentic_ai": [r"agent", r"multi-agent", r"jin", r"sentinel", r"crm", r"neural"],
}


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").lower()).strip()


def cv_project_needles():
    needles = []
    cv = json.loads(CV.read_text(encoding="utf-8"))
    for p in cv.get("projects", []):
        needles.append(norm(p.get("title", "")))
        for b in p.get("bullets", []) or []:
            needles.append(norm(b)[:80])
    return [n for n in needles if len(n) > 8]


def tag_item(title: str, slug: str) -> list[str]:
    hay = norm(f"{title} {slug}")
    tags = []
    for tag, patterns in CREATIVE_TAGS.items():
        if any(re.search(p, hay) for p in patterns):
            tags.append(tag)
    if not tags:
        tags.append("misc")
    return tags


def overlap_bucket(title: str, slug: str, needles: list[str]) -> str:
    hay = norm(f"{title} {slug}")
    for pat in CV_OVERLAP_PATTERNS:
        if re.search(pat, hay):
            return "duplicate_of_current_cv"
    for n in needles:
        if n and n in hay:
            return "duplicate_of_current_cv"
    if "case study" in hay:
        return "portfolio_case_study_not_in_cv"
    if any(k in hay for k in ("p5js", "generative", "pcd@", "typography", "ux/ui", "mirror")):
        return "creative_archive_unique"
    if "website" in hay or "web design" in hay:
        return "client_web_archive"
    return "review"


def main():
    inv = json.loads(INV.read_text(encoding="utf-8"))
    needles = cv_project_needles()
    items = []
    for p in inv["highlights"]["portfolio_items"]:
        bucket = overlap_bucket(p["title"], p["slug"], needles)
        items.append(
            {
                "id": f"wp_{p['wp_id']}",
                "title": p["title"],
                "slug": p["slug"],
                "date": p["date"],
                "url": f"https://alyekseyenko.ovh/portfolio/{p['slug']}/" if p.get("slug") else "",
                "bucket": bucket,
                "tags": tag_item(p["title"], p["slug"]),
                "use_when_jd": _use_when(bucket, p["title"]),
                "summary": p.get("summary_plain") or p.get("excerpt_plain") or "",
                "verified": False,
                "note": "From WP backup 2026-07-31; confirm before use in applications.",
            }
        )

    buckets = {}
    for it in items:
        buckets.setdefault(it["bucket"], []).append(it["title"])

    payload = {
        "version": 1,
        "purpose": "Separate motivation/portfolio context for creative-tech and design roles. Does NOT replace user_cv.json or cover_letter context.",
        "source": inv["source"],
        "usage_rules": [
            "Retrieve only when job description matches tags or creative-technologist / design / interactive roles.",
            "Prefer user_cv.json for data, PM, automation, and HABITARMOS narrative.",
            "Items in duplicate_of_current_cv are for tone/URLs only; do not re-add metrics to CV.",
            "Set verified:true per item only after you confirm facts in an interview.",
        ],
        "stats": {
            "portfolio_items": len(items),
            "by_bucket": {k: len(v) for k, v in buckets.items()},
        },
        "items": sorted(items, key=lambda x: x["date"] or "", reverse=True),
        "excluded_as_theme_noise": [
            "zugan_portfolio demo items (theme placeholders: Wairless Speaker, Smart Watch, etc.)",
            "3200+ attachments, revisions, shop orders, Elementor kits",
        ],
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {OUT}")
    print(json.dumps(payload["stats"], indent=2))


def _use_when(bucket: str, title: str) -> list[str]:
    if bucket == "duplicate_of_current_cv":
        return ["when JD overlaps existing CV project; link portfolio URL only"]
    if bucket == "creative_archive_unique":
        return ["creative technologist", "generative art", "interactive", "design + code", "processing"]
    if bucket == "client_web_archive":
        return ["web design", "wordpress", "woocommerce", "e-commerce", "branding"]
    if bucket == "portfolio_case_study_not_in_cv":
        return ["case study", "portfolio walkthrough", "agency pitch"]
    return ["manual review"]


if __name__ == "__main__":
    main()
