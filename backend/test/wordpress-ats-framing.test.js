const { test, describe } = require('node:test');
const assert = require('node:assert');

describe('ATS WordPress framing', () => {
    const { _atsInternals: internals } = require('../routes/profile_routes');

    test('reframes WordPress for non-CMS jobs and keeps keywords when the job requires WordPress', () => {
        const jobAi = 'Senior AI Engineer FastAPI PostgreSQL LangGraph';
        const reframed = internals.applyWordPressAtsFraming(
            {
                summary: 'Built WordPress sites and WordPress plugin development for clients.',
                hard_skills: ['Python', 'WordPress', 'WordPress plugin development', 'WooCommerce', 'FastAPI'],
                experience: [
                    {
                        company: 'Freelance',
                        role: 'Engineer',
                        bullets: ['Owned WordPress/WooCommerce properties with custom plugins.']
                    }
                ]
            },
            jobAi
        );
        assert.ok(!/\bwordpress\b/i.test(reframed.summary));
        assert.ok(!reframed.hard_skills.some((s) => /wordpress/i.test(s)));
        assert.ok(reframed.hard_skills.some((s) => /PHP custom plugins/i.test(s)));
        assert.ok(!/\bwordpress\b/i.test(reframed.experience[0].bullets[0]));

        const keepsWp = internals.applyWordPressAtsFraming(
            { summary: 'WordPress expert.', hard_skills: ['WordPress'] },
            'WordPress developer WooCommerce PHP'
        );
        assert.match(keepsWp.summary, /WordPress/i);
    });

    test('dedupes memory fragments and builds evidence lines', () => {
        const merged = internals.dedupeMemoryFragments([
            { text: 'HABITAI platform with 80+ workflows.', source: 'Structured Project: HABITAI', similarity: 0.82 },
            { text: 'HABITAI platform with 80+ workflows.', source: 'CV Auto-Seed', similarity: 0.71 },
            { text: 'PHC replica 5M+ rows synced.', source: 'Teach', similarity: 0.77 }
        ]);
        assert.strictEqual(merged.length, 2);
        const evidence = internals.buildMemoryEvidenceForAts(merged, 2);
        assert.strictEqual(evidence.length, 2);
        assert.ok(evidence[0].includes('HABITAI'));
    });

    test('gives HABITARMOS more bullets than a weaker role and limits repeated project themes', () => {
        const job = 'LangGraph FastAPI agent orchestration';
        const habitarmos = {
            company: 'HABITARMOS / ESTORESRAINHA GROUP',
            role: 'Lead',
            bullets: [
                'Supported HabitArmos PHC commercial volume ~2x nominal (~+60% real terms) vs first year after joining.',
                'Own HABITAI unified platform with 80+ production workflows.',
                'PHC read-replica synced 5M+ rows with 99.1% reliability.',
                'Innovation Hub saved 465 hours per month across 55 projects.',
                'n8n automation runs about 22500 executions each week.',
                'ZohoSync covers 500 distributors in the CRM network.',
                'Delivered the field PWA for 40 technicians.'
            ]
        };
        const weak = {
            company: 'Small Studio',
            role: 'Intern',
            bullets: ['Helped with documents.', 'Filed paperwork weekly.', 'Answered emails for the team.']
        };
        const mixed = internals.separateExperienceAndProjects(
            {
                experience: [habitarmos, weak],
                selected_projects: [
                    {
                        name: 'HABITAI — Unified Platform',
                        impact: 'Own HABITAI unified platform with 80 production workflows.'
                    }
                ]
            },
            job
        );
        assert.ok(mixed.experience[0].bullets.length >= 5);
        assert.ok(mixed.experience[0].bullets.length <= 6);
        assert.ok(mixed.experience[1].bullets.length <= 2);

        assert.strictEqual(
            internals.projectSlotCap([habitarmos], [{ title: 'HABITAI', outcomes: ['HABITAI workflows'] }], 'transformation lead'),
            2
        );
        assert.strictEqual(
            internals.projectSlotCap(
                [habitarmos],
                [{ title: 'SENTINEL', context: 'LangGraph FastAPI agent orchestration for supply chain' }],
                job
            ),
            3
        );
    });

    test('drops non-production case studies unless the job names them', () => {
        const source = internals.buildAtsSourcePayload(
            {
                personal_info: { title: 'Engineer' },
                hard_skills: ['LangGraph'],
                experience: [
                    {
                        company: 'ALYGEN',
                        role: 'Founder',
                        bullets: [
                            'Closed EUR 20k with Alygen CRM in production.',
                            'Portfolio case study SENTINEL v2.3 is not a live product.'
                        ]
                    }
                ],
                projects: [
                    {
                        title: 'SENTINEL v2.3',
                        portfolio_priority: 'portfolio',
                        context: 'Portfolio case study, not a live product. LangGraph FastAPI Kafka.'
                    },
                    {
                        title: 'HABITAI',
                        portfolio_priority: 'flagship',
                        context: 'Production platform with LangGraph, FastAPI, and 80 workflows.'
                    }
                ]
            },
            {},
            {},
            { jobTitle: 'AI Engineer', jobDescription: 'LangGraph FastAPI production agents' }
        );
        assert.ok(source.projects.some((p) => /habitai/i.test(p.title)));
        assert.ok(!source.projects.some((p) => /sentinel/i.test(p.title)));
        assert.ok(!source.experience[0].bullets.some((b) => /sentinel/i.test(b)));
    });

    test('keeps master user_cv.json HABITARMOS bullets single-theme and free of private hourly rate leaks', () => {
        const fs = require('node:fs');
        const path = require('node:path');
        const cvPath = path.join(__dirname, '..', 'user_cv.json');
        if (!fs.existsSync(cvPath)) return;
        const userCv = JSON.parse(fs.readFileSync(cvPath, 'utf8'));
        const habBullets = (userCv.experience || [])
            .filter((e) => /habitarmos|estoresrainha/i.test(e.company || ''))
            .flatMap((e) => e.bullets || []);

        assert.ok(habBullets.length >= 10, 'Expected HABITARMOS experience bullets in user_cv.json');
        for (const bullet of habBullets) {
            assert.ok(!/[€$]\s*\d+\s*\/\s*h/i.test(bullet), `Private hourly rate leaked in bullet: ${bullet}`);
            const themes = internals.bulletThemeIds(bullet);
            assert.ok(
                themes.length <= 1,
                `Expected at most 1 ATS theme for bullet "${bullet}", got: ${JSON.stringify(themes)}`
            );
        }

        const sanitized = internals.sanitizeAtsText(
            'Delivered ~2,890% modeled ROI (~€10k dev investment at €9/h internal cost basis; not audited).'
        );
        assert.ok(!/\/\s*h/i.test(sanitized));

        const masterRoles = (userCv.experience || []).filter((e) => /habitarmos|estoresrainha/i.test(e.company || ''));
        const upgraded = internals.consolidateHabitarmosInExperience(
            [
                {
                    company: 'HABITARMOS / ESTORESRAINHA GROUP',
                    role: 'Digital Transformation Lead & AI/Automation Engineer',
                    period: 'Jan 2026 - Present',
                    bullets: ['Built habitarmos-phc-replica in PostgreSQL for PHC sync.']
                }
            ],
            masterRoles,
            userCv.projects || [],
            'Senior Data Engineer PostgreSQL dbt PHC replica MCP',
            3
        );
        const phcBullet = upgraded[0].bullets.find((b) => /read replica|semantic layer/i.test(b));
        assert.ok(phcBullet, 'Expected PHC replica bullet in consolidated output');
        assert.ok(
            /5M\+|semantic layer|metric regression/i.test(phcBullet),
            `Weak Groq bullet should be upgraded to master user_cv.json bullet, got: ${phcBullet}`
        );

        const wrongOrder = internals.sortRoleTimelineDescending([
            { role: 'Senior AI', period: 'Jan 2024 - Dec 2025' },
            { role: 'Lead', period: 'Jan 2026 - Present' },
            { role: 'Developer', period: 'Jul 2020 - Dec 2023' }
        ]);
        assert.strictEqual(wrongOrder[0].period, 'Jan 2026 - Present');
        assert.strictEqual(wrongOrder[1].period, 'Jan 2024 - Dec 2025');
        assert.strictEqual(wrongOrder[2].period, 'Jul 2020 - Dec 2023');
    });

    test('ensurePhcSemanticBulletOnCv upgrades shallow PHC bullets', () => {
        const metrics = {
            phc_replica_snapshot: {
                semantic_layer: {
                    mart_schemas: ['habitarmos_mart', 'estores_mart'],
                    dbt_models_habitarmos: 35,
                    dbt_tests_habitarmos: 58,
                    dbt_models_estores: 32,
                    dbt_tests_estores: 56,
                    eval_qa_gold_pass: '49/49',
                    eval_regression_questions: 49,
                    metrics_accountant_validation: 'pending',
                    reconciliation_findings: [
                        'a revenue overstatement of more than 2.5x (delivery notes and pro-formas being summed)',
                        'a 200x currency/balance bug before it reached the CRM'
                    ]
                }
            }
        };
        const cv = {
            experience: [
                {
                    company: 'HABITARMOS',
                    bullets: ['Architected habitarmos-phc-replica: 5M+ rows, dbt marts, and MCP metric tools.']
                }
            ]
        };
        const upgraded = internals.ensurePhcSemanticBulletOnCv(cv, metrics, 'Applied AI Engineer agents data');
        const b = upgraded.experience[0].bullets[0];
        assert.match(b, /58 tests/);
        assert.match(b, /49-question metric regression eval/);
        assert.match(b, /2\.5x/);
        assert.match(b, /200x currency/);
        assert.match(b, /accountant sign-off pending/);
        assert.doesNotMatch(b, /obter_metrica|metricas\.yaml|habitarmos-phc-replica|41\/41/);

        const untouched = internals.ensurePhcSemanticBulletOnCv(cv, metrics, 'Retail store manager, customer service, merchandising');
        assert.strictEqual(untouched, cv, 'Non-data jobs should not get the semantic-layer bullet forced in');
    });

    test('applyInterviewHonestLanguage softens overclaims', () => {
        const fixed = internals.applyInterviewHonestLanguage({
            summary: 'Built evaluation layers for autonomous agents and robust evaluation frameworks.',
            experience: [
                {
                    company: 'HABITARMOS',
                    bullets: [
                        'Built comprehensive evaluation and observability pipelines for autonomous agents.',
                        'Exposed metrics via MCP obter_metrica and semantic/metricas.yaml in habitarmos-phc-replica.'
                    ]
                }
            ]
        });
        assert.ok(!/autonomous agents/i.test(fixed.summary));
        assert.ok(/MCP/i.test(fixed.summary) || /governed/i.test(fixed.summary));
        assert.match(fixed.summary, /evaluation suite for governed metrics/);
        assert.doesNotMatch(fixed.summary, /frameworks?/i);
        assert.ok(/data-quality monitoring/i.test(fixed.experience[0].bullets[0]));
        assert.doesNotMatch(fixed.experience[0].bullets[1], /obter_metrica|metricas\.yaml|habitarmos-phc-replica/);
    });

    test('keeps company growth out of the summary and canonicalizes the growth bullet', () => {
        const fixed = internals.applyInterviewHonestLanguage({
            summary:
                'AI engineer with 80+ production workflows and supported a 2x commercial volume increase. Built MCP tools for governed metrics across two companies.',
            experience: [
                {
                    company: 'HABITARMOS / ESTORESRAINHA GROUP',
                    bullets: [
                        'Supported owner-partner digital programs while HabitArmos PHC commercial volume ~2x nominal (~+60% real terms).',
                        'Scaled 80+ production workflows.'
                    ]
                },
                { company: 'Other Co', bullets: ['Cut deploy time 2x with CI caching.'] }
            ]
        });
        assert.doesNotMatch(fixed.summary, /commercial volume|2x/i);
        assert.match(fixed.summary, /80\+ production workflows/);
        assert.match(fixed.summary, /governed metrics/);
        assert.strictEqual(fixed.experience[0].bullets[0], internals.HABITARMOS_REVENUE_FACT);
        assert.match(fixed.experience[0].bullets[0], /^Contributed to .* grew ~2x nominal/);
        assert.strictEqual(fixed.experience[1].bullets[0], 'Cut deploy time 2x with CI caching.');

        assert.strictEqual(
            internals.stripCompanyGrowthFromSummary('Shipped agents that run 2x faster on 5 servers today.'),
            'Shipped agents that run 2x faster on 5 servers today.'
        );
    });

    test('flags metrics borrowed from another employer', () => {
        const coachingCorpus = 'client-site.example: ~2 leads/week to ~5-10 leads/day; landing pages and booking funnels.'.toLowerCase();
        assert.ok(
            internals.bulletHasForeignMetrics('Grew the coaching site to 15k+ monthly visits and 5-10 leads/day.', coachingCorpus)
        );
        assert.ok(
            !internals.bulletHasForeignMetrics('Lifted leads from ~2/week to ~5-10/day with booking funnels.', coachingCorpus)
        );
        assert.deepStrictEqual(internals.extractClaimedMetricNumbers('Since 2019 ran 2,890% ROI on 5 projects'), ['2890']);

        const grounded = internals.groundExperienceBullets(
            [
                {
                    company: 'Coach Client',
                    role: 'Web Developer',
                    bullets: ['Grew the coaching landing pages to 15k+ monthly visits with booking funnels.']
                }
            ],
            [
                {
                    company: 'Coach Client',
                    role: 'Web Developer',
                    bullets: ['Built landing pages and booking funnels: ~2 leads/week to ~5-10 leads/day.']
                }
            ],
            [],
            'web developer'
        );
        assert.ok(!grounded[0].bullets.some((b) => /15k/.test(b)), JSON.stringify(grounded[0].bullets));
    });

    test('gates interview-risky skills on the job description', () => {
        const cv = {
            hard_skills: ['Python', 'LangGraph', 'Looker', 'Vertex AI', 'Qdrant', 'dbt'],
            core_competencies: { technical: ['LangGraph agents', 'PostgreSQL'] }
        };
        const gated = ['LangGraph', 'Looker', 'Vertex AI', 'Qdrant'];
        const noMention = internals.filterDefensibleSkillsOnCv(cv, 'Data engineer dbt Python PostgreSQL', gated);
        assert.deepStrictEqual(noMention.hard_skills, ['Python', 'dbt']);
        assert.deepStrictEqual(noMention.core_competencies.technical, ['PostgreSQL']);

        const mentioned = internals.filterDefensibleSkillsOnCv(cv, 'We use Vertex AI and LangGraph', gated);
        assert.ok(mentioned.hard_skills.includes('Vertex AI'));
        assert.ok(mentioned.hard_skills.includes('LangGraph'));
        assert.ok(!mentioned.hard_skills.includes('Looker'));
    });

    test('finalizeTailoredExperience drops duplicate field PWA bullets and keeps the long-term client on ALYGEN', () => {
        const source = [
            {
                company: 'ALYGEN (freelance B2B practice)',
                bullets: [
                    'Run ALYGEN, the trading name for my freelance B2B services: closed €20k+ in client work.',
                    'Built Alygen CRM scaling outreach from ~4 to ~200 leads/day.',
                    'Long-term e-commerce and events client: three production sites from zero, inbound leads from ~2/week to ~5-10/day.'
                ]
            }
        ];
        const finalized = internals.finalizeTailoredExperience(
            {
                experience: [
                    {
                        company: 'HABITARMOS / ESTORESRAINHA GROUP',
                        bullets: [
                            'Delivered app-tecnicos PWA for 40 daily users with Twenty CRM sync.',
                            'Delivered a field-service Progressive Web App in production for 40 daily users with GraphQL sync to Twenty CRM.',
                            'Scaled 80+ production workflows.'
                        ]
                    },
                    {
                        company: 'ALYGEN (freelance B2B practice)',
                        bullets: [
                            'Created Alygen CRM with React and FastAPI.',
                            'Built resilient local-first application architectures with robust automated testing suites.',
                            'Generated €20k+ in closed B2B contracts.'
                        ]
                    }
                ]
            },
            source,
            'Applied AI Engineer MCP CRM'
        );
        const hab = finalized.experience[0].bullets;
        assert.strictEqual(hab.filter((b) => /\b40 daily users\b/i.test(b)).length, 1);
        const aly = finalized.experience[1].bullets;
        assert.ok(aly.some((b) => /long-term e-commerce/i.test(b)));
        assert.ok(!aly.some((b) => /robust automated testing/i.test(b)));
    });

    test('applyInterviewHonestLanguage softens summary LLM agent claims', () => {
        const fixed = internals.applyInterviewHonestLanguage({
            summary:
                'Engineer building production LLM agents and tool-calling over CRM and ERP databases for enterprise clients.',
            experience: []
        });
        assert.match(fixed.summary, /read-only MCP/i);
        assert.doesNotMatch(fixed.summary, /production LLM agents/i);
        assert.doesNotMatch(fixed.summary, /tool-calling over CRM and ERP/i);
    });

    test('dedupeOverlappingHardSkills removes repeated technologies', () => {
        const deduped = internals.dedupeOverlappingHardSkills([
            'Model Context Protocol (MCP) & Agent Orchestration',
            'Model Context Protocol (MCP)',
            'Python & FastAPI Backend Development',
            'Python',
            'FastAPI',
            'TypeScript',
            'PostgreSQL',
            'Docker, CI/CD & Production Reliability',
            'Docker'
        ]);
        assert.ok(deduped.length <= 6);
        assert.strictEqual(deduped.filter((s) => /\bmcp\b/i.test(s)).length, 1);
        assert.strictEqual(deduped.filter((s) => /\bpython\b/i.test(s)).length, 1);
        assert.strictEqual(deduped.filter((s) => /\bfastapi\b/i.test(s)).length, 1);
        assert.strictEqual(deduped.filter((s) => /\bdocker\b/i.test(s)).length, 1);
    });

    test('mergeAtsHardSkills keeps capability phrases and concrete tools', () => {
        const merged = internals.mergeAtsHardSkills(
            [
                'Agentic Workflows & Orchestration',
                'Model Context Protocol (MCP)',
                'Python',
                'FastAPI'
            ],
            ['PostgreSQL', 'LangGraph', 'n8n', 'dbt'],
            8
        );
        assert.ok(merged[0].includes('Agentic'));
        assert.ok(merged.some((s) => /PostgreSQL/i.test(s)));
        assert.ok(merged.some((s) => /LangGraph/i.test(s)));
        assert.strictEqual(merged.length, 8);
    });

    test('drops Ansible and pins Risk Radar on a DevOps job', () => {
        const profile = {
            hard_skills: ['Python', 'Docker', 'Prometheus', 'Grafana'],
            projects: [],
            experience: []
        };
        const stripped = internals.stripUnauthorizedClaimsFromCv(
            {
                summary: 'Built Ansible playbooks and Prometheus alerts.',
                target_headline: 'DevOps with Ansible',
                hard_skills: ['Python', 'Ansible', 'Prometheus', 'Docker'],
                experience: [{ company: 'HABITARMOS', bullets: ['Automated deploys with Ansible and Docker.'] }],
                selected_projects: [],
                keywords_used: ['Ansible', 'Prometheus']
            },
            profile
        );
        assert.ok(!/ansible/i.test(stripped.summary));
        assert.ok(!stripped.hard_skills.some((s) => /ansible/i.test(s)));
        assert.ok(stripped.hard_skills.includes('Prometheus'));

        const tailored = {
            experience: [{ company: 'HABITARMOS', bullets: ['Scaled n8n workflows for ERP sync.'] }],
            selected_projects: []
        };
        internals.ensureRankedProjectsOnCv(
            tailored,
            [
                { title: 'HABITAI Platform', outcomes: ['80 workflows'], context: 'operations cockpit' },
                {
                    title: 'Container Risk Radar',
                    outcomes: ['Prometheus and Grafana fleet score'],
                    context: 'Docker observability stack with Loki alerting'
                }
            ],
            2,
            'Senior DevOps Engineer Prometheus Grafana observability SRE'
        );
        assert.ok(
            tailored.selected_projects.some((p) => /risk radar|prometheus|grafana/i.test(`${p.name} ${p.impact}`)),
            'DevOps tailor should keep Risk Radar even when only 2 project slots'
        );
    });
});
