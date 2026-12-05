// Structured CV facts for LangGraph agents (no route coupling)
const fs = require('fs');
const path = require('path');
const knowledgeService = require('./knowledge_service');

const DOMAIN_CLUSTERS = [
    {
        name: 'ai_agents',
        jobTerms: ['llm', 'agent', 'agentic', 'langgraph', 'crewai', 'rag', 'vector', 'pgvector', 'qdrant', 'embedding', 'generative', 'genai', 'mcp', 'prompt', 'openai', 'gemini', 'groq', 'vertex'],
        projectTerms: ['langgraph', 'crewai', 'mcp', 'qdrant', 'pgvector', 'docling', 'colpali', 'vertex', 'agent', 'rag', 'semantic']
    },
    {
        name: 'data_elt_erp',
        jobTerms: ['data', 'etl', 'elt', 'warehouse', 'dbt', 'sql', 'postgres', 'postgresql', 'pipeline', 'erp', 'crm', 'sync', 'replica', 'analytics', 'bi', 'looker', 'metabase', 'schema', 'dashboard'],
        projectTerms: ['phc', 'dbt', 'elt', 'replica', 'sql server', 'postgresql', 'jsonb', 'bigin', 'twenty', 'looker', 'metabase', 'habitarmos_mart', 'reconciliation', 'watermark']
    },
    {
        name: 'workflow_automation',
        jobTerms: ['n8n', 'make.com', 'make', 'zapier', 'integromat', 'workflow', 'automation', 'webhook', 'low-code', 'ipaas'],
        projectTerms: ['n8n', 'make.com', 'zoho flow', 'workflow', 'control tower', '22.5k']
    },
    {
        name: 'fullstack_product',
        jobTerms: ['react', 'next', 'nextjs', 'typescript', 'frontend', 'fullstack', 'full-stack', 'pwa', 'node', 'express', 'fastapi', 'api', 'graphql', 'ui', 'ux', 'tailwind', 'web'],
        projectTerms: ['next.js', 'react', 'typescript', 'fastapi', 'pwa', 'dexie', 'graphql', 'tailwind', 'node.js', 'express', 'vite']
    },
    {
        name: 'devops_observability',
        jobTerms: ['devops', 'sre', 'observability', 'prometheus', 'grafana', 'loki', 'docker', 'linux', 'cloud', 'monitoring', 'alerting', 'telemetry', 'opentelemetry', 'ci/cd', 'infra'],
        projectTerms: ['prometheus', 'promql', 'grafana', 'loki', 'logql', 'alertmanager', 'cadvisor', 'docker compose', 'hetzner', 'opentelemetry', 'risk_score']
    },
    {
        name: 'leadership_transformation',
        jobTerms: ['lead', 'principal', 'staff', 'architect', 'transformation', 'director', 'head', 'manager', 'finops', 'roi', 'roadmap', 'stakeholder', 'scrum', 'agile', 'pmo', 'strategy', 'operations'],
        projectTerms: ['innovation hub', 'roi', 'finops', 'control tower', 'owner', 'coaching', 'portfolio', 'turnaround', 'cockpit']
    }
];

function tokenizeForJdMatch(text) {
    return (text || '')
        .toLowerCase()
        .replace(/[^a-z0-9+#./\s-]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length > 2);
}

function domainAlignmentBonus(blobStrLower, jobTextLower) {
    let bonus = 0;
    for (const cluster of DOMAIN_CLUSTERS) {
        const jobHits = cluster.jobTerms.filter((t) => jobTextLower.includes(t)).length;
        if (jobHits === 0) continue;
        const projHits = cluster.projectTerms.filter((t) => blobStrLower.includes(t)).length;
        if (projHits > 0) {
            bonus += Math.min(18, jobHits * 2 + projHits * 2);
        }
    }
    return bonus;
}

function jdOverlapScore(blob, jobText) {
    const jobTokens = tokenizeForJdMatch(jobText);
    if (!jobTokens.length) return 0;
    const blobStr = typeof blob === 'string' ? blob : JSON.stringify(blob);
    const blobLower = blobStr.toLowerCase();
    const jobLower = (jobText || '').toLowerCase();
    const blobTokens = tokenizeForJdMatch(blobStr);
    const uniqueMatchedJobTokens = new Set();
    let totalHits = 0;
    for (const t of blobTokens) {
        for (const jt of jobTokens) {
            if (jt === t || (t.length >= 4 && jt.length >= 4 && (jt.includes(t) || t.includes(jt)))) {
                uniqueMatchedJobTokens.add(jt);
                totalHits++;
                break;
            }
        }
    }
    return uniqueMatchedJobTokens.size * 3 + Math.min(20, totalHits) + domainAlignmentBonus(blobLower, jobLower);
}

function sanitizeOperationalMetrics(metrics) {
    if (!metrics || typeof metrics !== 'object') return null;
    const copy = { ...metrics };
    delete copy.innovation_hub_roi_cost_basis;
    return copy;
}

function flattenProjectTech(project) {
    const out = [];
    if (Array.isArray(project.technologies)) out.push(...project.technologies);
    if (Array.isArray(project.tech_stack)) out.push(...project.tech_stack);
    if (project.tech_stack && typeof project.tech_stack === 'object' && !Array.isArray(project.tech_stack)) {
        Object.values(project.tech_stack).forEach((v) => {
            if (Array.isArray(v)) out.push(...v);
            else if (typeof v === 'string') out.push(v);
        });
    }
    if (Array.isArray(project.edges_skills)) out.push(...project.edges_skills);
    const seen = new Set();
    const unique = [];
    for (const item of out) {
        const s = String(item).trim();
        if (!s) continue;
        const key = s.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            unique.push(s);
        }
    }
    return unique.slice(0, 20);
}

const DIGEST_CASE_STUDY_RE =
    /case study|not a live product|not deployed|not production|portfolio lab|alpha experiment|alpha test/i;

function isDigestCaseStudy(project, jobText) {
    const blob = `${project?.title || project?.name || ''} ${project?.context || ''} ${project?.strategic_weight || ''}`;
    if (!DIGEST_CASE_STUDY_RE.test(blob)) return false;
    const named = blob.match(/\bsentinel\b|\bpraxis\b/gi) || [];
    return !named.some((name) => new RegExp(`\\b${name}\\b`, 'i').test(jobText || ''));
}

function loadMasterCv() {
    const cvPath = path.join(__dirname, '..', 'user_cv.json');
    const examplePath = path.join(__dirname, '..', 'user_cv.json.example');
    const activePath = fs.existsSync(cvPath) ? cvPath : (fs.existsSync(examplePath) ? examplePath : null);
    if (!activePath) return {};
    return JSON.parse(fs.readFileSync(activePath, 'utf8'));
}

/**
 * Short factual digest for agent prompts (ranked by job context).
 */
function buildCandidateDigest(jobContext = {}) {
    const master = loadMasterCv();
    const kb = knowledgeService.knowledgeBase || {};
    const identity = kb.identity || {};
    const jdText = `${jobContext.jobTitle || ''} ${jobContext.jobDescription || ''}`;
    const priorityBoost = { flagship: 15, high: 8 };

    const projects = knowledgeService.mergeProjects(master.projects, identity.relationalProjects)
        .filter((p) => p && p.portfolio_priority !== 'low' && !isDigestCaseStudy(p, jdText))
        .sort((a, b) => {
            const scoreA = jdOverlapScore(a, jdText) + (priorityBoost[a.portfolio_priority] || 0);
            const scoreB = jdOverlapScore(b, jdText) + (priorityBoost[b.portfolio_priority] || 0);
            return scoreB - scoreA;
        })
        .slice(0, 8)
        .map((p) => ({
            id: p.id || '',
            title: p.title || p.name,
            company: p.company,
            period: p.period || '',
            link: p.link || '',
            repository: p.repository || '',
            context: (p.context || p.description || '').substring(0, 420),
            bullets: (p.bullets || p.implementation_highlights || []).slice(0, 5),
            outcomes: (p.edges_outcomes || p.outcomes || []).slice(0, 5),
            tech: flattenProjectTech(p)
        }));

    const experience = (master.experience || [])
        .sort((a, b) => {
            const blobA = `${a.role} ${a.company} ${(a.bullets || []).join(' ')}`;
            const blobB = `${b.role} ${b.company} ${(b.bullets || []).join(' ')}`;
            return jdOverlapScore(blobB, jdText) - jdOverlapScore(blobA, jdText);
        })
        .slice(0, 5)
        .map((exp) => ({
            company: exp.company,
            role: exp.role,
            period: exp.period,
            bullets: (exp.bullets || []).slice(0, 6)
        }));

    const hardSkills = Array.isArray(master.hard_skills)
        ? master.hard_skills
        : (identity.topSkills || kb.skills || []);

    return {
        personal_info: master.personal_info || identity.personal_info || {},
        summary: (master.summary || identity.summary || '').substring(0, 900),
        experience,
        projects,
        hard_skills: hardSkills.slice(0, 48),
        soft_skills: (master.soft_skills || identity.softSkills || []).slice(0, 18),
        operational_metrics: sanitizeOperationalMetrics(master.operational_metrics || identity.operational_metrics || null),
        dev_tooling: master.dev_tooling || null,
        education: (master.education || identity.education || []).slice(0, 4),
        certifications: (master.certifications || identity.certifications || []).slice(0, 10),
        languages: (master.languages || identity.languages || []).slice(0, 6)
    };
}

/**
 * UI-facing summary: how vector memory + digest align with the job (no secrets).
 */
function buildAtsContextInsights(jobContext = {}, memoryFragments = [], digest = null) {
    const jdText = `${jobContext.jobTitle || ''} ${jobContext.jobDescription || ''}`;
    const master = loadMasterCv();
    const allProjects = knowledgeService.mergeProjects(
        master.projects,
        (knowledgeService.knowledgeBase || {}).identity?.relationalProjects
    );

    const priorityBoost = { flagship: 15, high: 8 };
    const ranked_projects = allProjects
        .filter((p) => p && p.portfolio_priority !== 'low' && !isDigestCaseStudy(p, jdText))
        .map((p) => {
            const jdScore = jdOverlapScore(p, jdText);
            const boost = priorityBoost[p.portfolio_priority] || 0;
            const blob = `${p.context || ''} ${(p.bullets || []).join(' ')}`;
            return {
                title: p.title || p.name || 'Project',
                company: p.company || '',
                portfolio_priority: p.portfolio_priority || 'standard',
                relevance_score: jdScore + boost,
                period: p.period || '',
                repository: p.repository || '',
                tech: flattenProjectTech(p).slice(0, 6),
                highlight: blob.substring(0, 120)
            };
        })
        .sort((a, b) => b.relevance_score - a.relevance_score)
        .slice(0, 8);

    const memory_hits = (memoryFragments || [])
        .slice(0, 8)
        .map((m) => ({
            source: m.source || 'candidate_memory',
            similarity_percent: Math.min(99, Math.max(0, Math.round((m.similarity || 0) * 100))),
            snippet: String(m.text || '')
                .replace(/\s+/g, ' ')
                .trim()
                .substring(0, 240)
        }))
        .filter((m) => m.snippet.length > 20);

    const experience_focus = (digest?.experience || master.experience || [])
        .slice(0, 4)
        .map((e) => ({
            company: e.company,
            role: e.role,
            period: e.period
        }));

    const metrics = sanitizeOperationalMetrics(digest?.operational_metrics || master.operational_metrics || null);
    const metric_highlights = [];
    if (metrics) {
        const wfCount = metrics.production_workflows || metrics.n8n_production_workflows;
        if (wfCount) {
            metric_highlights.push(`${wfCount} production workflows (n8n, Zoho Flow, Make.com)`);
        }
        if (metrics.n8n_executions_last_7_days) {
            metric_highlights.push(`n8n: ~${metrics.n8n_executions_last_7_days.toLocaleString('en-US')} runs / 7d`);
        }
        if (metrics.zoho_flow_executions_last_month) {
            metric_highlights.push(`Zoho Flow: ~${metrics.zoho_flow_executions_last_month.toLocaleString('en-US')} runs / month`);
        }
        const phcSnap = metrics.phc_replica_snapshot;
        if (phcSnap?.raw_rows_total) {
            const rowsM = (phcSnap.raw_rows_total / 1e6).toFixed(2);
            const catalog = metrics.phc_erp_combined_base_tables
                ? `; PHC catalog ~${metrics.phc_erp_combined_base_tables.toLocaleString('en-US')} tables (allowlist)`
                : '';
            metric_highlights.push(
                `PHC ELT replica: ~${rowsM}M rows (${phcSnap.sync_entities_habitarmos} HA + ${phcSnap.sync_entities_estores} ES entities, ~${phcSnap.database_size_gb} GB)${catalog}`
            );
        } else if (metrics.phc_erp_combined_base_tables) {
            metric_highlights.push(
                `PHC ELT replica: allowlisted sync from ~${metrics.phc_erp_combined_base_tables.toLocaleString('en-US')} PHC catalog tables`
            );
        }
        if (metrics.bigin_crm_snapshot?.accounts) {
            metric_highlights.push(`Zoho Bigin EU: 500+ distributors (${metrics.bigin_crm_snapshot.accounts} accounts, ${metrics.bigin_crm_snapshot.contacts.toLocaleString('en-US')} contacts)`);
        }
    }

    return {
        vector_memory_count: memory_hits.length,
        memory_hits,
        ranked_projects,
        experience_focus,
        metric_highlights: metric_highlights.slice(0, 6),
        data_sources: [
            'Master CV (user_cv.json, read fresh per request)',
            'Knowledge base identity & merged relational projects',
            'Job-ranked experience, projects, skills, certifications (digest)',
            'operational_metrics & tailor_anchors (impact metrics)',
            memory_hits.length
                ? `PostgreSQL pgvector candidate_memory (${memory_hits.length} semantic hits, dual query)`
                : 'Vector memory (no strong hits — CV + KB only; ingest projects/CV to populate)',
            'Scout + Strategist agent briefing (AI engine)'
        ]
    };
}

module.exports = {
    buildCandidateDigest,
    buildAtsContextInsights
};
