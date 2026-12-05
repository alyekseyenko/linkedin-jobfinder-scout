# Portfolio archive (ALYGEN WordPress)

Isolated from `user_cv.json` and `cover_letter/context.json`.

| File | Purpose |
|------|---------|
| `alygen_wp_backup_inventory.json` | Raw parse of UpdraftPlus SQL (`wpqt_posts`), ~31 published `ohio_portfolio` items |
| `alygen_portfolio_archive.json` | Curated list with buckets, tags, and `use_when_jd` hints |

Regenerate after a new WP backup:

```bash
# WP_BACKUP_DIR is the local UpdraftPlus dump. Do not commit that path.
WP_BACKUP_DIR=/path/to/updraft-sql-dump python backend/scripts/parse_alygen_wp_backup.py
python backend/scripts/curate_alygen_portfolio_archive.py
```

## Vector sync (optional, case-by-case)

1. `POST /api/portfolio-archive/sync` — loads **non-duplicate** buckets into `candidate_memory` under source `Portfolio Archive: ALYGEN WP` (does not touch CV or cover letter JSON).
2. ATS tailor and cover letters **exclude** that source by default; they query it only when the job description looks creative/design/portfolio-related.
3. `GET /api/portfolio-archive/status` — counts and buckets.

After updating the WordPress backup:

```bash
WP_BACKUP_DIR=/path/to/updraft-sql-dump python backend/scripts/parse_alygen_wp_backup.py
python backend/scripts/curate_alygen_portfolio_archive.py
curl -X POST http://localhost:3001/api/portfolio-archive/sync
```
