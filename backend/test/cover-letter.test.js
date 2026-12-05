const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const svc = require('../services/cover_letter_service');

const SEED = path.join(__dirname, '..', 'data', 'cover_letter', 'context.json');
const EXAMPLE = path.join(__dirname, '..', 'data', 'cover_letter', 'context.example.json');

function seedContext() {
    return JSON.parse(fs.readFileSync(fs.existsSync(SEED) ? SEED : EXAMPLE, 'utf8'));
}

function tempDirWithContext(context) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cover-letter-'));
    fs.writeFileSync(path.join(dir, 'context.json'), JSON.stringify(context));
    return dir;
}

function words(n) {
    return Array.from({ length: n }, () => 'word').join(' ');
}

const JOB = {
    title: 'RevOps Engineer',
    company: 'Acme',
    description:
        'Architect HubSpot workflows, deal logic, deduplication and data integrity. Build automations with n8n, APIs and webhooks. Client-facing work with stakeholders and AEs.'
};

const BRIEF = {
    attraction: 'Acme builds GTM systems for B2B companies.',
    method_fit: 'CRM sync and dedupe.',
    first_90_days: 'Audit pipelines and automations.'
};

function letterWith(paragraphs) {
    return JSON.stringify({ greeting: 'Dear Acme team,', paragraphs, closing: 'Kind regards,', signature: 'Vadym' });
}

const REQS = {
    requirements: [
        { text: 'Architect HubSpot workflows and deal logic', importance: 'high', keywords: ['hubspot', 'deal logic'] },
        { text: 'Build automations with n8n, APIs and webhooks', importance: 'high', keywords: ['n8n', 'webhooks'] },
        { text: 'Client-facing work with stakeholders', importance: 'high', keywords: ['client-facing'] }
    ],
    title_family: 'engineer',
    min_years: null
};

const GOOD_FULL = [
    `I am applying for the RevOps Engineer role at Acme because I want to own HubSpot workflows and deal logic for a sales team that relies on clean data. ${words(20)}`,
    `My production work runs on n8n: 80+ workflows across ERP and CRM sync, with webhooks and APIs carrying ~22.5k runs per week. ${words(20)}`,
    `When sales CRM and ERP figures conflicted, leadership held the dashboard and published the conservative line only. ${words(25)}`,
    `Deduplication is where data integrity is won or lost, so every sync checks keys before it writes a record. ${words(25)}`,
    `Client-facing work is part of my week, turning stakeholder requests into small tools that people adopt. ${words(25)}`,
    `In my first months at Acme, the plan would be to audit pipelines, agree on deal stages and remove duplicate records before adding automation. ${words(20)}`,
    'I would welcome a conversation about how you structure HubSpot deal logic across pipelines today.'
];

const GOOD_SHORT = [
    `I am applying for the RevOps Engineer role at Acme because I want to own HubSpot workflows and deal logic for a sales team that relies on clean data. ${words(15)}`,
    `My production work runs on n8n with webhooks and APIs, and every sync checks for duplicates before it writes. ${words(20)}`,
    `I would welcome a conversation about how you structure HubSpot deal logic across pipelines today. ${words(15)}`
];

/** Stub LLM that answers by prompt type, the way the real pipeline calls it. */
function routedComplete(calls, handlers = {}) {
    return async (prompt) => {
        if (prompt.startsWith('TASK: EXTRACT_REQUIREMENTS')) {
            calls.extract++;
            return handlers.extract ? handlers.extract() : JSON.stringify(REQS);
        }
        if (prompt.startsWith('TASK: CRITIC_REVIEW')) {
            calls.critic++;
            return handlers.critic ? handlers.critic() : JSON.stringify({ reviews: [] });
        }
        if (prompt.startsWith('TASK: ADJUST_LENGTH')) {
            calls.adjust = (calls.adjust || 0) + 1;
            return handlers.adjust ? handlers.adjust(prompt) : JSON.stringify({ paragraphs: [] });
        }
        calls.writer.push(prompt);
        return handlers.writer();
    };
}

describe('Cover letter guards', () => {
    const context = seedContext();

    test('normalizeDashes removes em dashes, en dashes and spaced hyphens but keeps compound words', () => {
        const out = svc.normalizeDashes('I built it — fast – and read-only - with care');
        assert.ok(!/[\u2014\u2013]/.test(out));
        assert.ok(!/\s-\s/.test(out));
        assert.ok(out.includes('read-only'));
    });

    test('flags custom banned phrases from context', () => {
        const context = seedContext();
        const letter = {
            paragraphs: [`At Acme I want to direct my focus toward data. ${words(270)}`]
        };
        const { violations } = svc.runGuards(letter, { context, corpus: '', company: 'Acme' });
        assert.ok(violations.some((v) => /banned phrase/i.test(v)), violations.join(' | '));
    });

    test('flags cliches, private reasons, absolutes and invented numbers', () => {
        const letter = {
            paragraphs: [
                `At Acme I am a passionate team player. ${words(260)}`,
                'My current employer had unfulfilled promises and I ensure total security.',
                'I grew revenue by 347% across 9999 accounts.'
            ]
        };
        const { violations } = svc.runGuards(letter, { context, corpus: 'grew 2x', company: 'Acme' });
        const text = violations.join(' | ');
        assert.match(text, /cliche/i);
        assert.match(text, /negative framing/i);
        assert.match(text, /absolute/i);
        assert.match(text, /347/);
        assert.match(text, /9999/);
    });

    test('blocks unverified figures even when written as words', () => {
        const ctx = JSON.parse(JSON.stringify(context));
        ctx.current_situation.facts.push({
            id: 'test_unverified_team',
            text: 'I lead nine people directly',
            verified: false,
            source: 'test'
        });
        const letter = { paragraphs: [`At Acme ${words(270)}`, 'I lead nine people directly.'] };
        const { violations } = svc.runGuards(letter, { context: ctx, corpus: '', company: 'Acme' });
        assert.ok(violations.some((v) => /unverified/.test(v)), violations.join(' | '));
    });

    test('flags brochure opening, wall of text, and too many metrics', () => {
        const wall = {
            paragraphs: [`At Acme I am applying for the role because Acme operates at scale. ${words(300)}`]
        };
        const { violations: wallV } = svc.runGuards(wall, { context, corpus: '', company: 'Acme' });
        assert.ok(wallV.some((v) => /5 to 7 separate paragraphs/.test(v)), wallV.join(' | '));

        const brochure = {
            paragraphs: [
                'I am applying for the PM role because Acme operates at a massive scale with global data.',
                words(70),
                words(70),
                words(70)
            ]
        };
        const { violations: broV } = svc.runGuards(brochure, { context, corpus: '', company: 'Acme' });
        assert.ok(broV.some((v) => /Opening praises the company scale/.test(v)), broV.join(' | '));

        const metrics = {
            paragraphs: [
                'At Acme I am applying for the role because it fits my next step.',
                '40 users, 55 projects, 28 days, 465 hours, and 80 workflows.',
                words(70),
                words(70)
            ]
        };
        const { violations: metV } = svc.runGuards(metrics, { context, corpus: '40 55 28 465 80', company: 'Acme' });
        assert.ok(metV.some((v) => /Too many numeric claims/.test(v)), metV.join(' | '));

        const defensive = {
            paragraphs: [
                'At Acme I am applying for the role because it fits my next step.',
                'I have not held the title Senior PM. I owned data products end to end.',
                'I have not worked with geospatial data before.',
                words(70)
            ]
        };
        const { violations: defV } = svc.runGuards(defensive, { context, corpus: '', company: 'Acme' });
        assert.ok(defV.some((v) => /two "I have not"/i.test(v)), defV.join(' | '));
    });

    test('requires the company in the opening paragraph and a word count in range', () => {
        const { violations } = svc.runGuards(
            { paragraphs: ['Hello there.', 'Short.'] },
            { context, corpus: '', company: 'Acme' }
        );
        assert.ok(violations.some((v) => /opening paragraph must name Acme/.test(v)));
        assert.ok(violations.some((v) => /words/.test(v)));
    });
});

describe('Proof selection', () => {
    const context = seedContext();

    test('picks product_data_platform for Senior Product Manager jobs', () => {
        const context = seedContext();
        const profile = svc.pickPositioningProfile(context, {
            title: 'Senior Product Manager',
            description: 'Store Intelligence location analytics Gen AI APIs'
        });
        assert.strictEqual(profile.id, 'product_data_platform');
        const gaps = svc.gapsForJob(context, {
            title: 'Senior Product Manager',
            description: 'Store Intelligence geospatial location analytics'
        });
        assert.ok(gaps.some((g) => g.id === 'senior_pm_title'));
        assert.ok(gaps.some((g) => g.id === 'geospatial_experience'));
        const aiIds = svc
            .selectProofs(context, 'Senior PM Store Intelligence natural language Gen AI agentic MCP', 4, profile)
            .map((p) => p.id);
        assert.ok(aiIds.includes('product'), aiIds.join(','));
        assert.ok(aiIds.includes('bridge') || aiIds.includes('leadership'), aiIds.join(','));
    });

    test('HubSpot RevOps job matches CRM and automation proofs via tag equivalents', () => {
        const ids = svc.selectProofs(context, JOB.description).map((p) => p.id);
        assert.ok(ids.includes('automation') || ids.includes('method'), ids.join(','));
    });

    test('Make.com in JD still surfaces n8n/automation proofs', () => {
        const ids = svc
            .selectProofs(context, 'Senior integrator: Make.com scenarios, webhooks, CRM sync, stakeholder adoption')
            .map((p) => p.id);
        assert.ok(ids.includes('automation'), ids.join(','));
    });

    test('RevOps and AI engineer jobs pick different proofs, always with a people story', () => {
        const revops = svc.selectProofs(context, JOB.description).map((p) => p.id);
        const ai = svc
            .selectProofs(context, 'Applied AI engineer: LLM agents, MCP tools, product innovation with the CEO, AI roadmap')
            .map((p) => p.id);
        assert.ok(revops.length >= 3 && revops.length <= 4);
        assert.notDeepStrictEqual(revops, ai);
        assert.ok(ai.includes('product'));
        for (const ids of [revops, ai]) {
            const themes = ids.map((id) => context.proofs.find((p) => p.id === id).theme);
            assert.ok(themes.some((t) => /leadership|communication|training/.test(t)), ids.join(','));
        }
    });
});

describe('Learning and privacy', () => {
    test('applyLearnPatch keeps numbers unverified without confirmation and routes negatives to the private field', () => {
        const context = seedContext();
        const patch = {
            summary: 'x',
            facts_upsert: [{ id: 'team_size', text: 'I lead 6 people', verified: true }],
            proofs_upsert: [],
            positive_framings_add: ['I want more scale.', 'My employer has no new challenges for me.']
        };
        const { context: next, changes } = svc.applyLearnPatch(context, patch, 'lidero 6 pessoas');
        const fact = next.current_situation.facts.find((f) => f.id === 'team_size');
        assert.strictEqual(fact.verified, false);
        assert.ok(next.why_move.positive_framings.includes('I want more scale.'));
        assert.ok(!next.why_move.positive_framings.some((f) => /no new challenges/.test(f)));
        assert.match(next.why_move.private_reason, /no new challenges/);
        assert.ok(changes.length > 0);
        assert.strictEqual(next.learned_notes.at(-1).text, 'lidero 6 pessoas');

        const confirmed = svc.applyLearnPatch(context, patch, 'Confirmo: lidero 6 pessoas').context;
        assert.strictEqual(confirmed.current_situation.facts.find((f) => f.id === 'team_size').verified, true);
    });

    test('learnContext persists with a backup and never syncs the private reason to memory', async () => {
        const context = seedContext();
        const dir = tempDirWithContext(context);
        const synced = [];
        const result = await svc.learnContext('Quero escala.', {
            dir,
            complete: async () =>
                JSON.stringify({ summary: 'added framing', positive_framings_add: ['I want to build at a larger scale.'] }),
            vectorEngine: { replaceCandidateMemorySource: async (chunks) => synced.push(...chunks) }
        });
        assert.ok(result.context.version > (context.version || 0));
        assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('context.backup-')));
        assert.ok(synced.some((c) => /larger scale/.test(c)));
        const privateText = context.why_move.private_reason;
        assert.ok(!synced.some((c) => privateText && c.includes(privateText.slice(0, 30))));
    });

    test('the writer prompt never contains the private reason or unverified facts', () => {
        const context = seedContext();
        const prompt = svc.buildWriterPrompt({
            context,
            job: JOB,
            brief: BRIEF,
            proofs: svc.selectProofs(context, JOB.description),
            tailoredCv: null,
            styleExamples: [],
            feedback: []
        });
        assert.ok(!prompt.includes(context.why_move.private_reason.slice(0, 30)));
        for (const f of svc.unverifiedFacts(context)) assert.ok(!prompt.includes(f.text), f.text);
    });
});

describe('Generation', () => {
    test('rejects an incomplete brief with needs_input', async () => {
        await assert.rejects(
            svc.generateCoverLetter({ job: JOB, brief: { ...BRIEF, first_90_days: ' ' } }, { context: seedContext() }),
            (err) => err.code === 'needs_input' && err.missing.includes('first_90_days')
        );
    });

    test('retries once with violations as feedback, then returns a clean letter', async () => {
        const calls = { extract: 0, writer: [], critic: 0 };
        const replies = [letterWith(['Hello, I am a passionate team player — ready.']), letterWith(GOOD_FULL)];
        const result = await svc.generateCoverLetter(
            { job: JOB, brief: BRIEF, length: 'full' },
            {
                context: seedContext(),
                loadCv: () => ({}),
                styleExamples: [],
                complete: routedComplete(calls, { writer: () => replies.shift() })
            }
        );
        assert.strictEqual(calls.extract, 1);
        assert.strictEqual(calls.writer.length, 2);
        assert.strictEqual(calls.critic, 2);
        assert.match(calls.writer[1], /PREVIOUS DRAFT BROKE THESE RULES/);
        assert.match(calls.writer[0], /REQUIREMENTS MAP/);
        assert.deepStrictEqual(result.warnings, []);
        assert.ok(result.word_count >= 250 && result.word_count <= 340, String(result.word_count));
        assert.ok(!/[\u2014\u2013]/.test(result.text));
        assert.ok(result.proofs_used.length >= 2 && result.proofs_used.length <= 3);
        assert.strictEqual(result.letter.paragraphs.length, 7);
        assert.strictEqual(result.letter.greeting, 'Dear Acme team,');
        assert.strictEqual(result.positioning_profile, 'revops_gtm');
        assert.ok(result.coverage.some((c) => c.status === 'proof'));
    });

    test('critic findings trigger one rewrite and stay as hard issues when not fixed', async () => {
        const calls = { extract: 0, writer: [], critic: 0 };
        const claim = 'Acme raised a Series C last month.';
        const result = await svc.generateCoverLetter(
            { job: JOB, brief: BRIEF, length: 'full' },
            {
                context: seedContext(),
                loadCv: () => ({}),
                styleExamples: [],
                complete: routedComplete(calls, {
                    writer: () => letterWith(GOOD_FULL),
                    critic: () => JSON.stringify({ reviews: [{ version: 'full', unsupported_claims: [claim] }] })
                })
            }
        );
        assert.strictEqual(calls.writer.length, 2);
        assert.ok(calls.writer[1].includes(claim));
        const issue = result.issues.find((i) => i.rule === 'A4_unsupported_claim');
        assert.ok(issue && issue.severity === 'hard');
    });

    test('an invalid JSON reply from the writer is retried instead of failing the request', async () => {
        const calls = { extract: 0, writer: [], critic: 0 };
        const replies = ['{"paragraphs": [\nrole: RevOps broken', letterWith(GOOD_FULL)];
        const result = await svc.generateCoverLetter(
            { job: JOB, brief: BRIEF, length: 'full' },
            {
                context: seedContext(),
                loadCv: () => ({}),
                styleExamples: [],
                critic: false,
                complete: routedComplete(calls, { writer: () => replies.shift() })
            }
        );
        assert.strictEqual(calls.writer.length, 2);
        assert.match(calls.writer[1], /not valid JSON/);
        assert.deepStrictEqual(result.warnings, []);
    });

    test('critic can be disabled and extraction falls back deterministically', async () => {
        const calls = { extract: 0, writer: [], critic: 0 };
        const result = await svc.generateCoverLetter(
            { job: JOB, brief: BRIEF, length: 'full' },
            {
                context: seedContext(),
                loadCv: () => ({}),
                styleExamples: [],
                critic: false,
                extract: false,
                complete: routedComplete(calls, { writer: () => letterWith(GOOD_FULL) })
            }
        );
        assert.strictEqual(calls.extract + calls.critic, 0);
        assert.strictEqual(result.requirements_source, 'fallback');
        assert.strictEqual(result.critic.enabled, false);
    });

    test('returns full and short versions by default, each guarded with its own range', async () => {
        const calls = { extract: 0, writer: [], critic: 0 };
        const result = await svc.generateCoverLetter(
            { job: JOB, brief: BRIEF },
            {
                context: seedContext(),
                loadCv: () => ({}),
                styleExamples: [],
                complete: routedComplete(calls, {
                    writer: () => JSON.stringify({ full: { paragraphs: GOOD_FULL }, short: { paragraphs: GOOD_SHORT } })
                })
            }
        );
        assert.strictEqual(result.length, 'both');
        assert.match(calls.writer[0], /SHORT VERSION \(100 to 150 words, aim for about 125/);
        assert.match(calls.writer[0], /FULL VERSION \(250 to 340 words, aim for about 295/);
        assert.deepStrictEqual(result.versions.full.warnings, []);
        assert.deepStrictEqual(result.versions.short.warnings, [], result.versions.short.warnings.join(' | '));
        const shortWords = result.versions.short.word_count;
        assert.ok(shortWords >= 100 && shortWords <= 150, String(shortWords));
    });

    test('a short version over 150 words gets a hard length issue', async () => {
        const result = await svc.generateCoverLetter(
            { job: JOB, brief: BRIEF, length: 'short' },
            {
                context: seedContext(),
                loadCv: () => ({}),
                styleExamples: [],
                critic: false,
                complete: routedComplete({ extract: 0, writer: [], critic: 0 }, { writer: () => letterWith(GOOD_FULL.slice(0, 4)) })
            }
        );
        assert.strictEqual(result.format, 'compact');
        const issue = result.issues.find((i) => i.rule === 'D1_length');
        assert.ok(issue && issue.severity === 'hard', result.warnings.join(' | '));
    });

    test('a version still out of range gets one focused length repair, kept only when it helps', async () => {
        const calls = { extract: 0, writer: [], critic: 0 };
        const result = await svc.generateCoverLetter(
            { job: JOB, brief: BRIEF, length: 'short' },
            {
                context: seedContext(),
                loadCv: () => ({}),
                styleExamples: [],
                critic: false,
                complete: routedComplete(calls, {
                    writer: () => letterWith(GOOD_FULL.slice(0, 4)),
                    adjust: (prompt) => {
                        assert.match(prompt, /Shorten it by about/);
                        return JSON.stringify({ paragraphs: GOOD_SHORT });
                    }
                })
            }
        );
        assert.strictEqual(calls.adjust, 1);
        assert.ok(!result.issues.some((i) => i.rule === 'D1_length'), result.warnings.join(' | '));
        assert.deepStrictEqual(result.letter.paragraphs, GOOD_SHORT);
    });

    test('hiring manager changes the greeting and pt-PT flags an English body', async () => {
        const base = {
            context: seedContext(),
            loadCv: () => ({}),
            styleExamples: [],
            critic: false,
            extract: false
        };
        const en = await svc.generateCoverLetter(
            { job: JOB, brief: BRIEF, length: 'full', hiringManager: 'Ana Silva' },
            { ...base, complete: async () => letterWith(GOOD_FULL) }
        );
        assert.strictEqual(en.letter.greeting, 'Dear Ana Silva,');
        const pt = await svc.generateCoverLetter(
            { job: JOB, brief: BRIEF, length: 'full', language: 'pt-PT' },
            { ...base, complete: async () => letterWith(GOOD_FULL) }
        );
        assert.strictEqual(pt.letter.greeting, 'Cara equipa Acme,');
        assert.strictEqual(pt.letter.closing, 'Com os melhores cumprimentos,');
        assert.ok(pt.issues.some((i) => i.rule === 'D2_language'));
    });
});

describe('Generic rules', () => {
    const context = seedContext();

    test('profile choice comes from match_keywords and title_families, with a default fallback', () => {
        const ctx = {
            ...context,
            positioning_profiles: [
                { id: 'infra', match_keywords: ['kubernetes', 'terraform'], title_families: [] },
                { id: 'pm', match_keywords: [], title_families: ['product_manager'] },
                { id: 'fallback', default: true, match_keywords: [] }
            ]
        };
        assert.strictEqual(svc.pickPositioningProfile(ctx, { title: 'Platform role', description: 'Kubernetes and Terraform' }).id, 'infra');
        assert.strictEqual(svc.pickPositioningProfile(ctx, { title: 'Product Owner', description: 'roadmap' }).id, 'pm');
        assert.strictEqual(svc.pickPositioningProfile(ctx, { title: 'Gardener', description: 'plants' }).id, 'fallback');
    });

    test('gap triggers match whole words only ("gis" must not fire on "strategists")', () => {
        const gaps = svc.gapsForJob(context, {
            title: 'Full-Stack Engineer',
            description: 'You will work with strategists and designers on AI products.'
        });
        assert.ok(!gaps.some((g) => g.id === 'geospatial_experience'));
        assert.ok(svc.gapsForJob(context, { title: 'x', description: 'GIS tooling' }).some((g) => g.id === 'geospatial_experience'));
    });

    test('coverage map links requirements to proofs, known gaps or nothing', () => {
        const gaps = svc.gapsForJob(context, { title: 'x', description: 'geospatial' });
        const coverage = svc.buildCoverageMap(
            context,
            [
                { text: 'Own HubSpot workflows', importance: 'high', keywords: ['hubspot', 'workflows'] },
                { text: 'Geospatial analytics', importance: 'medium', keywords: ['geospatial'] },
                { text: 'Quantum chemistry research', importance: 'low', keywords: ['quantum', 'chemistry'] }
            ],
            gaps
        );
        assert.strictEqual(coverage[0].status, 'proof');
        assert.ok(coverage[0].proof_ids.length >= 1);
        assert.strictEqual(coverage[1].status, 'gap');
        assert.strictEqual(coverage[1].gap_id, 'geospatial_experience');
        assert.strictEqual(coverage[2].status, 'uncovered');

        const withCv = svc.buildCoverageMap(
            context,
            [
                { text: 'Strong SQL skills', importance: 'high', keywords: ['sql'] },
                { text: 'TypeScript frontend work', importance: 'high', keywords: ['typescript'] }
            ],
            [],
            { hard_skills: ['TypeScript', 'React'] }
        );
        assert.strictEqual(withCv[0].status, 'proof', 'SQL maps to proofs tagged postgresql or dbt');
        assert.strictEqual(withCv[1].status, 'cv');
        assert.deepStrictEqual(withCv[1].cv_skills, ['typescript']);
    });

    test('fallback extraction reads min years and marks nice-to-haves as low importance', () => {
        const req = svc.extractRequirementsFallback({
            title: 'Senior Product Manager',
            description: 'Required: 7+ years of product management in analytics.\nGeospatial experience is a plus.\nWe offer great benefits.'
        });
        assert.strictEqual(req.min_years, 7);
        assert.strictEqual(req.title_family, 'product_manager');
        assert.ok(req.requirements.some((r) => /plus/.test(r.text) && r.importance === 'low'));
        assert.ok(!req.requirements.some((r) => /benefits/.test(r.text)));
    });

    test('title honesty requires the gap framing and forbids implying the title', () => {
        const cv = { experience: [{ role: 'Software Developer', period: 'Jan 2019 – Present' }] };
        const job = { title: 'Senior Product Manager', company: 'Acme', description: '7+ years of product management.' };
        const req = svc.extractRequirementsFallback(job);
        const check = svc.checkTitleHonesty(context, job, req, cv, new Date(2026, 9, 1));
        assert.strictEqual(check.status, 'gap');
        assert.ok(check.title_gap);
        assert.deepStrictEqual(check.required.map((r) => r.gap_id), ['senior_pm_title']);

        const implied = { paragraphs: ['At Acme I bring a lot.', 'As a senior product manager for 12 years I shipped roadmaps.'] };
        const bad = svc.runGuards(implied, { context, corpus: '12', company: 'Acme', titleCheck: check });
        const rules = bad.issues.map((i) => i.rule);
        assert.ok(rules.includes('A5_title_implied'), rules.join(','));
        assert.ok(rules.includes('A5_gap_framing'), rules.join(','));
        assert.ok(rules.includes('A5_years_claim'), rules.join(','));

        const honest = {
            paragraphs: [
                'At Acme I bring a lot.',
                context.known_gaps.find((g) => g.id === 'senior_pm_title').approved_framing
            ]
        };
        const ok = svc.runGuards(honest, { context, corpus: '', company: 'Acme', titleCheck: check });
        assert.ok(!ok.issues.some((i) => i.rule.startsWith('A5')), ok.violations.join(' | '));
    });

    test('a title gap without a known_gaps entry only warns', () => {
        const cv = { experience: [{ role: 'Software Developer', period: 'Jan 2019 – Present' }] };
        const job = { title: 'Head of Engineering', company: 'Acme', description: 'Lead the org.' };
        const check = svc.checkTitleHonesty(context, job, svc.extractRequirementsFallback(job), cv);
        assert.strictEqual(check.status, 'gap');
        assert.strictEqual(check.required.length, 0);
        assert.strictEqual(check.warnings.length, 1);
    });

    test('qualifier words must sit in the same sentence as the number', () => {
        const corpus = '465';
        const bare = svc.runGuards({ paragraphs: ['At Acme.', 'Completed automations save ~465 hours per month.'] }, { context, corpus, company: 'Acme' });
        assert.ok(bare.issues.some((i) => i.rule === 'A3_qualifier' && i.severity === 'hard'));
        const qualified = svc.runGuards(
            { paragraphs: ['At Acme.', 'Our internal model estimates ~465 hours saved per month.'] },
            { context, corpus, company: 'Acme' }
        );
        assert.ok(!qualified.issues.some((i) => i.rule === 'A3_qualifier'));
    });

    test('numbers from non-disclosable measurements are blocked', () => {
        const ctx = JSON.parse(JSON.stringify(context));
        ctx.proofs.push({
            id: 'secret',
            theme: 'ops',
            tags: [],
            situation: '',
            action: 'Ran the support desk.',
            result: '777 tickets closed.',
            verified: true,
            measurement: { disclosable: false }
        });
        const { issues } = svc.runGuards({ paragraphs: ['At Acme.', 'I closed 777 tickets.'] }, { context: ctx, corpus: '', company: 'Acme' });
        assert.ok(issues.some((i) => i.rule === 'A2_not_disclosable'));
    });

    test('opening needs the company name plus two job-specific terms', () => {
        const jobTerms = ['hubspot', 'deal logic', 'n8n'];
        const vague = svc.runGuards({ paragraphs: ['I am applying at Acme because it is a great company.'] }, { context, corpus: '', company: 'Acme', jobTerms });
        assert.ok(vague.issues.some((i) => i.rule === 'B2_opening_specific' && i.severity === 'hard'));
        const specific = svc.runGuards(
            { paragraphs: ['I am applying at Acme because I want to own HubSpot deal logic.'] },
            { context, corpus: '', company: 'Acme', jobTerms }
        );
        assert.ok(!specific.issues.some((i) => i.rule.startsWith('B2')));
    });

    test('top requirements must be covered explicitly', () => {
        const requirements = {
            requirements: [
                { text: 'HubSpot', importance: 'high', keywords: ['hubspot'] },
                { text: 'n8n', importance: 'high', keywords: ['n8n'] },
                { text: 'Kubernetes', importance: 'high', keywords: ['kubernetes'] }
            ]
        };
        const miss = svc.runGuards({ paragraphs: ['At Acme I build HubSpot flows.'] }, { context, corpus: '', company: 'Acme', requirements });
        assert.ok(miss.issues.some((i) => i.rule === 'B1_top_requirements'));
        const hit = svc.runGuards({ paragraphs: ['At Acme I build HubSpot flows on n8n.'] }, { context, corpus: '', company: 'Acme', requirements });
        assert.ok(!hit.issues.some((i) => i.rule === 'B1_top_requirements'));
    });

    test('paragraph style rules: numbers, I-openers, length and filler are soft issues', () => {
        const letter = {
            paragraphs: [
                'I am applying at Acme because I want to leverage my 80+ workflows.',
                'I run ~22.5k runs per week.',
                'I coach about 40 staff.',
                words(95)
            ]
        };
        const { issues } = svc.runGuards(letter, { context, corpus: '80 22.5 40', company: 'Acme' });
        const soft = issues.filter((i) => i.severity === 'soft').map((i) => i.rule);
        for (const rule of ['C1_numeric_paragraphs', 'C2_i_openers', 'C3_paragraph_length', 'C4_filler']) {
            assert.ok(soft.includes(rule), `${rule} missing: ${soft.join(',')}`);
        }
    });

    test('custom guards from the context run with their own conditions', () => {
        const ctx = {
            ...context,
            custom_guards: [
                { id: 'no_foo', pattern: '\\bfoo\\b', message: 'No foo.', severity: 'hard' },
                { id: 'need_bar', pattern: '\\bbar\\b', mode: 'require', when_jd_matches: 'kubernetes', message: 'Say bar.' }
            ]
        };
        const a = svc.runGuards({ paragraphs: ['At Acme foo.'] }, { context: ctx, corpus: '', company: 'Acme', jobDescription: 'kubernetes' });
        assert.ok(a.issues.some((i) => i.rule === 'custom:no_foo' && i.severity === 'hard'));
        assert.ok(a.issues.some((i) => i.rule === 'custom:need_bar' && i.severity === 'soft'));
        const b = svc.runGuards({ paragraphs: ['At Acme.'] }, { context: ctx, corpus: '', company: 'Acme', jobDescription: 'python' });
        assert.ok(!b.issues.some((i) => i.rule.startsWith('custom:')));
    });

    test('eval fixtures are well formed and route to the expected profiles', () => {
        const dir = path.join(__dirname, 'fixtures', 'cover_letter_jobs');
        const jobs = fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
        assert.strictEqual(jobs.length, 6);
        for (const j of jobs) {
            assert.ok(j.id && j.title && j.company && j.description.length > 200, j.id);
            assert.ok(['real', 'reconstructed', 'placeholder'].includes(j.source), j.id);
        }
        const byId = Object.fromEntries(jobs.map((j) => [j.id, j]));
        assert.strictEqual(svc.pickPositioningProfile(context, byId.niq_senior_pm).id, 'product_data_platform');
        assert.strictEqual(svc.pickPositioningProfile(context, byId.revops_hubspot).id, 'revops_gtm');
        assert.strictEqual(svc.pickPositioningProfile(context, byId.applied_ai_engineer).id, 'tech_lead_automation');
        assert.strictEqual(svc.extractRequirementsFallback(byId.pt_senior_ai_agentforce).min_years, 5);
    });

    test('validateContext keeps nested fields such as voice_anchors and qualifiers', () => {
        const valid = svc.validateContext(context);
        assert.deepStrictEqual(valid.identity.voice_anchors, context.identity.voice_anchors);
        const withQualifier = context.proofs.find((p) => p.measurement?.qualifier);
        if (withQualifier) {
            assert.ok(valid.proofs.find((p) => p.id === withQualifier.id).measurement.qualifier.words.length);
        }
    });
});
