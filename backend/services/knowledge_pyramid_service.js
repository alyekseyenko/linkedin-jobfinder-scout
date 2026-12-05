// ============================================================
// 📐 KNOWLEDGE PYRAMID — Johari / "Arquitetos" tiers in PostgreSQL
// mastered → familiar → conscious_gap → discovered (market blind spots)
// ============================================================

const fs = require('fs');
const path = require('path');
const vectorEngine = require('../vector_engine');
const knowledgeService = require('./knowledge_service');

const USER_ID = 'master_user';

const TIERS = {
    MASTERED: 'mastered',
    FAMILIAR: 'familiar',
    CONSCIOUS_GAP: 'conscious_gap',
    DISCOVERED: 'discovered'
};

const TIER_RANK = {
    mastered: 4,
    familiar: 3,
    conscious_gap: 2,
    discovered: 1
};

let schemaReady = false;
let dbAvailable = true;

const KB_PATH = path.join(__dirname, '..', 'knowledge_base.json');
const FALLBACK_PATH = path.join(__dirname, '..', 'data', 'knowledge_pyramid_items.json');

function normalizeKey(label) {
    return String(label || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .slice(0, 200);
}

function displayLabel(label) {
    const s = String(label || '').trim();
    if (!s) return s;
    return s.length <= 3 ? s.toUpperCase() : s.charAt(0).toUpperCase() + s.slice(1);
}

/** Split compound CV/KB strings into atomic skills (e.g. "A & B", "Foo (Bar, Baz)"). */
function expandAtomicSkills(label) {
    const raw = String(label || '').trim();
    if (!raw) return [];

    const parenthetical = [];
    let base = raw.replace(/\(([^)]+)\)/g, (_, inner) => {
        parenthetical.push(inner);
        return ' ';
    }).trim();

    const splitChunk = (chunk) =>
        String(chunk || '')
            .split(/\s*(?:&|\/|,|;|\|)\s*|\s+\band\b\s+/i)
            .map((p) => p.trim())
            .filter((p) => p.length >= 2);

    const collected = [];
    if (base) collected.push(...splitChunk(base));
    for (const inner of parenthetical) {
        collected.push(...splitChunk(inner));
    }

    const unique = [];
    const seen = new Set();
    for (const part of collected.length ? collected : [raw]) {
        const key = normalizeKey(part);
        if (key.length < 2 || seen.has(key)) continue;
        seen.add(key);
        unique.push(displayLabel(part));
    }

    return unique.length ? unique : [displayLabel(raw)];
}

function isCompoundLabel(label) {
    const s = String(label || '');
    return /[&/,;|]/.test(s) || /\([^)]+\)/.test(s) || /\s+\band\b\s+/i.test(s);
}

async function ensureSchema() {
    if (schemaReady) return dbAvailable;
    try {
        await vectorEngine.dbQuery(`
            CREATE TABLE IF NOT EXISTS knowledge_pyramid_items (
                id SERIAL PRIMARY KEY,
                user_id TEXT NOT NULL DEFAULT 'master_user',
                label TEXT NOT NULL,
                label_key TEXT NOT NULL,
                tier TEXT NOT NULL CHECK (tier IN ('mastered', 'familiar', 'conscious_gap', 'discovered')),
                source TEXT DEFAULT 'manual',
                evidence TEXT,
                times_seen INT DEFAULT 1,
                job_refs JSONB DEFAULT '[]'::jsonb,
                user_confirmed BOOLEAN DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT NOW(),
                updated_at TIMESTAMP DEFAULT NOW(),
                UNIQUE (user_id, label_key)
            );
            CREATE INDEX IF NOT EXISTS knowledge_pyramid_tier_idx
                ON knowledge_pyramid_items (user_id, tier);
        `);
        dbAvailable = true;
    } catch (err) {
        console.warn('[PYRAMID] PostgreSQL offline — file cache mode:', err.message);
        dbAvailable = false;
    }
    schemaReady = true;
    return dbAvailable;
}

function readFallbackItems() {
    try {
        if (!fs.existsSync(FALLBACK_PATH)) return [];
        const raw = JSON.parse(fs.readFileSync(FALLBACK_PATH, 'utf8'));
        return Array.isArray(raw) ? raw : [];
    } catch {
        return [];
    }
}

function writeFallbackItems(items) {
    try {
        fs.mkdirSync(path.dirname(FALLBACK_PATH), { recursive: true });
        fs.writeFileSync(FALLBACK_PATH, JSON.stringify(items, null, 2), 'utf8');
    } catch (err) {
        console.warn('[PYRAMID] Failed to write file cache:', err.message);
    }
}

function upsertFallbackItem(patch) {
    const items = readFallbackItems();
    const labelKey = normalizeKey(patch.label);
    const idx = items.findIndex((i) => i.label_key === labelKey);
    const now = new Date().toISOString();
    if (idx >= 0) {
        items[idx] = {
            ...items[idx],
            ...patch,
            label_key: labelKey,
            times_seen: (items[idx].times_seen || 1) + 1,
            updated_at: now
        };
    } else {
        const nextId = items.reduce((m, i) => Math.max(m, i.id || 0), 0) + 1;
        items.push({
            id: nextId,
            user_id: USER_ID,
            label: displayLabel(patch.label),
            label_key: labelKey,
            tier: patch.tier,
            source: patch.source || 'manual',
            evidence: patch.evidence || null,
            times_seen: 1,
            job_refs: patch.job_refs || [],
            user_confirmed: !!patch.user_confirmed,
            created_at: now,
            updated_at: now
        });
    }
    writeFallbackItems(items);
    return items.find((i) => i.label_key === labelKey);
}

function flattenHardSkills(cv) {
    if (!cv) return [];
    const raw = cv.hard_skills;
    if (Array.isArray(raw)) return raw.filter(Boolean);
    if (raw && typeof raw === 'object') return Object.values(raw).flat().filter(Boolean);
    return [];
}

function loadCvHardSkills() {
    const candidates = [
        path.join(__dirname, '..', 'user_cv.json'),
        path.join(__dirname, '..', 'user_cv.example.json'),
        path.join(__dirname, '..', 'user_cv.json.example')
    ];
    for (const cvPath of candidates) {
        if (!fs.existsSync(cvPath)) continue;
        try {
            const cv = JSON.parse(fs.readFileSync(cvPath, 'utf8'));
            const skills = flattenHardSkills(cv);
            if (skills.length) return skills;
        } catch {
            /* try next */
        }
    }
    return [];
}

function loadKbSkillsFromDisk() {
    if (!fs.existsSync(KB_PATH)) return { skills: [], topSkills: [] };
    try {
        const kb = JSON.parse(fs.readFileSync(KB_PATH, 'utf8'));
        return {
            skills: Array.isArray(kb.skills) ? kb.skills : [],
            topSkills: kb.identity?.topSkills || []
        };
    } catch {
        return { skills: [], topSkills: [] };
    }
}

function mergeJobRef(existingRefs, ref) {
    const list = (Array.isArray(existingRefs) ? existingRefs : []).filter(Boolean);
    if (!ref || typeof ref !== 'object') return list;
    const key = `${ref.jobTitle || ''}|${ref.company || ''}|${ref.source || ''}`;
    const dup = list.some(
        (r) => r && `${r.jobTitle || ''}|${r.company || ''}|${r.source || ''}` === key
    );
    if (!dup) list.unshift({ ...ref, seen_at: new Date().toISOString() });
    return list.slice(0, 12);
}

/**
 * Upsert one competency. Auto-tier only upgrades gaps/matches unless user_confirmed.
 */
async function upsertItemSingle({
    label,
    tier,
    source = 'manual',
    evidence = null,
    jobRef = null,
    userConfirmed = false,
    allowDowngrade = false
}) {
    const pgOk = await ensureSchema();
    const labelKey = normalizeKey(label);
    if (!labelKey || labelKey.length < 2) return null;

    const pretty = displayLabel(label);

    if (!pgOk) {
        const jobRefs = jobRef ? [jobRef] : [];
        return upsertFallbackItem({
            label: pretty,
            tier,
            source,
            evidence,
            job_refs: jobRefs,
            user_confirmed: userConfirmed
        });
    }

    const { rows } = await vectorEngine.dbQuery(
        `SELECT id, tier, times_seen, job_refs, user_confirmed FROM knowledge_pyramid_items
         WHERE user_id = $1 AND label_key = $2`,
        [USER_ID, labelKey]
    );

    if (rows.length === 0) {
        const jobRefs = jobRef ? [jobRef] : [];
        const insert = await vectorEngine.dbQuery(
            `INSERT INTO knowledge_pyramid_items
                (user_id, label, label_key, tier, source, evidence, times_seen, job_refs, user_confirmed)
             VALUES ($1, $2, $3, $4, $5, $6, 1, $7::jsonb, $8)
             RETURNING *`,
            [USER_ID, pretty, labelKey, tier, source, evidence, JSON.stringify(jobRefs), userConfirmed]
        );
        return insert.rows[0];
    }

    const row = rows[0];
    let nextTier = tier;
    if (!allowDowngrade && !userConfirmed && row.user_confirmed) {
        nextTier = row.tier;
    } else if (!allowDowngrade && !userConfirmed) {
        const cur = TIER_RANK[row.tier] || 0;
        const inc = TIER_RANK[tier] || 0;
        nextTier = inc > cur ? tier : row.tier;
        if (tier === TIERS.CONSCIOUS_GAP || tier === TIERS.DISCOVERED) {
            if (row.tier === TIERS.MASTERED || row.tier === TIERS.FAMILIAR) {
                nextTier = row.tier;
            }
        }
    }

    const jobRefs = mergeJobRef(row.job_refs, jobRef);
    const update = await vectorEngine.dbQuery(
        `UPDATE knowledge_pyramid_items SET
            label = $1,
            tier = $2,
            source = COALESCE($3, source),
            evidence = COALESCE($4, evidence),
            times_seen = times_seen + 1,
            job_refs = $5::jsonb,
            user_confirmed = $6,
            updated_at = NOW()
         WHERE id = $7
         RETURNING *`,
        [
            pretty,
            nextTier,
            source,
            evidence,
            JSON.stringify(jobRefs),
            userConfirmed || row.user_confirmed,
            row.id
        ]
    );
    return update.rows[0];
}

async function upsertItem(opts) {
    const atoms = expandAtomicSkills(opts.label);
    if (atoms.length <= 1) {
        return upsertItemSingle({ ...opts, label: atoms[0] || opts.label });
    }
    let last = null;
    for (const atom of atoms) {
        last = await upsertItemSingle({ ...opts, label: atom });
    }
    return last;
}

async function decomposeCompoundItemsInDb() {
    const pgOk = await ensureSchema();
    if (!pgOk) {
        for (const row of readFallbackItems()) {
            if (!isCompoundLabel(row.label)) continue;
            const atoms = expandAtomicSkills(row.label);
            if (atoms.length <= 1) continue;
            for (const atom of atoms) {
                upsertFallbackItem({
                    label: atom,
                    tier: row.tier,
                    source: row.source,
                    evidence: row.evidence,
                    job_refs: row.job_refs,
                    user_confirmed: row.user_confirmed
                });
            }
        }
        writeFallbackItems(
            readFallbackItems().filter(
                (r) => !isCompoundLabel(r.label) || expandAtomicSkills(r.label).length <= 1
            )
        );
        return;
    }

    const { rows } = await vectorEngine.dbQuery(
        `SELECT * FROM knowledge_pyramid_items WHERE user_id = $1`,
        [USER_ID]
    );
    for (const row of rows || []) {
        if (!isCompoundLabel(row.label)) continue;
        const atoms = expandAtomicSkills(row.label);
        if (atoms.length <= 1) continue;
        for (const atom of atoms) {
            await upsertItemSingle({
                label: atom,
                tier: row.tier,
                source: row.source,
                evidence: row.evidence,
                jobRef: null,
                userConfirmed: row.user_confirmed,
                allowDowngrade: false
            });
        }
        await vectorEngine.dbQuery(`DELETE FROM knowledge_pyramid_items WHERE id = $1 AND user_id = $2`, [
            row.id,
            USER_ID
        ]);
    }
}

async function ingestJobFit({
    matched = [],
    gaps = [],
    jobTitle = '',
    company = '',
    source = 'job_analysis',
    gapTier = TIERS.CONSCIOUS_GAP
}) {
    const jobRef = { jobTitle, company, source };
    const results = { matched: 0, gaps: 0 };

    for (const skill of matched) {
        await upsertItem({
            label: skill,
            tier: TIERS.FAMILIAR,
            source,
            jobRef,
            evidence: `Coincidência em vaga: ${jobTitle || 'sem título'}`
        });
        results.matched++;
    }

    const effectiveGapTier =
        source === 'autopilot' || source === 'job_scout' ? TIERS.DISCOVERED : gapTier;

    for (const skill of gaps) {
        await upsertItem({
            label: skill,
            tier: effectiveGapTier,
            source,
            jobRef,
            evidence: `Lacuna detetada: ${jobTitle || 'vaga'} @ ${company || 'empresa'}`
        });
        results.gaps++;
    }

    return results;
}

async function syncFromProfile() {
    const pgOk = await ensureSchema();
    const kb = knowledgeService.knowledgeBase || {};
    const diskKb = loadKbSkillsFromDisk();

    /** label_key → { label, tier } */
    const mastered = new Map();
    const familiar = new Map();

    const addMastered = (label) => {
        for (const atom of expandAtomicSkills(label)) {
            const k = normalizeKey(atom);
            if (k.length < 2) continue;
            mastered.set(k, atom);
        }
    };
    const addFamiliar = (label) => {
        for (const atom of expandAtomicSkills(label)) {
            const k = normalizeKey(atom);
            if (k.length < 2 || mastered.has(k)) continue;
            familiar.set(k, atom);
        }
    };

    for (const s of loadCvHardSkills()) addMastered(s);
    for (const s of kb.identity?.topSkills || []) addMastered(s);
    for (const s of diskKb.topSkills || []) addMastered(s);

    const allKbSkills = [
        ...(kb.skills || []),
        ...(diskKb.skills || [])
    ];
    for (const s of allKbSkills) addFamiliar(s);

    try {
        const pgProfile = await vectorEngine.getUserProfile('master_user');
        for (const s of pgProfile?.identity?.topSkills || []) addMastered(s);
        for (const s of pgProfile?.skills || []) addFamiliar(s);
    } catch {
        /* optional */
    }

    if (pgOk) {
        try {
            const { rows } = await vectorEngine.dbQuery(
                `SELECT matched_skills, skills_gaps FROM jobs
                 WHERE (matched_skills IS NOT NULL AND array_length(matched_skills, 1) > 0)
                    OR (skills_gaps IS NOT NULL AND array_length(skills_gaps, 1) > 0)
                 ORDER BY updated_at DESC NULLS LAST
                 LIMIT 150`
            );
            for (const row of rows || []) {
                for (const s of row.matched_skills || []) addFamiliar(s);
                for (const s of row.skills_gaps || []) {
                    const k = normalizeKey(s);
                    if (k.length < 2) continue;
                    await upsertItem({
                        label: s,
                        tier: TIERS.DISCOVERED,
                        source: 'jobs_db',
                        evidence: 'Lacuna vista em vaga guardada no Postgres'
                    });
                }
            }
        } catch (e) {
            console.warn('[PYRAMID] Job gaps sync skipped:', e.message);
        }
    }

    let upserted = 0;
    for (const [, label] of mastered) {
        await upsertItem({
            label,
            tier: TIERS.MASTERED,
            source: 'cv_sync',
            evidence: 'CV / perfil neural (hard skills & top skills)',
            allowDowngrade: false
        });
        upserted++;
    }
    for (const [, label] of familiar) {
        await upsertItem({
            label,
            tier: TIERS.FAMILIAR,
            source: 'kb_sync',
            evidence: 'Knowledge base — competência reconhecida',
            allowDowngrade: false
        });
        upserted++;
    }

    await decomposeCompoundItemsInDb();

    return {
        upserted,
        mastered: mastered.size,
        familiar: familiar.size,
        storage: pgOk ? 'postgresql' : 'file_cache',
        hint:
            upserted === 0
                ? 'Sem competências encontradas: carrega o CV em Profile CV ou cria backend/user_cv.json'
                : null
    };
}

async function getPyramid() {
    const pgOk = await ensureSchema();
    let rows = [];
    if (pgOk) {
        try {
            const result = await vectorEngine.dbQuery(
                `SELECT * FROM knowledge_pyramid_items WHERE user_id = $1 ORDER BY tier DESC, times_seen DESC, label ASC`,
                [USER_ID]
            );
            rows = result.rows || [];
        } catch {
            rows = readFallbackItems();
        }
    } else {
        rows = readFallbackItems();
    }

    const layers = {
        mastered: [],
        familiar: [],
        conscious_gap: [],
        discovered: []
    };

    for (const row of rows) {
        if (layers[row.tier]) layers[row.tier].push(row);
    }

    const meta = {
        total: rows.length,
        labels: {
            mastered: 'Sei que domino',
            familiar: 'Sei mais ou menos',
            conscious_gap: 'Sei que não sei',
            discovered: 'Não sabia que existia (mercado)'
        },
        description_pt:
            'Pirâmide de conhecimento: no topo o que confirmas no CV/Postgres; no meio o que reconheces; em baixo lacunas conscientes e o que o ATS/mercado revela ao pesquisar vagas.',
        storage: pgOk ? 'postgresql' : 'file_cache'
    };

    return { layers, meta, items: rows };
}

async function setUserTier(id, tier, userConfirmed = true) {
    const pgOk = await ensureSchema();
    if (!Object.values(TIERS).includes(tier)) {
        throw new Error('Invalid tier');
    }
    if (!pgOk) {
        const items = readFallbackItems();
        const idx = items.findIndex((i) => i.id === id);
        if (idx < 0) return null;
        items[idx].tier = tier;
        items[idx].user_confirmed = userConfirmed;
        items[idx].updated_at = new Date().toISOString();
        writeFallbackItems(items);
        return items[idx];
    }
    const { rows } = await vectorEngine.dbQuery(
        `UPDATE knowledge_pyramid_items SET tier = $1, user_confirmed = $2, updated_at = NOW()
         WHERE id = $3 AND user_id = $4 RETURNING *`,
        [tier, userConfirmed, id, USER_ID]
    );
    return rows[0] || null;
}

async function addManualItem(label, tier = TIERS.FAMILIAR, evidence = null) {
    return upsertItem({
        label,
        tier,
        source: 'manual',
        evidence,
        userConfirmed: true,
        allowDowngrade: true
    });
}

module.exports = {
    TIERS,
    ensureSchema,
    upsertItem,
    expandAtomicSkills,
    ingestJobFit,
    syncFromProfile,
    getPyramid,
    setUserTier,
    addManualItem
};
