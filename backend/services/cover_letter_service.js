const fs = require('fs');
const path = require('path');
const { z } = require('zod');

const CONTEXT_DIR = process.env.COVER_LETTER_CONTEXT_DIR || path.join(__dirname, '..', 'data', 'cover_letter');
const CONTEXT_FILE = 'context.json';
const EXAMPLE_FILE = 'context.example.json';
const MAX_BACKUPS = 10;
const BRIEF_FIELDS = ['attraction', 'method_fit', 'first_90_days'];

// ── Context store ────────────────────────────────────────────

function contextPath(dir = CONTEXT_DIR) {
    return path.join(dir, CONTEXT_FILE);
}

function loadContext(dir = CONTEXT_DIR) {
    const file = contextPath(dir);
    const source = fs.existsSync(file) ? file : path.join(dir, EXAMPLE_FILE);
    if (!fs.existsSync(source)) throw new Error(`Cover letter context not found in ${dir}`);
    return JSON.parse(fs.readFileSync(source, 'utf8').replace(/^\uFEFF/, ''));
}

function pruneBackups(dir) {
    const backups = fs
        .readdirSync(dir)
        .filter((f) => /^context\.backup-.*\.json$/.test(f))
        .sort();
    for (const old of backups.slice(0, Math.max(0, backups.length - MAX_BACKUPS))) {
        fs.unlinkSync(path.join(dir, old));
    }
}

function saveContext(context, dir = CONTEXT_DIR) {
    fs.mkdirSync(dir, { recursive: true });
    const file = contextPath(dir);
    if (fs.existsSync(file)) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        fs.copyFileSync(file, path.join(dir, `context.backup-${stamp}.json`));
        pruneBackups(dir);
    }
    const next = {
        ...context,
        version: (Number(context.version) || 0) + 1,
        updated_at: new Date().toISOString()
    };
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmp, file);
    return next;
}

const FactSchema = z.object({
    id: z.string().min(1).max(80),
    text: z.string().min(3).max(600),
    verified: z.boolean(),
    source: z.string().max(200).optional()
});

const ProofSchema = z.object({
    id: z.string().min(1).max(80),
    theme: z.string().min(1).max(80),
    tags: z.array(z.string().max(60)).max(30).default([]),
    situation: z.string().max(600).default(''),
    action: z.string().min(3).max(800),
    result: z.string().max(600).default(''),
    verified: z.boolean(),
    letter_hint: z.string().max(400).optional(),
    measurement: z
        .object({
            how: z.string().optional(),
            period: z.string().optional(),
            disclosable: z.boolean().optional(),
            note: z.string().optional(),
            qualifier: z
                .object({
                    words: z.array(z.string().min(2).max(40)).max(12).default([]),
                    numbers: z.array(z.string().min(1).max(20)).max(12).default([])
                })
                .optional()
        })
        .passthrough()
        .optional()
}).passthrough();

const CustomGuardSchema = z
    .object({
        id: z.string().min(1).max(80),
        pattern: z.string().min(1).max(500),
        flags: z.string().max(5).optional(),
        message: z.string().min(3).max(400),
        severity: z.enum(['hard', 'soft']).default('soft'),
        mode: z.enum(['forbid', 'require']).default('forbid'),
        scope: z.enum(['body', 'opening', 'closing']).default('body'),
        when_jd_matches: z.string().max(500).optional(),
        when_body_matches: z.string().max(500).optional(),
        profiles: z.array(z.string()).optional(),
        languages: z.array(z.string()).optional()
    })
    .passthrough();

const ProfileSchema = z
    .object({
        id: z.string().min(1).max(80),
        label: z.string().default(''),
        match_keywords: z.array(z.string()).default([]),
        title_families: z.array(z.string()).default([]),
        emphasis_tags: z.array(z.string()).default([]),
        de_emphasize: z.array(z.string()).default([]),
        required_proofs: z.array(z.string()).optional(),
        max_proofs: z.number().int().min(1).max(6).optional(),
        structure: z.array(z.string()).optional(),
        extra_rules: z.array(z.string()).optional(),
        limits: z.record(z.string(), z.any()).optional()
    })
    .passthrough();

const ContextSchema = z
    .object({
        version: z.number().optional(),
        updated_at: z.string().optional(),
        candidate_name: z.string().min(1),
        identity: z
            .object({
                positioning: z.string(),
                traits: z.array(z.string()).default([]),
                growth_goal: z.string().default('')
            })
            .passthrough(),
        current_situation: z
            .object({
                employer: z.string(),
                framing: z.string().default(''),
                facts: z.array(FactSchema)
            })
            .passthrough(),
        proofs: z.array(ProofSchema),
        why_move: z
            .object({
                private_reason: z.string().default(''),
                positive_framings: z.array(z.string()).default([])
            })
            .passthrough(),
        tone: z
            .object({
                language: z.string().default('English (professional)'),
                voice: z.string().default(''),
                style_rules: z.array(z.string()).default([]),
                word_range: z.tuple([z.number(), z.number()]).default([250, 350]),
                short_word_range: z.tuple([z.number(), z.number()]).optional(),
                paragraph_range: z.tuple([z.number(), z.number()]).optional()
            })
            .passthrough(),
        positioning_profiles: z.array(ProfileSchema).optional(),
        custom_guards: z.array(CustomGuardSchema).optional(),
        hard_rules: z.array(z.string()).default([]),
        structure: z.array(z.string()).default([]),
        learned_notes: z.array(z.object({ at: z.string(), text: z.string() })).default([])
    })
    .passthrough();

function validateContext(context) {
    return ContextSchema.parse(context);
}

// ── Learning from new motivation notes ───────────────────────

const LearnPatchSchema = z.object({
    summary: z.string().max(600).default(''),
    facts_upsert: z.array(FactSchema.omit({ source: true })).max(20).default([]),
    proofs_upsert: z.array(ProofSchema).max(20).default([]),
    positive_framings_add: z.array(z.string().max(400)).max(10).default([]),
    identity_update: z
        .object({
            positioning: z.string().max(600).optional(),
            growth_goal: z.string().max(400).optional(),
            traits_add: z.array(z.string().max(160)).max(10).optional()
        })
        .default({}),
    private_notes_add: z.array(z.string().max(800)).max(10).default([])
});

const CONFIRMATION_RE = /\b(confirm(?:ed|o|ado|ada)?|verified|verificad[oa]|é verdade|correto|certo)\b/i;

const PRIVATE_REASON_RE =
    /\b(unfulfilled|broken promises?|promises? (?:were|was|have been) not|not kept|undervalued|under-valued|not (?:valued|recogni[sz]ed|appreciated)|lack of (?:challenges?|recognition|investment|growth|budget)|no (?:new |more )?challenges?|few (?:new )?challenges|(?:already )?learned everything|nothing (?:left|more) to learn|growth ceiling|glass ceiling|hit (?:a|the) ceiling|stagnat\w*|frustrat\w*|toxic|underpaid|limited budget)\b/i;

function mergeById(list, items, source) {
    const out = [...(list || [])];
    const changes = [];
    for (const item of items) {
        const idx = out.findIndex((x) => x.id === item.id);
        const next = source ? { ...item, source } : item;
        if (idx >= 0) {
            out[idx] = { ...out[idx], ...next };
            changes.push(`updated ${item.id}`);
        } else {
            out.push(next);
            changes.push(`added ${item.id}`);
        }
    }
    return { list: out, changes };
}

/** Deterministic merge: numeric claims stay unverified unless the note explicitly confirms them, and negative reasons never leave the private field. */
function applyLearnPatch(context, rawPatch, rawText, now = new Date()) {
    const patch = LearnPatchSchema.parse(rawPatch || {});
    const confirmed = CONFIRMATION_RE.test(rawText || '');
    const gateVerified = (item, text) => ({
        ...item,
        verified: Boolean(item.verified) && (confirmed || !/\d/.test(text))
    });
    const privateNotes = [...patch.private_notes_add];

    const facts = [];
    for (const f of patch.facts_upsert) {
        if (PRIVATE_REASON_RE.test(f.text)) privateNotes.push(f.text);
        else facts.push(gateVerified(f, f.text));
    }
    const proofs = [];
    for (const p of patch.proofs_upsert) {
        const text = `${p.situation} ${p.action} ${p.result}`;
        if (PRIVATE_REASON_RE.test(text)) privateNotes.push(text);
        else proofs.push(gateVerified(p, text));
    }
    const framings = [];
    for (const f of patch.positive_framings_add) {
        if (PRIVATE_REASON_RE.test(f)) privateNotes.push(f);
        else framings.push(f);
    }

    const next = JSON.parse(JSON.stringify(context));
    const changes = [];

    const factMerge = mergeById(next.current_situation.facts, facts, 'learned note');
    next.current_situation.facts = factMerge.list;
    changes.push(...factMerge.changes.map((c) => `fact ${c}`));

    const proofMerge = mergeById(next.proofs, proofs);
    next.proofs = proofMerge.list;
    changes.push(...proofMerge.changes.map((c) => `proof ${c}`));

    const existingFramings = new Set(next.why_move.positive_framings.map((f) => f.toLowerCase()));
    for (const f of framings) {
        if (existingFramings.has(f.toLowerCase())) continue;
        next.why_move.positive_framings.push(f);
        changes.push('added positive framing');
    }

    const idu = patch.identity_update || {};
    if (idu.positioning) {
        next.identity.positioning = idu.positioning;
        changes.push('updated positioning');
    }
    if (idu.growth_goal) {
        next.identity.growth_goal = idu.growth_goal;
        changes.push('updated growth goal');
    }
    for (const t of idu.traits_add || []) {
        if (!next.identity.traits.includes(t)) {
            next.identity.traits.push(t);
            changes.push('added trait');
        }
    }

    if (privateNotes.length) {
        next.why_move.private_reason = [next.why_move.private_reason, ...privateNotes].filter(Boolean).join('\n');
        changes.push('updated private reason (never used in letters)');
    }

    next.learned_notes = [...(next.learned_notes || []), { at: now.toISOString(), text: String(rawText || '') }];

    return { context: next, changes, summary: patch.summary, confirmed };
}

function buildLearnPrompt(context, text) {
    const view = {
        identity: context.identity,
        facts: context.current_situation.facts,
        proofs: context.proofs.map(({ id, theme, tags }) => ({ id, theme, tags })),
        positive_framings: context.why_move.positive_framings
    };
    return `You maintain a candidate's personal motivation context used to write cover letters.
The candidate wrote a new note (Portuguese or English). Turn it into a JSON patch, in English.

CURRENT CONTEXT (ids you may update):
${JSON.stringify(view, null, 2).substring(0, 9000)}

NEW NOTE:
"""${String(text).substring(0, 8000)}"""

Rules:
1. Only record what the note actually says. Never invent numbers, tools, employers or results.
2. Reuse an existing id to update it; otherwise create a short snake_case id.
3. Proofs are mini stories: situation, action, result. Tags are lowercase keywords a job description might contain.
4. Set verified=true only when the note states the fact as true; numbers count as verified only if the note explicitly confirms them.
5. Anything negative about the current employer (unkept promises, lack of challenges, feeling undervalued, budget complaints) goes ONLY into private_notes_add. Never put it in proofs, facts or positive_framings.
6. positive_framings_add are sentences a letter could safely use to explain the wish to move, written positively.

Return ONLY JSON:
{"summary":"one sentence on what changed","facts_upsert":[{"id":"","text":"","verified":false}],"proofs_upsert":[{"id":"","theme":"","tags":[],"situation":"","action":"","result":"","verified":true}],"positive_framings_add":[],"identity_update":{},"private_notes_add":[]}`;
}

function parseJsonLoose(raw) {
    if (raw && typeof raw === 'object') return raw;
    const text = String(raw || '');
    try {
        return JSON.parse(text);
    } catch {
        const match = text.match(/\{[\s\S]*\}/);
        if (!match) throw new Error('Model did not return JSON.');
        return JSON.parse(match[0]);
    }
}

function defaultComplete(prompt, system) {
    return require('./ai_service').getCombinedAICompletion(prompt, system, true, { preferGemini: true });
}

async function learnContext(text, deps = {}) {
    const dir = deps.dir || CONTEXT_DIR;
    const complete = deps.complete || defaultComplete;
    const context = loadContext(dir);
    const raw = await complete(
        buildLearnPrompt(context, text),
        'You convert personal notes into a structured JSON patch. You never invent facts.'
    );
    const { context: merged, changes, summary, confirmed } = applyLearnPatch(context, parseJsonLoose(raw), text);
    const saved = saveContext(validateContext(merged), dir);
    if (deps.syncMemory !== false) await syncContextToMemory(saved, deps.vectorEngine);
    return { context: saved, changes, summary, confirmed, unverified: unverifiedFacts(saved) };
}

// ── Memory sync (shareable parts only) ───────────────────────

function shareableContextChunks(context) {
    const chunks = [
        `Positioning: ${context.identity.positioning}`,
        context.identity.growth_goal ? `Growth goal: ${context.identity.growth_goal}` : '',
        ...context.current_situation.facts.filter((f) => f.verified).map((f) => `Fact: ${f.text}`),
        ...context.proofs
            .filter((p) => p.verified)
            .map((p) => `Proof (${p.theme}): ${p.situation} ${p.action} ${p.result}`.trim()),
        ...context.why_move.positive_framings.map((f) => `Motivation: ${f}`),
        ...(context.identity.voice_anchors || []).map((v) => `Voice: ${v}`)
    ];
    return chunks.filter(Boolean);
}

async function syncContextToMemory(context, vectorEngine) {
    try {
        const ve = vectorEngine || require('../vector_engine');
        await ve.replaceCandidateMemorySource(
            shareableContextChunks(context),
            `Cover Letter Context: ${context.candidate_name}`
        );
    } catch (err) {
        console.warn('[COVER LETTER] Memory sync skipped:', err.message);
    }
}

function unverifiedFacts(context) {
    return context.current_situation.facts.filter((f) => !f.verified);
}

// ── Text helpers ─────────────────────────────────────────────

const STOPWORDS = new Set(
    `a about above after again against all also am an and any are as at be because been before being below between both but by can
could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its
itself just me more most my no nor not now of off on once only or other our ours out over own same she should so some such than that the
their them then there these they this those through to too under until up very was we were what when where which while who whom why will
with would you your yours yourself within across per via etc including include includes us also like well get got one two three
que não para com uma umas uns também empresa equipa das dos nas nos pela pelo pelos pelas aos às mais muito nosso nossa nossos nossas
teu tua teus tuas são ser ter tem vais vai será como onde quando já sempre então aqui deste desta este esta estes estas isso isto
ainda além possas podes poderás fazer parte área áreas forma através sobre entre cada todos todas grande nível`.split(/\s+/)
);

/** Words that appear in almost every posting, so they never make an opening "specific". */
const GENERIC_JOB_TERMS = new Set(
    `data team teams solution solutions innovative innovation company companies business businesses role roles work working works experience
experienced years year strong skills skill ability able excellent great good new best world leading leader leaders help helps build building
builds make making use using used environment opportunity opportunities product products people candidate candidates job jobs position join
joining looking ideal responsibilities responsibility requirements requirement required preferred plus bonus senior junior lead manager
managers engineer engineers developer developers head principal staff director associate intern fast paced fast-paced dynamic passionate
global growth growing grow mission vision culture values value impact high quality based remote hybrid office full time part benefits salary
apply application must should ensure deliver delivering drive driving support supporting provide providing enable enabling own owning
ownership closely around cross functional cross-functional stakeholders stakeholder collaborate collaborating collaboration across key
knowledge understanding communication excellent proven track record minimum least ideally nice something someone things thing etc world-class
first-class part-time full-time hands-on scale scaling scalable range wide variety various day daily week explore exploring partner partners partnering management`.split(/\s+/)
);

function escapeRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsTerm(text, term) {
    const t = String(term || '').trim().toLowerCase();
    if (!t) return false;
    return new RegExp(`(^|[^a-z0-9])${escapeRe(t)}(?=[^a-z0-9]|$)`, 'i').test(String(text || ''));
}

function termTokens(text) {
    return String(text || '')
        .toLowerCase()
        .replace(/[^a-z0-9à-ÿ+#.\-\s/]/g, ' ')
        .split(/\s+/)
        .map((t) => t.replace(/^[.\-/]+|[.\-/]+$/g, ''))
        .filter((t) => t.length > 2);
}

function tokenize(text) {
    return new Set(termTokens(text));
}

function isGenericTerm(term) {
    const parts = termTokens(term);
    return !parts.length || parts.every((p) => STOPWORDS.has(p) || GENERIC_JOB_TERMS.has(p));
}

function splitSentences(text) {
    return String(text || '')
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
}

function numberRe(n) {
    return new RegExp(`(^|[^0-9.])${escapeRe(n)}(?![0-9])`);
}

// ── Proof selection ──────────────────────────────────────────

/** Job tag ↔ proof tag (CRM family, iPaaS, BI). Keeps letters flexible without inventing tools. */
const PROOF_TAG_EQUIVALENTS = {
    crm: ['hubspot', 'salesforce', 'pipedrive', 'bigin', 'twenty', 'zoho', 'revops', 'gtm', 'customer'],
    hubspot: ['crm', 'revops', 'pipeline', 'deduplication', 'salesforce'],
    salesforce: ['crm', 'hubspot', 'pipedrive', 'zoho'],
    bigin: ['crm', 'zoho', 'hubspot', 'zoho crm'],
    twenty: ['crm', 'twenty crm', 'hubspot', 'graphql'],
    zoho: ['crm', 'bigin', 'hubspot', 'zoho flow'],
    n8n: ['make.com', 'make', 'zapier', 'integromat', 'workflow', 'automation', 'webhook', 'ipaas'],
    'make.com': ['n8n', 'zapier', 'integromat', 'workflow', 'automation'],
    zapier: ['n8n', 'make.com', 'integromat', 'workflow', 'automation'],
    metabase: ['looker', 'tableau', 'power bi', 'bi', 'analytics', 'dashboard', 'business intelligence'],
    looker: ['metabase', 'bi', 'analytics', 'dashboard'],
    postgresql: ['sql', 'postgres', 'relational database'],
    dbt: ['sql', 'data modeling', 'data modelling', 'semantic layer', 'elt']
};

function jdMentionsTerm(jdLower, jdTokens, term) {
    const t = String(term || '').toLowerCase();
    if (!t) return false;
    if (t.includes(' ')) return jdLower.includes(t);
    return jdTokens.has(t);
}

function proofTagMatchesJob(tag, jdLower, jdTokens) {
    const t = String(tag || '').toLowerCase();
    if (jdMentionsTerm(jdLower, jdTokens, t)) return true;
    for (const alias of PROOF_TAG_EQUIVALENTS[t] || []) {
        if (jdMentionsTerm(jdLower, jdTokens, alias)) return true;
    }
    for (const [canonical, aliases] of Object.entries(PROOF_TAG_EQUIVALENTS)) {
        if (!aliases.includes(t) && t !== canonical) continue;
        if (jdMentionsTerm(jdLower, jdTokens, canonical)) return true;
    }
    return false;
}

function termAliases(term) {
    const t = String(term || '').toLowerCase();
    const out = new Set([t, ...(PROOF_TAG_EQUIVALENTS[t] || [])]);
    for (const [canonical, aliases] of Object.entries(PROOF_TAG_EQUIVALENTS)) {
        if (aliases.includes(t)) out.add(canonical);
    }
    return [...out];
}

const PEOPLE_THEMES = /leadership|communication|training/;

function scoreProof(proof, jdText, jdTokens, profile) {
    const jd = String(jdText || '').toLowerCase();
    let score = 0;
    for (const tag of proof.tags || []) {
        if (proofTagMatchesJob(tag, jd, jdTokens)) score += 3;
    }
    if (jdTokens.has(String(proof.theme || '').toLowerCase())) score += 2;
    for (const tok of tokenize(`${proof.action} ${proof.result}`)) {
        if (jdTokens.has(tok) && !STOPWORDS.has(tok)) score += 0.25;
    }
    for (const tag of profile?.emphasis_tags || []) {
        const t = String(tag).toLowerCase();
        if ((proof.tags || []).some((pt) => pt.toLowerCase().includes(t) || t.includes(pt.toLowerCase()))) score += 2;
    }
    if (/coach|leadership|influence|mentor|people manager|line manager/i.test(jd) && /leadership|training/.test(proof.theme)) {
        score += 4;
    }
    if (/adoption|enablement|change management|stakeholder/i.test(jd) && PEOPLE_THEMES.test(proof.theme)) score += 3;
    return score;
}

/**
 * Score each profile from its own match_keywords and title_families (title hits weigh more than body hits).
 * Falls back to the profile flagged `default`, then the first one.
 */
function pickPositioningProfile(context, job) {
    const profiles = context.positioning_profiles || [];
    if (!profiles.length) return null;
    const title = String(job.title || '').toLowerCase();
    const desc = String(job.description || '').toLowerCase();
    const titleFamilies = detectTitleFamilies(job.title);
    let best = null;
    let bestScore = 0;
    for (const p of profiles) {
        let score = 0;
        for (const fam of p.title_families || []) {
            if (titleFamilies[0] === fam) score += 4;
            else if (titleFamilies.includes(fam)) score += 2;
        }
        for (const kw of p.match_keywords || []) {
            if (containsTerm(title, kw)) score += 3;
            if (containsTerm(desc, kw)) score += 1;
        }
        if (score > bestScore) {
            best = p;
            bestScore = score;
        }
    }
    return best || profiles.find((p) => p.default) || profiles[0];
}

function gapsForJob(context, job) {
    const hay = `${job.title || ''} ${job.description || ''}`;
    return (context.known_gaps || []).filter((g) => (g.use_when || []).some((w) => containsTerm(hay, w)));
}

/**
 * Pick verified proofs: the profile's required proofs first, then the best proof for each requirement
 * (most important first), then the generic ranking. Always keeps one people story when one exists.
 */
function selectProofs(context, jdText, max = 3, profile = null, coverage = null) {
    const jdTokens = tokenize(jdText);
    const ranked = context.proofs
        .filter((p) => p.verified)
        .map((p) => ({ proof: p, score: scoreProof(p, jdText, jdTokens, profile) }))
        .sort((a, b) => b.score - a.score);
    const byId = (id) => ranked.find((r) => r.proof.id === id)?.proof;
    const required = new Set(profile?.required_proofs || []);
    const picked = [];
    const add = (p) => {
        if (!p || picked.some((x) => x.id === p.id) || picked.length >= max) return;
        picked.push(p);
    };
    for (const id of required) add(byId(id));
    const cov = coverage || [];
    for (const c of cov.filter((x) => x.importance === 'high')) add(byId(c.proof_ids?.[0]));
    const mapped = new Set(cov.filter((x) => x.importance !== 'high').flatMap((x) => x.proof_ids || []));
    for (const r of ranked.filter((x) => mapped.has(x.proof.id))) add(r.proof);
    for (const r of ranked) add(r.proof);
    if (!picked.some((p) => PEOPLE_THEMES.test(p.theme))) {
        const people = ranked.find((r) => PEOPLE_THEMES.test(r.proof.theme))?.proof;
        if (people) {
            if (picked.length < max) picked.push(people);
            else {
                const idx = picked.map((p) => required.has(p.id)).lastIndexOf(false);
                if (idx >= 0) picked[idx] = people;
            }
        }
    }
    return picked.slice(0, max);
}

// ── Requirements and coverage ────────────────────────────────

const IMPORTANCE_ORDER = { high: 0, medium: 1, low: 2 };

function sortByImportance(list) {
    return [...list]
        .map((item, i) => ({ item, i }))
        .sort(
            (a, b) =>
                (IMPORTANCE_ORDER[a.item.importance] ?? 1) - (IMPORTANCE_ORDER[b.item.importance] ?? 1) || a.i - b.i
        )
        .map((x) => x.item);
}

/** "5 to 10 years" or "5 a 10 anos" asks for 5, so a range counts by its lower bound. */
function minYearsFromText(text) {
    const hits = [
        ...String(text || '').matchAll(/\b(\d{1,2})(?:\s*(?:-|–|to|a|até)\s*\d{1,2})?\s*\+?\s*(?:years|yrs|anos)\b/gi)
    ].map((m) => Number(m[1]));
    const plausible = hits.filter((n) => n > 0 && n <= 25);
    return plausible.length ? Math.max(...plausible) : null;
}

function keywordsFromText(text, max = 5) {
    const out = [];
    for (const tok of termTokens(text)) {
        if (STOPWORDS.has(tok) || GENERIC_JOB_TERMS.has(tok) || /^\d+$/.test(tok) || out.includes(tok)) continue;
        out.push(tok);
        if (out.length >= max) break;
    }
    return out;
}

const REQ_STRONG_RE =
    /\b(must|required|requirement|you have|you bring|you'll bring|experience (?:with|in|building)|proficien\w*|strong|expert\w*|deep|hands-on|track record|background in)\b/i;
const REQ_ACTION_RE = /\b(you will|you'll|responsib\w*|own|build|lead|design|ship|architect|manage|define)\b/i;
const REQ_OPTIONAL_RE = /\b(a plus|nice to have|nice-to-have|bonus|preferred|ideally|desirable)\b/i;
const REQ_NOISE_RE =
    /\b(benefits?|salary|equal opportunit\w*|we offer|perks?|vacation|holidays?|diversity|inclusive|visa|pension|insurance|about us|our story|apply now)\b/i;

/** Deterministic fallback when the model is unavailable: score posting lines by requirement wording. */
function extractRequirementsFallback(job) {
    const lines = String(job.description || '')
        .split(/\n+|(?<=[.!?;])\s+|\s*[•·▪]\s*/)
        .map((l) => l.replace(/^[\s\-*\d.)]+/, '').trim())
        .filter((l) => l.length >= 20 && l.length <= 320);
    const scored = lines
        .map((text, i) => {
            let score = 0;
            if (REQ_STRONG_RE.test(text)) score += 2;
            if (REQ_ACTION_RE.test(text)) score += 1;
            if (/[A-Z][a-z]+[A-Z]|\b[A-Z]{2,}\b|\b[A-Z][a-z]+\b(?!$)/.test(text.slice(1))) score += 1;
            if (REQ_NOISE_RE.test(text)) score -= 4;
            const optional = REQ_OPTIONAL_RE.test(text);
            if (optional) score -= 1;
            return { text, i, score, optional, keywords: keywordsFromText(text) };
        })
        .filter((r) => r.score >= -1 && r.keywords.length);
    const top = [...scored].sort((a, b) => b.score - a.score || a.i - b.i).slice(0, 6);
    const topIds = new Set(top.filter((r) => !r.optional).slice(0, 3).map((r) => r.i));
    return {
        requirements: top
            .sort((a, b) => a.i - b.i)
            .map((r) => ({
                text: r.text,
                importance: r.optional ? 'low' : topIds.has(r.i) ? 'high' : 'medium',
                keywords: r.keywords
            })),
        title_family: detectTitleFamilies(job.title)[0] || '',
        min_years: minYearsFromText(job.description),
        source: 'fallback'
    };
}

function buildExtractPrompt(job) {
    return `TASK: EXTRACT_REQUIREMENTS
Read this job posting and list what the employer actually asks for.

JOB: ${job.title} at ${job.company}
"""${String(job.description || '').substring(0, 7000)}"""

Rules:
- Up to 6 requirements, most important first. Skip benefits, perks, legal text and company marketing.
- importance: "high" for must-haves or the core of the role, "medium" otherwise, "low" for nice-to-haves.
- keywords: 2 to 5 lowercase terms copied from the posting (tools, domains, skills) that a letter covering this requirement would use.
- title_family: the job title family in plain words (for example "product manager", "engineer", "director").
- min_years: the largest "N+ years" figure the posting requires, or null.

Return ONLY JSON: {"requirements":[{"text":"","importance":"high","keywords":[]}],"title_family":"","min_years":null}`;
}

function normalizeRequirements(raw, job) {
    const list = Array.isArray(raw?.requirements) ? raw.requirements : [];
    const requirements = list
        .map((r) => {
            const text = String(r?.text || r || '').trim();
            const importance = ['high', 'medium', 'low'].includes(r?.importance) ? r.importance : 'medium';
            const given = Array.isArray(r?.keywords) ? r.keywords.map((k) => String(k).toLowerCase().trim()) : [];
            const keywords = [...new Set(given.filter((k) => k && !isGenericTerm(k)))].slice(0, 6);
            return { text, importance, keywords: keywords.length ? keywords : keywordsFromText(text) };
        })
        .filter((r) => r.text.length >= 5)
        .slice(0, 6);
    const years = Number(raw?.min_years);
    const fromText = minYearsFromText(job.description);
    return {
        requirements,
        title_family: String(raw?.title_family || '').trim(),
        min_years: fromText ?? (Number.isFinite(years) && years > 0 && years <= 25 ? years : null),
        source: 'llm'
    };
}

async function extractRequirements(job, deps = {}) {
    if (deps.extract === false) return extractRequirementsFallback(job);
    const complete = deps.complete || defaultComplete;
    try {
        const raw = parseJsonLoose(
            await complete(buildExtractPrompt(job), 'You extract hiring requirements from job postings as JSON.')
        );
        const parsed = normalizeRequirements(raw, job);
        if (parsed.requirements.length) return parsed;
    } catch (err) {
        console.warn('[COVER LETTER] Requirement extraction fell back:', err.message);
    }
    return extractRequirementsFallback(job);
}

function scoreRequirementProof(req, proof) {
    const hay = `${req.text} ${(req.keywords || []).join(' ')}`.toLowerCase();
    const hayTokens = tokenize(hay);
    const proofText = `${(proof.tags || []).join(' ')} ${proof.theme} ${proof.situation} ${proof.action} ${proof.result}`.toLowerCase();
    let score = 0;
    for (const tag of proof.tags || []) {
        if (proofTagMatchesJob(tag, hay, hayTokens)) score += 3;
    }
    for (const kw of req.keywords || []) {
        if (kw.length > 2 && !isGenericTerm(kw) && termAliases(kw).some((a) => containsTerm(proofText, a))) score += 2;
    }
    return score;
}

function cvSkillList(cv) {
    const skills = Array.isArray(cv?.hard_skills) ? cv.hard_skills : Object.values(cv?.hard_skills || {}).flat();
    return skills.map((s) => String(s).toLowerCase()).filter(Boolean);
}

/**
 * Map every requirement to the verified proofs that back it, then to a CV skill, then to a known gap,
 * or mark it uncovered.
 */
function buildCoverageMap(context, requirements, gaps = [], cv = null) {
    const proofs = (context.proofs || []).filter((p) => p.verified);
    const skills = cvSkillList(cv);
    return (requirements || []).map((req) => {
        const hay = `${req.text} ${(req.keywords || []).join(' ')}`.toLowerCase();
        const proofIds = proofs
            .map((p) => ({ id: p.id, score: scoreRequirementProof(req, p) }))
            .filter((x) => x.score >= 3)
            .sort((a, b) => b.score - a.score)
            .slice(0, 2)
            .map((x) => x.id);
        const gap =
            gaps.find((g) => [...(g.use_when || []), ...(g.keywords || [])].some((w) => containsTerm(hay, w))) ||
            (/\b\d{1,2}\s*\+?\s*(?:years|yrs|anos)\b/i.test(req.text) ? gaps.find((g) => g.title_gap) : null);
        const cvSkills = proofIds.length
            ? []
            : skills.filter((s) =>
                  (req.keywords || []).some((k) => !isGenericTerm(k) && termAliases(k).some((a) => containsTerm(s, a) || s === a))
              );
        return {
            requirement: req.text,
            importance: req.importance,
            keywords: req.keywords || [],
            proof_ids: proofIds,
            cv_skills: cvSkills.slice(0, 4),
            gap_id: gap?.id || null,
            status: proofIds.length ? 'proof' : cvSkills.length ? 'cv' : gap ? 'gap' : 'uncovered'
        };
    });
}

/** Terms an opening must reuse to be specific: requirement keywords, title words, proper nouns and repeated JD words. */
function jobSpecificTerms(job, requirements) {
    const company = String(job.company || '').toLowerCase();
    const terms = new Set();
    const push = (t) => {
        const term = String(t || '').toLowerCase().trim();
        if (term.length < 2 || isGenericTerm(term) || (company && (term === company || company.includes(term)))) return;
        terms.add(term);
    };
    for (const r of requirements?.requirements || []) for (const k of r.keywords || []) push(k);
    for (const t of termTokens(job.title)) push(t);
    const desc = String(job.description || '');
    for (const m of desc.matchAll(/(?<![.!?:]\s)(?<!^)\b([A-Z][a-zA-Z0-9+#]*[a-z0-9+#][a-zA-Z0-9+#]*(?:\s+[A-Z][a-zA-Z0-9+#]+){0,2})/gm)) {
        push(m[1]);
    }
    for (const m of desc.matchAll(/\b([A-Z]{2,6}s?)\b/g)) push(m[1]);
    const freq = {};
    for (const t of termTokens(desc)) {
        if (t.length >= 4 && !STOPWORDS.has(t) && !GENERIC_JOB_TERMS.has(t)) freq[t] = (freq[t] || 0) + 1;
    }
    for (const [t, n] of Object.entries(freq)) if (n >= 2) push(t);
    return [...terms];
}

// ── Title honesty ────────────────────────────────────────────

const TITLE_FAMILIES = [
    { id: 'executive', label: 'Director / Head of / VP', re: /\b(head of|director|vice president|vp|chief|cto|cpo|coo)\b/i },
    { id: 'principal', label: 'Principal / Staff', re: /\b(principal|staff)\b/i },
    { id: 'product_manager', label: 'Product Manager', re: /\b(product (?:manager|owner|lead|management)|pm)\b/i },
    { id: 'engineering_manager', label: 'Engineering Manager', re: /\bengineering manager\b/i },
    { id: 'architect', label: 'Architect', re: /\barchitect\b/i },
    { id: 'engineer', label: 'Engineer', re: /\b(engineer|developer|programmer|swe)\b/i },
    { id: 'lead', label: 'Lead', re: /\blead\b/i },
    { id: 'analyst', label: 'Analyst', re: /\banalyst\b/i },
    { id: 'designer', label: 'Designer', re: /\bdesigner\b/i },
    { id: 'consultant', label: 'Consultant', re: /\b(consultant|advisor)\b/i },
    { id: 'operations', label: 'Operations', re: /\b(operations|revops|salesops|ops)\b/i }
];

function detectTitleFamilies(title) {
    return TITLE_FAMILIES.filter((f) => f.re.test(String(title || ''))).map((f) => f.id);
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

function parsePeriod(period, now) {
    const parts = String(period || '').split(/\s*[\u2013\u2014-]\s*|\s+to\s+/i);
    const parseOne = (s, isEnd) => {
        if (!s) return null;
        if (/present|current|now|atual|presente/i.test(s)) return now;
        const m = s.match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/);
        if (m && MONTHS[m[1].toLowerCase()] != null) return new Date(Number(m[2]), MONTHS[m[1].toLowerCase()], 1);
        const y = s.match(/(\d{4})/);
        return y ? new Date(Number(y[1]), isEnd ? 11 : 0, 1) : null;
    };
    const start = parseOne(parts[0], false);
    const end = parseOne(parts[1] || parts[0], true);
    return start && end && end >= start ? { start, end } : null;
}

function mergedYears(intervals) {
    const sorted = intervals.filter(Boolean).sort((a, b) => a.start - b.start);
    let total = 0;
    let cur = null;
    for (const iv of sorted) {
        if (!cur || iv.start > cur.end) {
            if (cur) total += cur.end - cur.start;
            cur = { ...iv };
        } else if (iv.end > cur.end) cur.end = iv.end;
    }
    if (cur) total += cur.end - cur.start;
    return Math.round((total / (365.25 * 24 * 3600 * 1000)) * 10) / 10;
}

function careerRoles(cv, now) {
    return (cv?.experience || [])
        .map((e) => ({ role: String(e.role || e.title || ''), families: detectTitleFamilies(e.role || e.title), period: parsePeriod(e.period, now) }))
        .filter((r) => r.role);
}

/**
 * Compare the job's title family and "N+ years" with real CV roles. A mismatch makes the matching
 * known_gaps framing mandatory; without a gap entry the letter only has to avoid implying the title.
 */
function checkTitleHonesty(context, job, requirements, cv, now = new Date()) {
    const roles = careerRoles(cv, now);
    const family = detectTitleFamilies(job.title)[0] || detectTitleFamilies(requirements?.title_family)[0] || null;
    const familyDef = TITLE_FAMILIES.find((f) => f.id === family);
    const base = { status: 'unknown', family, family_label: familyDef?.label || null, min_years: requirements?.min_years || null };
    if (!roles.length) return { ...base, gaps: [], required: [], warnings: [], candidate_years: null };

    const careerYears = mergedYears(roles.map((r) => r.period));
    const familyRoles = family ? roles.filter((r) => r.families.includes(family)) : [];
    const titleGap = Boolean(family) && !familyRoles.length;
    const relevantYears = family && familyRoles.length ? mergedYears(familyRoles.map((r) => r.period)) : careerYears;
    const yearsGap = Boolean(base.min_years) && base.min_years > relevantYears + 0.25;
    const gapEntries = (context.known_gaps || []).filter((g) => family && (g.title_families || []).includes(family));
    const warnings = [];
    if ((titleGap || yearsGap) && !gapEntries.length) {
        warnings.push(
            titleGap
                ? `The job asks for a ${familyDef.label} title you have not held, and known_gaps has no entry for it. Add one so the letter can address it; until then the letter only avoids implying the title.`
                : `The job asks for ${base.min_years}+ years and the CV shows about ${relevantYears}. Add a known_gaps entry with approved framing for this.`
        );
    }
    return {
        ...base,
        status: titleGap || yearsGap ? 'gap' : 'ok',
        title_gap: titleGap,
        years_gap: yearsGap,
        candidate_years: relevantYears,
        career_years: careerYears,
        gaps: titleGap || yearsGap ? gapEntries.map((g) => ({ ...g, title_gap: true })) : [],
        required: titleGap || yearsGap ? gapEntries.map((g) => ({ gap_id: g.id, text: g.approved_framing })) : [],
        warnings
    };
}

function mergeGaps(...lists) {
    const out = [];
    for (const g of lists.flat()) {
        const idx = out.findIndex((x) => x.id === g.id);
        if (idx >= 0) out[idx] = { ...out[idx], ...g };
        else out.push(g);
    }
    return out;
}

// ── Company brief (per application) ──────────────────────────

function briefMissingFields(brief) {
    return BRIEF_FIELDS.filter((k) => !String(brief?.[k] || '').trim());
}

function buildBriefPrompt(job, context, scoutNotes) {
    const profile = pickPositioningProfile(context, job);
    const proofs = selectProofs(context, `${job.title} ${job.description}`, 3, profile);
    return `Draft a "why this company" brief for a cover letter. The candidate will review and edit it before any letter is written.

JOB: ${job.title} at ${job.company}
JOB DESCRIPTION:
"""${String(job.description || '').substring(0, 7000)}"""
${scoutNotes ? `\nRESEARCH NOTES:\n${String(scoutNotes).substring(0, 2000)}\n` : ''}
CANDIDATE PROOFS MOST RELEVANT TO THIS ROLE:
${proofs.map((p) => `- ${p.action} ${p.result}`).join('\n')}

Write three short fields in English (1 to 3 sentences each):
- attraction: candidate-led angle (what YOU want next that this role enables). Mention the company only briefly; do not repeat their marketing scale back to them.
- method_fit: where the candidate's method and proofs apply to their context (honest gaps allowed).
- first_90_days: concrete first steps using the posting's own terms; start with the people the role serves (customers, users or internal teams named in the JD), name partner teams or systems the JD mentions, then 2 or 3 measurable priorities. Avoid "analyze trends" or "align cross-functional squads" boilerplate.
- gaps: list of things the candidate should add personally (e.g. why they care about this product), because the posting does not say.

No dashes inside sentences. Do not invent facts about the company.
Return ONLY JSON: {"attraction":"","method_fit":"","first_90_days":"","gaps":[]}`;
}

async function draftCompanyBrief(job, deps = {}) {
    const complete = deps.complete || defaultComplete;
    const context = deps.context || loadContext(deps.dir || CONTEXT_DIR);
    const raw = parseJsonLoose(
        await complete(
            buildBriefPrompt(job, context, deps.scoutNotes),
            'You help a candidate prepare a specific, honest cover letter brief.'
        )
    );
    const brief = {};
    for (const k of BRIEF_FIELDS) brief[k] = normalizeDashes(String(raw[k] || '').trim());
    return {
        brief,
        gaps: Array.isArray(raw.gaps) ? raw.gaps.map(String).slice(0, 6) : [],
        suggested: true
    };
}

// ── Guards ───────────────────────────────────────────────────

const CLICHE_RE =
    /\b(passionate|passion for|team player|dynamic (?:individual|professional|person|self|team player)|highly motivated|results[\s-]driven|self[\s-]starter|go[\s-]getter|hard[\s-]?working|think outside the box|synerg\w*|rockstar|ninja|i am writing to (?:express|apply)|perfect fit|dream job|invest my potential|drew me to the|technical opportunity that drew)\b/i;

const GENERIC_FILLER_RE =
    /\b(leverag\w*|unlock\w*|in today's fast[\s-]paced\w*|i am confident that|align(?:s|ed)? with your mission|exceptional foundation|direct my focus)\b/i;

const WEAK_OPENING_RE =
    /\b(?:building|delivering|creating)\s+[\w\s,]{8,80}\s+is a (?:technical )?opportunity that drew me\b/i;

const WEAK_CLOSING_RE = /\b(available to discuss how my background|look forward to discussing how my experience)\b/i;

const COMPANY_BROCHURE_OPENING_RE = /\bbecause\s+[\w&.'\s]{0,60}\s+operates\b/i;

const OVERCLAIM_FIT_RE = /\bdirectly matches my background\b/i;

const DOUBLE_I_HAVE_NOT_RE = /\bI have not\b[\s\S]{0,500}\bI have not\b/i;

const OPENING_GAP_RE = /\b(I have not|I haven't|is new to me|I lack|no direct experience|não tenho experiência)\b/i;

const CLOSE_VERBS = {
    en: /\b(discuss|explore|welcome|conversation|talk about|hear your|walk you through)\b/i,
    'pt-PT': /\b(discutir|conversa|explorar|falar|apresentar|gostaria)\w*/i
};

const METRIC_WORDS_RE = /\b(forty|fifty|fifty-five|thirty|twenty|eighty|ninety|hundred)\b/gi;

const ABSOLUTES_RE =
    /\b(total security|complete security|fully secure|100% secure|fully trusts?|complete trust|absolute trust|zero risk|never fails?|always delivers?)\b/i;

const NUMBER_WORDS = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten' };
const WORD_TO_NUM = Object.fromEntries(Object.entries(NUMBER_WORDS).map(([d, w]) => [w, d]));
const NUM_TOKEN = '(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten)';

function normalizeDashes(text) {
    return String(text || '')
        .replace(/[\u2010\u2011]/g, '-')
        .replace(/[\u00a0\u202f]/g, ' ')
        .replace(/(\d)\s+([MK])(?=-|\s|$)/g, '$1$2')
        .replace(/\s*[\u2014\u2015]\s*/g, ', ')
        .replace(/\s+[\u2013-]\s+/g, ', ')
        .replace(/\u2013/g, '-')
        .replace(/,\s*,/g, ',')
        .replace(/,\s*\./g, '.')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

function extractClaimedNumbers(text) {
    const nums =
        String(text || '')
            .replace(/(\d),(\d{3})/g, '$1$2')
            .match(/\d+(?:\.\d+)?/g) || [];
    return [...new Set(nums.filter((n) => parseFloat(n) >= 10 && !/^(19|20)\d{2}$/.test(n)))];
}

function foreignNumbers(text, corpus) {
    const norm = String(corpus || '').replace(/(\d),(\d{3})/g, '$1$2');
    return extractClaimedNumbers(text).filter((n) => !numberRe(n).test(norm));
}

/** Patterns like "50+ employees" or "4 people" from unverified facts, so the letter cannot state them as numbers. */
function unverifiedNumberPatterns(context) {
    const patterns = [];
    for (const fact of unverifiedFacts(context)) {
        for (const m of String(fact.text).matchAll(new RegExp(`(${NUM_TOKEN})\\+?\\s+(?:[a-z]+\\s+){0,2}?([a-z]{3,})`, 'gi'))) {
            const raw = String(m[1]).toLowerCase();
            const num = WORD_TO_NUM[raw] || raw;
            const noun = m[2].toLowerCase().replace(/s$/, '');
            const numAlt = NUMBER_WORDS[num] ? `(?:${num}|${NUMBER_WORDS[num]})` : num;
            patterns.push({
                fact: fact.id,
                re: new RegExp(`\\b${numAlt}\\+?\\s+(?:[a-z-]+\\s+){0,3}${noun}`, 'i')
            });
        }
    }
    return patterns;
}

function letterBody(letter) {
    return (letter.paragraphs || []).join('\n\n');
}

function countWords(text) {
    return String(text || '')
        .split(/\s+/)
        .filter(Boolean).length;
}

function countMetricClaims(body) {
    const digitHits =
        String(body).match(/\b~?\d+(?:\.\d+)?\s*(?:%|k|\+)?|\b\d+\s*(?:hours|days|projects|people|staff)\b/gi) || [];
    const wordHits = String(body).match(METRIC_WORDS_RE) || [];
    return digitHits.length + wordHits.length;
}

function hasNumber(paragraph) {
    return /\d/.test(String(paragraph || '').replace(/\b(19|20)\d{2}\b/g, ''));
}

function looksPortuguese(text) {
    const hits = String(text || '').match(/\b(que|não|para|com|uma|também|empresa|equipa)\b/gi) || [];
    return hits.length > 4;
}

function looksEnglish(text) {
    const hits = String(text || '').match(/\b(the|and|with|that|have|this|which|my|our)\b/gi) || [];
    return hits.length > 6;
}

function nonDisclosableNumbers(context) {
    const nums = new Set();
    for (const p of context.proofs || []) {
        if (p.measurement?.disclosable === false) {
            for (const n of extractClaimedNumbers(`${p.situation} ${p.action} ${p.result}`)) nums.add(n);
        }
    }
    return nums;
}

function requirementCoveredInText(req, text) {
    return (req.keywords || []).some((k) => !isGenericTerm(k) && termAliases(k).some((a) => containsTerm(text, a)));
}

function titleImplicationRe(family) {
    const def = TITLE_FAMILIES.find((f) => f.id === family);
    if (!def) return null;
    return new RegExp(
        `\\b(?:as an?|i am an?|i'm an?|i have been an?|i've been an?|worked as an?|my (?:role|work|years|time|tenure|experience) as an?)\\s+(?:[a-z-]+\\s+){0,2}?${def.re.source}`,
        'i'
    );
}

function framingPresent(framing, body) {
    const words = [...new Set(termTokens(framing).filter((t) => !STOPWORDS.has(t)))];
    if (!words.length) return true;
    const bodyTokens = tokenize(body);
    return words.filter((w) => bodyTokens.has(w)).length / words.length >= 0.6;
}

function safeRegex(pattern, flags) {
    try {
        return new RegExp(pattern, flags || 'i');
    } catch {
        return null;
    }
}

function sanitizeLetter(letter) {
    return {
        greeting: normalizeDashes(letter.greeting || 'Dear team,'),
        paragraphs: (letter.paragraphs || []).map(normalizeDashes).filter(Boolean),
        closing: normalizeDashes(letter.closing || 'Kind regards,'),
        signature: normalizeDashes(letter.signature || '')
    };
}

/**
 * Deterministic checks. Hard issues are truth and relevance rules (they block approval in the UI);
 * soft issues are style rules (they trigger a rewrite, then remain as warnings).
 */
function runGuards(letter, opts = {}) {
    const { context, corpus, company, wordRange, jobDescription, profile, requirements, titleCheck } = opts;
    const language = opts.language || 'en';
    const en = language === 'en';
    const paragraphs = (letter.paragraphs || []).filter((p) => String(p).trim());
    const body = letterBody(letter);
    const opening = paragraphs[0] || '';
    const closingPara = paragraphs.at(-1) || '';
    const issues = [];
    const add = (rule, severity, message) => issues.push({ rule, severity, message });
    const [minWords, maxWords] = wordRange || context.tone?.word_range || [250, 350];
    const version = opts.version || (maxWords <= 180 ? 'short' : 'full');
    const short = version === 'short';
    const limits = profile?.limits || {};
    const words = countWords(body);

    const [minParas, maxParas] = short ? [2, 4] : limits.paragraph_range || context.tone?.paragraph_range || [4, 7];
    if (paragraphs.length < minParas || paragraphs.length > maxParas) {
        add(
            'structure_paragraphs',
            'soft',
            short
                ? `Short letters need ${minParas} to ${maxParas} paragraphs (found ${paragraphs.length}).`
                : `Use ${minParas} to ${maxParas} separate paragraphs in the JSON paragraphs array (found ${paragraphs.length}). One idea per paragraph, not a wall of text.`
        );
    }
    if (words < minWords || words > maxWords) {
        const target = Math.round((minWords + maxWords) / 2);
        const fix = words < minWords ? `add about ${target - words} words` : `cut about ${words - target} words`;
        add('D1_length', 'hard', `Body has ${words} words; it must be between ${minWords} and ${maxWords} (${fix}).`);
    }

    const metrics = countMetricClaims(body);
    const maxMetrics = short ? 2 : 4;
    if (metrics > maxMetrics) {
        add('metrics_total', 'soft', `Too many numeric claims (${metrics}); keep at most ${maxMetrics} metrics you can defend in an interview.`);
    }
    const maxNumericParas = short ? Math.min(limits.max_numeric_paragraphs ?? 2, 2) : limits.max_numeric_paragraphs ?? 2;
    const numericParas = paragraphs.filter(hasNumber).length;
    if (numericParas > maxNumericParas) {
        add('C1_numeric_paragraphs', 'soft', `Numbers appear in ${numericParas} paragraphs; keep them to at most ${maxNumericParas}.`);
    }
    if (en) {
        const maxIOpeners = limits.max_i_openers ?? 2;
        const iOpeners = paragraphs.filter((p) => /^I\b/.test(String(p).trim())).length;
        if (iOpeners > maxIOpeners) {
            add('C2_i_openers', 'soft', `${iOpeners} paragraphs start with "I"; start at most ${maxIOpeners} that way and vary the rest.`);
        }
    }
    const maxParaWords = limits.max_paragraph_words ?? 90;
    paragraphs.forEach((p, i) => {
        const n = countWords(p);
        if (n > maxParaWords) add('C3_paragraph_length', 'soft', `Paragraph ${i + 1} has ${n} words; keep every paragraph at ${maxParaWords} words or fewer.`);
    });

    if (en) {
        const cliche = body.match(CLICHE_RE);
        if (cliche) add('C4_cliche', 'soft', `Remove the cliche "${cliche[0]}".`);
        const filler = body.match(GENERIC_FILLER_RE);
        if (filler) add('C4_filler', 'soft', `Remove the AI-sounding filler "${filler[0]}".`);
        if (WEAK_OPENING_RE.test(body)) {
            add('opening_weak', 'soft', 'Rewrite the opening: start with "I am applying for [title] because..." linking your track record to their product, not "Building X drew me".');
        }
        if (WEAK_CLOSING_RE.test(body)) {
            add('closing_generic', 'soft', 'Replace the generic close with one specific topic from the job description you want to explore in an interview.');
        }
        if (OVERCLAIM_FIT_RE.test(body)) {
            add('overclaim_fit', 'soft', 'Remove "directly matches my background"; use honest gap framing where needed.');
        }
    }
    if (COMPANY_BROCHURE_OPENING_RE.test(opening)) {
        add('C5_brochure_opening', 'soft', 'Opening praises the company scale; lead with your angle (what you built and want next), not "Company operates at...".');
    }
    if (OPENING_GAP_RE.test(opening)) {
        add('opening_gap', 'soft', 'Paragraph 1 must be your angle only; move gaps to later paragraphs after the proofs.');
    }
    if (DOUBLE_I_HAVE_NOT_RE.test(body)) {
        add('double_gap', 'soft', 'Do not use two "I have not" sentences; give each gap one short approved sentence after the proofs.');
    }

    const jobTerms = opts.jobTerms || (jobDescription ? jobSpecificTerms({ title: opts.jobTitle, description: jobDescription, company }, requirements) : []);
    if (!short && jobTerms.length) {
        const closeOk =
            closingPara.length >= 40 &&
            (CLOSE_VERBS[language] || CLOSE_VERBS.en).test(closingPara) &&
            jobTerms.some((t) => containsTerm(closingPara, t));
        if (!closeOk) {
            add('closing_interview_topic', 'soft', 'The last paragraph must propose one specific interview topic using a term from the job description.');
        }
    }

    for (const phrase of context.banned_phrases || []) {
        if (phrase && body.toLowerCase().includes(String(phrase).toLowerCase())) {
            add('C4_banned_phrase', 'soft', `Remove banned phrase: "${phrase}".`);
        }
    }
    const priv = body.match(PRIVATE_REASON_RE);
    if (priv) add('private_reason', 'hard', `Remove negative framing about the current employer ("${priv[0]}").`);
    const abs = body.match(ABSOLUTES_RE);
    if (abs) add('absolute_claim', 'soft', `Avoid the absolute claim "${abs[0]}".`);

    const foreign = foreignNumbers(body, corpus);
    if (foreign.length) {
        const hidden = nonDisclosableNumbers(context);
        const fromHidden = foreign.filter((n) => hidden.has(n));
        const other = foreign.filter((n) => !hidden.has(n));
        if (fromHidden.length) {
            add('A2_not_disclosable', 'hard', `These numbers come from measurements marked not disclosable: ${fromHidden.join(', ')}. Describe them qualitatively.`);
        }
        if (other.length) add('A1_unsourced_number', 'hard', `These numbers are not in the verified sources: ${other.join(', ')}.`);
    }
    for (const p of unverifiedNumberPatterns(context)) {
        if (p.re.test(body)) add('A1_unverified_fact', 'hard', `The figure in fact "${p.fact}" is unverified; use qualitative wording.`);
    }
    const sentences = splitSentences(body);
    for (const proof of context.proofs || []) {
        const q = proof.measurement?.qualifier;
        if (!q?.numbers?.length || !q?.words?.length) continue;
        for (const n of q.numbers) {
            for (const s of sentences.filter((x) => numberRe(n).test(x))) {
                if (!q.words.some((w) => new RegExp(`\\b${escapeRe(w)}`, 'i').test(s))) {
                    add('A3_qualifier', 'hard', `The number ${n} (${proof.id}) needs the qualifier "${q.words.join('" or "')}" in the same sentence.`);
                }
            }
        }
    }

    if (titleCheck?.status === 'gap') {
        const implies = titleCheck.title_gap && titleImplicationRe(titleCheck.family);
        if (implies && implies.test(body)) {
            add('A5_title_implied', 'hard', `Do not imply you have held a ${titleCheck.family_label} title; use the approved gap framing instead.`);
        }
        if (!short) {
            for (const r of titleCheck.required || []) {
                if (r.text && !framingPresent(r.text, body)) {
                    add('A5_gap_framing', 'hard', `Include the approved framing for "${r.gap_id}": "${splitSentences(r.text)[0]}"`);
                }
            }
        }
    }
    if (titleCheck?.candidate_years != null) {
        for (const m of body.matchAll(/\b(\d{1,2})\s*\+?\s*(?:years|anos)\b/gi)) {
            if (Number(m[1]) > Math.ceil(titleCheck.career_years ?? titleCheck.candidate_years)) {
                add('A5_years_claim', 'hard', `"${m[0]}" claims more years than the CV shows (about ${titleCheck.career_years}).`);
            }
        }
    }

    const topReqs = sortByImportance(requirements?.requirements || []).slice(0, 3);
    if (topReqs.length >= 2) {
        const needed = short ? 1 : 2;
        const covered = topReqs.filter((r) => requirementCoveredInText(r, body));
        if (covered.length < needed) {
            const missing = topReqs.filter((r) => !covered.includes(r)).map((r) => `"${r.text}"`);
            add('B1_top_requirements', 'hard', `Explicitly address at least ${needed} of the top 3 requirements; missing: ${missing.join('; ')}.`);
        }
    }
    if (company && !new RegExp(escapeRe(company), 'i').test(opening)) {
        add('B2_opening_company', 'hard', `The opening paragraph must name ${company} and say why this company specifically.`);
    }
    if (jobTerms.length >= 2) {
        const used = jobTerms.filter((t) => containsTerm(opening, t));
        if (used.length < 2) {
            add('B2_opening_specific', 'hard', `The opening must use at least 2 terms from this job (for example: ${jobTerms.slice(0, 6).join(', ')}); a company name alone is not specific.`);
        }
    }

    if (/[\u2014\u2013]|\s-\s/.test(body)) add('dashes', 'hard', 'Remove dashes inside sentences.');
    if (en && looksPortuguese(body)) add('D2_language', 'hard', 'Write the whole letter in English.');
    if (language === 'pt-PT' && looksEnglish(body)) add('D2_language', 'hard', 'Write the whole letter in European Portuguese (pt-PT).');

    for (const g of context.custom_guards || []) {
        if (g.profiles?.length && !g.profiles.includes(profile?.id)) continue;
        if (g.languages?.length && !g.languages.includes(language)) continue;
        if (g.when_jd_matches && !safeRegex(g.when_jd_matches)?.test(String(jobDescription || ''))) continue;
        if (g.when_body_matches && !safeRegex(g.when_body_matches)?.test(body)) continue;
        const re = safeRegex(g.pattern, g.flags);
        if (!re) continue;
        const target = g.scope === 'opening' ? opening : g.scope === 'closing' ? closingPara : body;
        const hit = re.test(target);
        if ((g.mode === 'require' && !hit) || (g.mode !== 'require' && hit)) {
            add(`custom:${g.id}`, g.severity === 'hard' ? 'hard' : 'soft', g.message);
        }
    }

    const unique = issues.filter((x, i) => issues.findIndex((y) => y.message === x.message) === i);
    return { violations: unique.map((x) => x.message), issues: unique, words };
}

// ── Critic ───────────────────────────────────────────────────

function buildCriticPrompt({ job, brief, requirements, drafts, context, proofs, tailoredCv, gaps }) {
    const sources = [
        `- Positioning: ${context.identity.positioning} ${context.identity.growth_goal || ''}`,
        ...context.current_situation.facts.filter((f) => f.verified).map((f) => `- ${f.text}`),
        ...proofs.map((p) => `- ${p.situation} ${p.action} ${p.result}`),
        ...(context.why_move?.positive_framings || []).map((f) => `- Approved motivation sentence: ${f}`),
        ...(gaps || []).flatMap((g) =>
            [g.approved_framing, g.portfolio_framing, g.adoption_framing].filter(Boolean).map((t) => `- Approved gap framing: ${t}`)
        )
    ].join('\n');
    const letters = Object.entries(drafts)
        .map(([v, l]) => `VERSION ${v}:\n"""${l.paragraphs.join('\n\n')}"""`)
        .join('\n\n');
    return `TASK: CRITIC_REVIEW
You review cover letters before a candidate sees them. Be strict and concrete.

JOB: ${job.title} at ${job.company}
JOB DESCRIPTION:
"""${String(job.description || '').substring(0, 5000)}"""

BRIEF (confirmed by the candidate): ${brief.attraction} ${brief.method_fit} ${brief.first_90_days}

TOP REQUIREMENTS:
${sortByImportance(requirements || []).slice(0, 6).map((r, i) => `${i + 1}. [${r.importance}] ${r.text}`).join('\n') || '(none)'}

VERIFIED SOURCES (the only allowed claims about the candidate, plus the CV below):
${sources}
${cvGroundingText(tailoredCv).substring(0, 2500)}

${letters}

For each version list:
- generic_sentences: sentences that would fit any company or any candidate (filler, praise not tied to a detail in the job description).
- unsupported_claims: statements about the candidate or the company not backed by the sources, the job description or the brief (invented products, funding, news, tools, results).
- uncovered_requirements: top requirements the letter does not address at all.
- sar_overuse: true if the Situation, Action, Result pattern is used in more than two paragraphs.
Quote sentences exactly. Leave lists empty when there is nothing to report.

Return ONLY JSON: {"reviews":[{"version":"full","generic_sentences":[],"unsupported_claims":[],"uncovered_requirements":[],"sar_overuse":false}]}`;
}

function buildLengthPrompt({ letter, range, words, language, proofs, context }) {
    const [min, max] = range;
    const target = Math.round((min + max) / 2);
    const sources = [
        ...context.current_situation.facts.filter((f) => f.verified).map((f) => `- ${f.text}`),
        ...proofs.map((p) => `- ${p.situation} ${p.action} ${p.result}`)
    ].join('\n');
    const task =
        words < min
            ? `Expand it by about ${target - words} words: develop the existing points with concrete detail from the sources (what was done, how, for whom). Do not add new numbers, tools, employers or claims.`
            : `Shorten it by about ${words - target} words without losing the opening, the proofs or the closing interview topic.`;
    return `TASK: ADJUST_LENGTH
The cover letter below has ${words} words; it must have between ${min} and ${max} words (aim for about ${target}).
${task}
Keep the same paragraph order, the same language (${language === 'pt-PT' ? 'European Portuguese' : 'English'}), every paragraph under 90 words, and no dashes inside sentences.

SOURCES (the only allowed facts):
${sources}

LETTER PARAGRAPHS:
${JSON.stringify(letter.paragraphs)}

Return ONLY JSON: {"paragraphs":["..."]}`;
}

/** One focused expand-or-trim call for a version still out of range; kept only if it lowers deterministic hard issues. */
async function repairLength({ letter, result, guardOpts, range, language, proofs, context, complete, defaults }) {
    try {
        const raw = parseJsonLoose(
            await complete(
                buildLengthPrompt({ letter, range, words: result.words, language, proofs, context }),
                'You edit cover letters to a target length without adding facts. You return JSON only.'
            )
        );
        if (!Array.isArray(raw?.paragraphs) || !raw.paragraphs.length) return null;
        const next = sanitizeLetter({ ...defaults, paragraphs: raw.paragraphs.map(String) });
        const nextResult = runGuards(next, guardOpts);
        const hard = (r) => r.issues.filter((i) => i.severity === 'hard' && i.source !== 'critic').length;
        return hard(nextResult) < hard(result) ? { letter: next, result: nextResult } : null;
    } catch (err) {
        console.warn('[COVER LETTER] Length repair skipped:', err.message);
        return null;
    }
}

function criticIssuesFromRaw(raw, versions) {
    const reviews = Array.isArray(raw?.reviews) ? raw.reviews : [{ version: versions[0], ...(raw || {}) }];
    const out = Object.fromEntries(versions.map((v) => [v, []]));
    const list = (x) => (Array.isArray(x) ? x : []).map((s) => String(s?.sentence || s?.text || s).trim()).filter(Boolean).slice(0, 4);
    for (const r of reviews) {
        const v = versions.includes(r?.version) ? r.version : versions[0];
        const push = (rule, severity, message) => out[v].push({ rule, severity, message, source: 'critic' });
        for (const s of list(r.generic_sentences)) push('C5_generic_sentence', 'soft', `Make this sentence specific to the job or cut it: "${s}"`);
        for (const s of list(r.unsupported_claims)) push('A4_unsupported_claim', 'hard', `Remove or ground this unsupported claim: "${s}"`);
        for (const s of list(r.uncovered_requirements)) push('B1_critic_uncovered', 'soft', `The letter does not address this requirement: "${s}"`);
        if (r.sar_overuse === true) push('C6_sar_overuse', 'soft', 'Vary the structure: the Situation, Action, Result pattern appears in more than two paragraphs.');
    }
    return out;
}

async function runCritic(args, complete, versions) {
    try {
        const raw = parseJsonLoose(
            await complete(buildCriticPrompt(args), 'You are a strict, factual reviewer of cover letters. You return JSON only.')
        );
        return { ran: true, issues: criticIssuesFromRaw(raw, versions) };
    } catch (err) {
        console.warn('[COVER LETTER] Critic skipped:', err.message);
        return { ran: false, issues: Object.fromEntries(versions.map((v) => [v, []])) };
    }
}

// ── Writer ───────────────────────────────────────────────────

function writerContextView(context) {
    return {
        candidate_name: context.candidate_name,
        identity: context.identity,
        current_employer: context.current_situation.employer,
        employer_framing: context.current_situation.framing,
        verified_facts: context.current_situation.facts.filter((f) => f.verified).map((f) => f.text),
        positive_framings_for_moving: context.why_move.positive_framings
    };
}

function cvGroundingText(tailoredCv) {
    if (!tailoredCv) return '';
    const exp = (tailoredCv.experience || [])
        .map((e) => `${e.role} at ${e.company} (${e.period || ''}):\n${(e.bullets || []).map((b) => `- ${b}`).join('\n')}`)
        .join('\n');
    return [tailoredCv.target_headline, tailoredCv.summary, exp].filter(Boolean).join('\n').substring(0, 5000);
}

function formatProofsForPrompt(proofs) {
    return proofs
        .map((p, i) => {
            const m = p.measurement;
            let measureNote = '';
            if (m?.disclosable === false) {
                measureNote = ' [measurement NOT disclosable: describe the result qualitatively, no numbers]';
            } else if (m) {
                const q = m.qualifier?.words?.length
                    ? `; when citing ${m.qualifier.numbers.join('/')}, say "${m.qualifier.words[0]}" in the same sentence`
                    : '';
                measureNote = ` [measurement: ${m.how || ''}; period: ${m.period || ''}${m.note ? `; ${m.note}` : ''}${q}]`;
            }
            const hint = p.letter_hint ? ` Letter hint: ${p.letter_hint}` : '';
            return `${i + 1}. (${p.id}) [${p.theme}] Situation: ${p.situation} Action: ${p.action} Result: ${p.result}${measureNote}${hint}`;
        })
        .join('\n');
}

function formatCoverageForPrompt(coverage) {
    return sortByImportance(coverage || [])
        .map((c, i) => {
            const target =
                c.status === 'proof'
                    ? `use proof ${c.proof_ids.join(' or ')}${c.gap_id ? ` (and gap ${c.gap_id})` : ''}`
                    : c.status === 'cv'
                      ? `CV skill (${c.cv_skills.join(', ')}): name it briefly inside another proof sentence, no new numbers`
                      : c.status === 'gap'
                      ? `honest gap: use the approved framing of ${c.gap_id}`
                      : 'NOT COVERED: do not claim it; skip it or mention it only as something you want to learn';
            return `${i + 1}. [${c.importance}] ${c.requirement} (keywords: ${c.keywords.join(', ')}) -> ${target}`;
        })
        .join('\n');
}

function defaultGreeting(job, language, hiringManager) {
    const name = String(hiringManager || '').trim();
    if (language === 'pt-PT') return name ? `Caro(a) ${name},` : `Cara equipa ${job.company},`;
    return name ? `Dear ${name},` : `Dear ${job.company} team,`;
}

function defaultClosing(language) {
    return language === 'pt-PT' ? 'Com os melhores cumprimentos,' : 'Kind regards,';
}

const SHORT_STRUCTURE = [
    'Opening: why this role at this company, using two of the job\'s own terms.',
    'One proof for the top requirement, with at most one number.',
    'Close: motivation plus one specific interview topic from the job description.'
];

function buildWriterPrompt({
    context,
    job,
    brief,
    proofs,
    tailoredCv,
    styleExamples,
    feedback,
    profile,
    gaps,
    format = 'standard',
    portfolioAngles = '',
    versions,
    language = 'en',
    hiringManager = '',
    coverage = [],
    titleCheck = null,
    jobTerms = []
}) {
    const wanted = versions?.length ? versions : [format === 'compact' ? 'short' : 'full'];
    const ranges = {
        full: context.tone?.word_range || [250, 350],
        short: context.tone?.short_word_range || [100, 150]
    };
    const pt = language === 'pt-PT';
    const samples = (context.writing_samples || [])
        .filter((s) => !s.profiles?.length || s.profiles.includes(profile?.id))
        .map((s) => `- (${s.author}, ${s.use}): ${String(s.text).substring(0, 500)}`)
        .join('\n');
    const gapBlock = (gaps || [])
        .map((g) => {
            const lines = [`- ${g.id}: ${g.gap}`, `  Approved framing: "${g.approved_framing}"`];
            if (g.portfolio_framing) lines.push(`  Portfolio paragraph: "${g.portfolio_framing}"`);
            if (g.adoption_framing) lines.push(`  Adoption paragraph: "${g.adoption_framing}"`);
            return lines.join('\n');
        })
        .join('\n');
    const titleBlock =
        titleCheck?.status === 'gap'
            ? [
                  titleCheck.title_gap
                      ? `- The candidate has never held a ${titleCheck.family_label} title. Never imply it ("as a ...", "my years as ...").`
                      : '',
                  titleCheck.years_gap
                      ? `- The job asks for ${titleCheck.min_years}+ years; the CV shows about ${titleCheck.candidate_years}. Never claim more years.`
                      : '',
                  titleCheck.required?.length
                      ? `- Required in the full version: the approved framing of ${titleCheck.required.map((r) => r.gap_id).join(', ')}.`
                      : ''
              ]
                  .filter(Boolean)
                  .join('\n')
            : '';
    const maxNumericParas = profile?.limits?.max_numeric_paragraphs ?? 2;
    const fullStructure = profile?.structure?.length ? profile.structure : context.structure;
    const [minParas, maxParas] = profile?.limits?.paragraph_range || context.tone?.paragraph_range || [4, 7];
    const versionSpecs = wanted
        .map((v) => {
            const [min, max] = ranges[v];
            const structure = v === 'short' ? SHORT_STRUCTURE : fullStructure;
            const paraRule =
                v === 'short'
                    ? '3 paragraphs of 35 to 50 words each'
                    : `${minParas} to ${maxParas} paragraphs of 35 to 60 words each (the closing one may be shorter), one JSON paragraph per idea, skip optional steps that do not apply, last paragraph = interview topic only`;
            const target = Math.round((min + max) / 2);
            return `${v.toUpperCase()} VERSION (${min} to ${max} words, aim for about ${target}; ${paraRule}${v === 'short' ? ', for ATS text boxes' : ''}):\n${structure
                .map((s, i) => `${i + 1}. ${s}`)
                .join('\n')}`;
        })
        .join('\n\n');
    const shape = wanted.map((v) => `"${v}":{"paragraphs":["..."]}`).join(',');

    return `TASK: WRITE_COVER_LETTER
Write a cover letter for ${context.candidate_name}.

ROLE: ${job.title} at ${job.company}
JOB DESCRIPTION:
"""${String(job.description || '').substring(0, 6000)}"""

WHY THIS ROLE (confirmed by the candidate; candidate-led, not company brochure):
- Attraction: ${brief.attraction}
- Where my method applies: ${brief.method_fit}
- First 90 days: ${brief.first_90_days}

CANDIDATE CONTEXT (verified only):
${JSON.stringify(writerContextView(context), null, 2)}

POSITIONING FOR THIS ROLE (${profile?.label || 'default'}):
${profile?.headline_angle || context.identity.positioning}
${profile?.de_emphasize?.length ? `Do not: ${profile.de_emphasize.join('; ')}.` : ''}
${coverage?.length ? `\nREQUIREMENTS MAP (cover the top ones explicitly, using their keywords):\n${formatCoverageForPrompt(coverage)}\n` : ''}${titleBlock ? `\nTITLE HONESTY:\n${titleBlock}\n` : ''}${gapBlock ? `\nKNOWN GAPS (address honestly with approved framing, do not ignore):\n${gapBlock}\n` : ''}
PROOFS TO USE (use these only; respect measurement notes, qualifiers and letter hints):
${formatProofsForPrompt(proofs)}

VOICE REFERENCE (tone only, do not quote or name these people):
${samples || '(none)'}

BANNED PHRASES (never use):
${(context.banned_phrases || []).join('; ')}

CV GROUNDING (facts you may reference, nothing beyond this):
${cvGroundingText(tailoredCv)}
${
    portfolioAngles
        ? `
OPTIONAL PORTFOLIO ARCHIVE (older creative/web work, NOT verified employment facts; at most one sentence in motivation or close if it fits this creative/design role; never replace proofs above):
${portfolioAngles}
`
        : ''
}${
    styleExamples?.length
        ? `\nAPPROVED PAST LETTERS (tone reference only; do not reuse their company-specific content):\n${styleExamples
              .map((s) => `"""${String(s).substring(0, 1500)}"""`)
              .join('\n')}\n`
        : ''
}
${versionSpecs}

TONE: ${context.tone.voice} ${context.tone.style_rules.join(' ')}

HARD RULES:
${[...context.hard_rules, ...(profile?.extra_rules || [])].map((r, i) => `${i + 1}. ${r}`).join('\n')}
- ${pt ? 'Write in European Portuguese (pt-PT, not Brazilian), professional register.' : 'Professional English only.'}
- Never use em dashes, en dashes or spaced hyphens inside sentences. Use commas or full stops.
- Only numbers that appear in the verified facts, proofs or CV grounding, written exactly as there (80+, ~22.5k, €20k+), never spelled out as "plus" or "approximately".
- When a proof gives a qualifier for a number (internal, modeled, monitored), put that word in the same sentence as the number.
- Numbers belong in at most ${maxNumericParas} paragraphs. At most two paragraphs start with "I". No paragraph over 90 words.
- Opening: first sentence = ${pt ? '"Candidato-me à função de [exact job title] na [company] porque ..."' : '"I am applying for [exact job title] at [company] because ..."'} and it uses at least two of the job's own terms${jobTerms.length ? ` (pick from: ${jobTerms.slice(0, 12).join(', ')})` : ''}. Never open with a gap or with "[Company] operates at massive scale".
- Do not claim anything about ${job.company} beyond the job description and the brief: no invented products, funding, customers or news.
- Praise of the company only when tied to a concrete detail from the job description.
- Never use: leverage, unlock, in today's fast-paced, I am confident that, align with your mission.
- Motivation to move: positive framing only. Never Portuguese-to-English calques such as "invest my potential".
- Last paragraph of the full version: one concrete interview-topic sentence using a term from the job description.
- Do not open with "I am writing to apply" or similar.
- Do not include the greeting or the sign-off inside paragraphs.
- Write naturally: not every paragraph is a metric story; avoid corporate filler.
${feedback?.length ? `\nYOUR PREVIOUS DRAFT BROKE THESE RULES, FIX ALL OF THEM:\n${feedback.map((f) => `- ${f}`).join('\n')}\n` : ''}
Return ONLY JSON: {${shape}}`;
}

function defaultLoadCv() {
    try {
        const file = path.join(__dirname, '..', 'user_cv.json');
        return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    } catch {
        return {};
    }
}

function buildNumberCorpus(context, cv, tailoredCv, job) {
    return [
        JSON.stringify(cv || {}),
        JSON.stringify(tailoredCv || {}),
        ...context.current_situation.facts.filter((f) => f.verified).map((f) => f.text),
        ...context.proofs
            .filter((p) => p.verified && p.measurement?.disclosable !== false)
            .map((p) => `${p.situation} ${p.action} ${p.result}`),
        ...(context.known_gaps || []).map((g) => `${g.approved_framing || ''} ${g.portfolio_framing || ''} ${g.adoption_framing || ''}`),
        String(job.description || '')
    ].join('\n');
}

async function loadStyleExamples(job, vectorEngine) {
    try {
        const ve = vectorEngine || require('../vector_engine');
        if (!ve.searchApprovedCoverLetters) return [];
        return await ve.searchApprovedCoverLetters(`${job.title} ${job.company}`, 2);
    } catch {
        return [];
    }
}

function normalizeLength(length, format) {
    if (['both', 'full', 'short'].includes(length)) return length;
    if (format === 'compact') return 'short';
    if (format === 'standard') return 'full';
    return 'both';
}

function parseWriterOutput(raw, versions, defaults) {
    const obj = parseJsonLoose(raw);
    const out = {};
    for (const v of versions) {
        let part = obj?.[v];
        if (!part && versions.length === 1) part = obj;
        const paragraphs = Array.isArray(part?.paragraphs) ? part.paragraphs : Array.isArray(part) ? part : [];
        out[v] = sanitizeLetter({
            greeting: defaults.greeting,
            paragraphs: paragraphs.map(String),
            closing: defaults.closing,
            signature: defaults.signature
        });
    }
    return out;
}

function letterText(letter) {
    return [letter.greeting, ...letter.paragraphs, `${letter.closing}\n${letter.signature}`].join('\n\n');
}

/**
 * Pipeline: extract requirements, map them to proofs or gaps, check title honesty, write the requested
 * versions in one call, run deterministic guards plus an LLM critic, and rewrite once with every finding.
 */
async function generateCoverLetter(input, deps = {}) {
    const { job, brief, tailoredCv } = input;
    const missing = briefMissingFields(brief);
    if (missing.length) {
        const err = new Error('The company brief is incomplete.');
        err.code = 'needs_input';
        err.missing = missing;
        throw err;
    }
    const length = normalizeLength(input.length, input.format);
    const language = input.language === 'pt-PT' ? 'pt-PT' : 'en';
    const versions = length === 'both' ? ['full', 'short'] : [length];
    const complete = deps.complete || defaultComplete;
    const context = deps.context || loadContext(deps.dir || CONTEXT_DIR);
    const cv = (deps.loadCv || defaultLoadCv)();
    const jdText = `${job.title} ${job.description}`;

    const profile = pickPositioningProfile(context, job);
    const requirements = await extractRequirements(job, { complete, extract: deps.extract });
    const titleCheck = checkTitleHonesty(context, job, requirements, cv, deps.now || new Date());
    const gaps = mergeGaps(gapsForJob(context, job), titleCheck.gaps);
    const coverage = buildCoverageMap(context, requirements.requirements, gaps, cv);
    const proofs = selectProofs(context, jdText, profile?.max_proofs || 3, profile, coverage);
    const jobTerms = jobSpecificTerms(job, requirements);

    let portfolioAngles = '';
    try {
        const portfolioArchive = require('./portfolio_archive_service');
        const arch = await portfolioArchive.searchForJob(job.title, job.description, 3, deps.vectorEngine);
        if (arch.enabled) portfolioAngles = portfolioArchive.formatHitsForPrompt(arch.hits, 3, 400);
    } catch {
        /* optional layer */
    }
    const styleExamples = deps.styleExamples ?? (await loadStyleExamples(job, deps.vectorEngine));
    const corpus = buildNumberCorpus(context, cv, tailoredCv, job);
    const ranges = {
        full: context.tone?.word_range || [250, 350],
        short: context.tone?.short_word_range || [100, 150]
    };
    const defaults = {
        greeting: defaultGreeting(job, language, input.hiringManager),
        closing: defaultClosing(language),
        signature: context.candidate_name
    };
    const guardBase = {
        context,
        corpus,
        company: job.company,
        jobTitle: job.title,
        jobDescription: job.description,
        profile,
        requirements,
        titleCheck,
        jobTerms,
        language
    };
    const criticEnabled = deps.critic !== false;

    let feedback = [];
    let drafts = null;
    let results = null;
    let criticRan = false;
    let maxAttempts = 2;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const raw = await complete(
            buildWriterPrompt({
                context,
                job,
                brief,
                proofs,
                tailoredCv,
                styleExamples,
                feedback,
                profile,
                gaps,
                portfolioAngles,
                versions,
                language,
                hiringManager: input.hiringManager,
                coverage,
                titleCheck,
                jobTerms
            }),
            `You write specific, honest cover letters in ${language === 'pt-PT' ? 'European Portuguese' : 'professional English'}. You never invent facts.`
        );
        try {
            drafts = parseWriterOutput(raw, versions, defaults);
        } catch (err) {
            console.warn('[COVER LETTER] Writer returned invalid JSON:', err.message);
            feedback = [`Your previous reply was not valid JSON (${err.message}). Return ONLY the JSON object, with every paragraph as a quoted string.`];
            maxAttempts = 3;
            continue;
        }
        results = {};
        for (const v of versions) results[v] = runGuards(drafts[v], { ...guardBase, version: v, wordRange: ranges[v] });
        if (criticEnabled) {
            const critic = await runCritic(
                { job, brief, requirements: requirements.requirements, drafts, context, proofs, tailoredCv, gaps },
                complete,
                versions
            );
            criticRan = criticRan || critic.ran;
            for (const v of versions) {
                const extra = critic.issues[v] || [];
                results[v].issues.push(...extra);
                results[v].violations.push(...extra.map((x) => x.message));
            }
        }
        const pending = versions.flatMap((v) => results[v].issues.map((i) => (versions.length > 1 ? `[${v}] ${i.message}` : i.message)));
        if (!pending.length) break;
        feedback = pending;
    }

    if (!drafts || !results) throw new Error('The writer model did not return a valid letter after two attempts.');
    for (const v of versions) {
        if (!results[v].issues.some((i) => i.rule === 'D1_length')) continue;
        const guardOpts = { ...guardBase, version: v, wordRange: ranges[v] };
        const fixed = await repairLength({
            letter: drafts[v],
            result: results[v],
            guardOpts,
            range: ranges[v],
            language,
            proofs,
            context,
            complete,
            defaults
        });
        if (!fixed) continue;
        const criticKept = results[v].issues.filter((i) => i.source === 'critic');
        drafts[v] = fixed.letter;
        results[v] = {
            ...fixed.result,
            issues: [...fixed.result.issues, ...criticKept],
            violations: [...fixed.result.violations, ...criticKept.map((i) => i.message)]
        };
    }
    const versionOut = {};
    for (const v of versions) {
        versionOut[v] = {
            letter: drafts[v],
            text: letterText(drafts[v]),
            word_count: results[v].words,
            word_range: ranges[v],
            issues: results[v].issues,
            warnings: results[v].violations
        };
    }
    const primary = versionOut[versions[0]];
    return {
        letter: primary.letter,
        text: primary.text,
        word_count: primary.word_count,
        warnings: [...primary.warnings, ...titleCheck.warnings],
        issues: [...primary.issues, ...titleCheck.warnings.map((message) => ({ rule: 'A5_missing_gap_entry', severity: 'soft', message }))],
        versions: versionOut,
        proofs_used: proofs.map((p) => ({ id: p.id, theme: p.theme })),
        positioning_profile: profile?.id || null,
        gaps_addressed: gaps.map((g) => g.id),
        coverage,
        requirements_source: requirements.source,
        title_check: {
            status: titleCheck.status,
            family: titleCheck.family_label,
            title_gap: Boolean(titleCheck.title_gap),
            years_gap: Boolean(titleCheck.years_gap),
            min_years: titleCheck.min_years,
            candidate_years: titleCheck.candidate_years,
            warnings: titleCheck.warnings
        },
        critic: { enabled: criticEnabled, ran: criticRan },
        language,
        length,
        format: versions[0] === 'short' ? 'compact' : 'standard'
    };
}

module.exports = {
    CONTEXT_DIR,
    BRIEF_FIELDS,
    loadContext,
    saveContext,
    validateContext,
    applyLearnPatch,
    learnContext,
    syncContextToMemory,
    shareableContextChunks,
    unverifiedFacts,
    selectProofs,
    pickPositioningProfile,
    gapsForJob,
    detectTitleFamilies,
    checkTitleHonesty,
    extractRequirements,
    extractRequirementsFallback,
    buildCoverageMap,
    jobSpecificTerms,
    formatProofsForPrompt,
    briefMissingFields,
    draftCompanyBrief,
    normalizeDashes,
    foreignNumbers,
    runGuards,
    buildWriterPrompt,
    buildCriticPrompt,
    writerContextView,
    generateCoverLetter
};
