#!/usr/bin/env node
/**
 * Runs every job in test/fixtures/cover_letter_jobs against the live backend (brief, then generate)
 * and prints, per job: chosen profile, title check, word counts, coverage and remaining issues.
 *
 * Usage: npm run eval:cover-letter [-- --only niq_senior_pm --base http://localhost:3004 --length both]
 * Exits with 1 when any version still has hard issues, so it can gate prompt or schema changes.
 */
const fs = require('fs');
const path = require('path');

const FIXTURES = path.join(__dirname, '..', 'test', 'fixtures', 'cover_letter_jobs');
const REPORT_DIR = path.join(__dirname, '..', 'data', 'cover_letter');

function arg(name, fallback) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const BASE = arg('base', process.env.COVER_EVAL_BASE || 'http://localhost:3004').replace(/\/+$/, '');
const ONLY = arg('only', '');
const LENGTH = arg('length', 'both');

async function post(route, body) {
    const res = await fetch(`${BASE}/api/cover-letter/${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${route} ${res.status}: ${data.error || res.statusText}`);
    return data;
}

function loadFixtures() {
    return fs
        .readdirSync(FIXTURES)
        .filter((f) => f.endsWith('.json'))
        .map((f) => JSON.parse(fs.readFileSync(path.join(FIXTURES, f), 'utf8')))
        .filter((j) => !ONLY || j.id === ONLY);
}

function coverageLine(coverage = []) {
    const count = (s) => coverage.filter((c) => c.status === s).length;
    return `${count('proof')} proof, ${count('gap')} gap, ${count('uncovered')} uncovered`;
}

async function evalJob(job) {
    const payload = { jobTitle: job.title, company: job.company, jobDescription: job.description, jobUrl: job.url || undefined };
    const started = Date.now();
    const { brief } = await post('brief', payload);
    const result = await post('generate', {
        ...payload,
        brief,
        length: LENGTH,
        language: job.language === 'pt-PT' ? 'pt-PT' : 'en'
    });
    const versions = Object.entries(result.versions || {}).map(([name, v]) => ({
        name,
        words: v.word_count,
        range: v.word_range,
        hard: v.issues.filter((i) => i.severity === 'hard').map((i) => i.message),
        soft: v.issues.filter((i) => i.severity !== 'hard').map((i) => i.message)
    }));
    return {
        id: job.id,
        source: job.source,
        seconds: Math.round((Date.now() - started) / 1000),
        profile: result.positioning_profile,
        title_check: result.title_check,
        proofs: (result.proofs_used || []).map((p) => p.id),
        coverage: result.coverage || [],
        versions,
        text: Object.fromEntries(Object.entries(result.versions || {}).map(([k, v]) => [k, v.text]))
    };
}

function printJob(r) {
    console.log(`\n■ ${r.id} (${r.source}, ${r.seconds}s)`);
    console.log(`  profile: ${r.profile}   proofs: ${r.proofs.join(', ')}`);
    const tc = r.title_check || {};
    console.log(`  title check: ${tc.status}${tc.title_gap ? ' (title gap)' : ''}${tc.years_gap ? ` (asks ${tc.min_years}+ years, CV ~${tc.candidate_years})` : ''}`);
    console.log(`  coverage: ${coverageLine(r.coverage)}`);
    for (const c of r.coverage.filter((x) => x.status === 'uncovered')) console.log(`    uncovered [${c.importance}] ${c.requirement}`);
    for (const v of r.versions) {
        console.log(`  ${v.name}: ${v.words} words (target ${v.range?.join('-')}), ${v.hard.length} hard, ${v.soft.length} soft`);
        for (const m of v.hard) console.log(`    HARD ${m}`);
        for (const m of v.soft) console.log(`    soft ${m}`);
    }
}

async function main() {
    const jobs = loadFixtures();
    if (!jobs.length) throw new Error(`No fixtures found${ONLY ? ` for --only ${ONLY}` : ''} in ${FIXTURES}`);
    console.log(`Cover letter eval: ${jobs.length} jobs against ${BASE} (length=${LENGTH})`);
    const results = [];
    for (const job of jobs) {
        try {
            const r = await evalJob(job);
            results.push(r);
            printJob(r);
        } catch (err) {
            results.push({ id: job.id, error: err.message });
            console.log(`\n■ ${job.id}: FAILED ${err.message}`);
        }
    }
    const hardTotal = results.reduce((n, r) => n + (r.versions || []).reduce((m, v) => m + v.hard.length, 0), 0);
    const failed = results.filter((r) => r.error).length;
    console.log(`\nSummary: ${results.length - failed}/${results.length} generated, ${hardTotal} hard issues left.`);
    fs.mkdirSync(REPORT_DIR, { recursive: true });
    const file = path.join(REPORT_DIR, `eval-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify(results, null, 2));
    console.log(`Report: ${file}`);
    process.exitCode = hardTotal || failed ? 1 : 0;
}

main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
});
