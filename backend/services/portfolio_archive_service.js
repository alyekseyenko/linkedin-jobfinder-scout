/**
 * ALYGEN WordPress portfolio archive — optional, job-gated retrieval.
 * Does not modify user_cv.json or cover_letter context.
 */
const fs = require('fs');
const path = require('path');

const ARCHIVE_DIR = path.join(__dirname, '..', 'data', 'portfolio_archive');
const ARCHIVE_FILE = path.join(ARCHIVE_DIR, 'alygen_portfolio_archive.json');
const VECTOR_SOURCE = 'Portfolio Archive: ALYGEN WP';

/** Buckets synced to pgvector (excludes duplicates already on master CV). */
const SYNC_BUCKETS = new Set([
    'creative_archive_unique',
    'client_web_archive',
    'portfolio_case_study_not_in_cv',
    'review'
]);

const JD_TRIGGER_RE =
    /\b(creative\s+technologist|creative\s+tech|generative\s+art|generative\s+design|interactive\s+(?:design|media|installation)|motion\s+design|visual\s+design|graphic\s+design|web\s+designer|brand(?:ing)?\s+designer|ux\/ui|ui\/ux|product\s+designer|art\s+director|p5\.?js|processing\s+community|portfolio\s+(?:site|walkthrough|presentation)|wordpress|woocommerce|web\s+design|front[- ]end\s+craft|experiential|installation\s+art|3d\s+(?:design|typography)|typography)\b/i;

/** Data/PM-heavy roles: do not pull WP archive unless JD also names design/creative stack. */
const DATA_PM_ROLE_RE =
    /\b(senior\s+product\s+manager|product\s+manager|product\s+owner|store\s+intelligence|data\s+platform|revops|gtm\s+engineer|analytics\s+platform|location\s+intelligence)\b/i;

const CREATIVE_SAFETY_RE =
    /\b(design|creative|generative|ux|ui\/ux|wordpress|woocommerce|portfolio|p5|installation|branding|typography|art\s+director)\b/i;

function loadArchive() {
    if (!fs.existsSync(ARCHIVE_FILE)) {
        throw new Error(`Portfolio archive not found: ${ARCHIVE_FILE}`);
    }
    return JSON.parse(fs.readFileSync(ARCHIVE_FILE, 'utf8').replace(/^\uFEFF/, ''));
}

function jobWantsPortfolioArchive(jobTitle = '', jobDescription = '') {
    const hay = `${jobTitle} ${jobDescription}`;
    const low = hay.toLowerCase();
    if (DATA_PM_ROLE_RE.test(hay) && !CREATIVE_SAFETY_RE.test(hay)) {
        return false;
    }
    if (JD_TRIGGER_RE.test(hay)) return true;
    const pairs = [
        ['creative', 'design'],
        ['generative', 'art'],
        ['wordpress', 'design'],
        ['portfolio', 'design'],
        ['interactive', 'design'],
        ['ux', 'design']
    ];
    for (const [a, b] of pairs) {
        if (low.includes(a) && low.includes(b)) return true;
    }
    return false;
}

function itemsForSync(archive = null) {
    const data = archive || loadArchive();
    return (data.items || []).filter((it) => SYNC_BUCKETS.has(it.bucket));
}

function buildMemoryChunk(item) {
    const tags = (item.tags || []).join(', ');
    const when = (item.use_when_jd || []).join('; ');
    const summary = (item.summary || '').trim();
    const parts = [
        `Portfolio archive [${item.bucket}] tags: ${tags}.`,
        `${item.title} (${item.date || 'n.d.'}).`,
        item.url ? `URL: ${item.url}.` : '',
        summary ? `Summary: ${summary}.` : '',
        when ? `Use when: ${when}.` : '',
        'Optional angle for creative/design roles only; not a current employment fact; do not invent metrics.'
    ];
    return parts.filter(Boolean).join(' ');
}

async function syncArchiveToVector(vectorEngine) {
    const ve = vectorEngine || require('../vector_engine');
    const items = itemsForSync();
    const chunks = items.map(buildMemoryChunk).filter((c) => c.length > 40);
    if (!chunks.length) {
        return { synced: 0, source: VECTOR_SOURCE, message: 'No archive items to sync.' };
    }
    await ve.replaceCandidateMemorySource(chunks, VECTOR_SOURCE);
    return { synced: chunks.length, source: VECTOR_SOURCE, buckets: [...SYNC_BUCKETS] };
}

async function searchForJob(jobTitle, jobDescription, limit = 5, vectorEngine) {
    if (!jobWantsPortfolioArchive(jobTitle, jobDescription)) {
        return { enabled: false, hits: [] };
    }
    const ve = vectorEngine || require('../vector_engine');
    const query = `${jobTitle} ${String(jobDescription || '').slice(0, 3000)}`.trim();
    const hits = await ve.searchCandidateMemory(query, limit, { sourcePrefix: VECTOR_SOURCE });
    return { enabled: true, hits };
}

function formatHitsForPrompt(hits, maxItems = 4, maxChars = 520) {
    if (!hits?.length) return '';
    return hits
        .slice(0, maxItems)
        .map((h, i) => {
            const sim =
                typeof h.similarity === 'number'
                    ? ` ~${Math.min(99, Math.max(0, Math.round(h.similarity * 100)))}%`
                    : '';
            return `[${i + 1}] (portfolio archive${sim}) ${String(h.text || '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, maxChars)}`;
        })
        .join('\n');
}

module.exports = {
    ARCHIVE_FILE,
    VECTOR_SOURCE,
    SYNC_BUCKETS,
    loadArchive,
    jobWantsPortfolioArchive,
    itemsForSync,
    buildMemoryChunk,
    syncArchiveToVector,
    searchForJob,
    formatHitsForPrompt
};
