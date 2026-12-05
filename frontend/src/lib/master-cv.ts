import type { AtsPdfCv } from './ats-pdf-export';

type NeuralProject = {
  id?: string;
  title?: string;
  name?: string;
  period?: string;
  company?: string;
  context?: string;
  link?: string;
  repository?: string;
  portfolio_priority?: string;
  edges_outcomes?: string[];
  outcomes?: string[];
  edges_skills?: string[];
  tech_stack?: string[] | Record<string, string[]>;
};

const PRIORITY_RANK: Record<string, number> = {
  flagship: 0,
  high: 1,
  medium: 2,
  portfolio: 3,
  supporting: 4,
  low: 5
};

const SKILL_DENY =
  /wordpress|woocommerce|html\/css|^html$|^css$|\bphp\b|awstats|cpanel|cursor pro|cloud code|antigravity/i;

const TECH_NOISE_RE =
  /habitarmos|estores|hetzner|\bvps\b|ssh tunnel|alpha v|13\/13|isolated local|multi-tenant|batched reads|watermark|discord\.py-style|textfile collector|optional|profile|monolith|microservices-ready|plugin signals|yaml weights/i;

const SENIOR_SKILL_ORDER = [
  'Python',
  'TypeScript',
  'FastAPI',
  'React',
  'Next.js',
  'PostgreSQL',
  'SQL Server',
  'dbt',
  'Docker Compose',
  'Linux',
  'GitHub Actions',
  'n8n',
  'Make.com',
  'Celery',
  'Redis',
  'Model Context Protocol (MCP)',
  'LangGraph',
  'Qdrant',
  'Docling',
  'Twenty CRM',
  'Zoho Bigin',
  'Vitest',
  'GraphQL',
  'Hetzner Cloud',
  'Metabase',
  'pgvector',
  'Prometheus',
  'Grafana',
  'Playwright'
];

/** Clean external CV copy: fix symbols, normalize units, strip draft dates & confidential infra leaks. */
export function sanitizeMasterCvText(text: string): string {
  if (!text) return '';
  let t = String(text);
  // Normalize Unicode arrows and math symbols missing from Roboto VFS.
  t = t.replace(/\s*\u2194\s*/g, ' - ');
  t = t.replace(/(?<=[A-Za-z0-9])\u2014(?=[A-Za-z0-9])/g, ' - ');
  t = t.replace(/\u2014|\u2013|\u2192|\u21D2/g, '-');
  t = t.replace(/\u2264/g, '<=');
  t = t.replace(/\u2265/g, '>=');
  t = t.replace(/\u2248/g, '~');
  t = t.replace(/\u2260/g, '!=');
  t = t.replace(/\u00D7/g, 'x');
  t = t.replace(/\u2026/g, '...');

  // Fix awkward numbers and draft units.
  t = t.replace(/(\b[\d,]+\b)\s+(?:structured\s+)?LFG\s+requests\s+and\s+\1\s+weekly\s+active\s+users/gi, '$1 structured LFG requests');
  t = t.replace(/\b(?:runs|executions)\s*\/\s*7d\b/gi, 'runs per week');
  t = t.replace(/\b(?:runs|executions)\s*\/\s*month\b/gi, 'runs per month');
  t = t.replace(/\bin\s+7d\b/gi, 'per week');
  t = t.replace(/\b24\s*\+\s*22\s+tables\b/gi, '46 tables across two companies');

  // Remove confidentiality leaks (hosting provider, internal tunnel/schema/repo names).
  t = t.replace(/,?\s*~?8\.9\s*GB\s+PostgreSQL\b/gi, '');
  t = t.replace(/\(\s*Docker\s*,\s*SSH\s+tunnel\s+to\s+VPS\s*\)/gi, '(Docker)');
  t = t.replace(/,?\s*SSH\s+tunnel(?:\s+to\s+VPS|\s+from\s+company\s+PC)?/gi, '');
  t = t.replace(/\s+on\s+Hetzner(?:\s+VPS|\s+Cloud)?\b/gi, '');
  t = t.replace(/\bHetzner\s+(?:VPS|Cloud)\b/gi, 'cloud VPS');
  t = t.replace(/\bhabitarmos-phc-replica\b/gi, 'the PHC ERP cloud read replica');
  t = t.replace(/\bLAN\s+SQL\b/gi, 'on-prem SQL');
  t = t.replace(/\bon\s+the\s+VPS\s*\([^)]*schemas[^)]*\)/gi, 'in multi-tenant PostgreSQL');
  t = t.replace(/\b(?:habitarmos|estores)_(?:raw|mart|curated)\b/gi, 'multi-tenant schema');
  t = t.replace(/\bDiscord\s+observability\b/gi, 'automated failure alerting');

  // Strip scattered inline snapshot dates and defensive disclaimers.
  t = t.replace(
    /\s*\((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+20\d{2}(?:[^)]{0,45})?\)/gi,
    ''
  );
  t = t.replace(/\s*\(internal\s+figures[^)]*\)/gi, '');
  t = t.replace(/\s*\(not\s+audited\)/gi, '');
  t = t.replace(/,?\s*and\s+~?2,890%\s+modeled\s+ROI[^.;,]*/gi, '');
  t = t.replace(/,?\s*~?2,890%\s+modeled\s+ROI[^.;,]*/gi, '');

  // Clean stray spacing and empty parens.
  t = t.replace(/\(\s*\)/g, '');
  t = t.replace(/\s+([,.;:])/g, '$1');
  t = t.replace(/,\s*,/g, ',');
  t = t.replace(/\s{2,}/g, ' ');
  return t.trim();
}

function cleanProjectTitle(title: string): string {
  return sanitizeMasterCvText(title)
    .replace(/\s*\((?:Alpha Test|Portfolio Case Study|Portfolio)\)\s*$/i, '')
    .replace(/\s*-\s*$/g, '')
    .trim();
}

function ensureSentence(text: string): string {
  const t = sanitizeMasterCvText(text).replace(/(\.\.)+$/, '').trim();
  if (!t) return '';
  return /[.!?)]$/.test(t) ? t : `${t}.`;
}

function seniorSkills(skills: string[]): string[] {
  const allowed = skills.filter((skill) => skill && !SKILL_DENY.test(skill));
  const picked: string[] = [];
  for (const want of SENIOR_SKILL_ORDER) {
    const hit = allowed.find((skill) => skill.toLowerCase() === want.toLowerCase());
    if (hit && !picked.includes(hit)) picked.push(hit);
  }
  for (const skill of allowed) {
    if (!picked.includes(skill)) picked.push(skill);
  }
  return picked;
}

function isCommodityWebProject(project: NeuralProject): boolean {
  const blob = `${project.title || ''} ${(project.edges_skills || []).join(' ')} ${project.context || ''}`;
  if (/alygen crm|risk radar|phc|habitai|orcamentos|app-tecnicos|zohosync|lfg|praxis|casa/i.test(blob)) {
    return false;
  }
  return /wordpress|html\/css|woocommerce/i.test(blob);
}

function flattenTech(project: NeuralProject, limit = 6): string[] {
  const out: string[] = [];
  // Prefer curated skill tags first; fall back to short clean tokens from tech_stack.
  if (Array.isArray(project.edges_skills)) out.push(...project.edges_skills);
  if (Array.isArray(project.tech_stack)) out.push(...project.tech_stack);
  else if (project.tech_stack && typeof project.tech_stack === 'object') {
    for (const value of Object.values(project.tech_stack)) {
      if (Array.isArray(value)) out.push(...value);
    }
  }
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const item of out) {
    const text = sanitizeMasterCvText(String(item || ''));
    const key = text.toLowerCase();
    if (
      !text ||
      text.length > 28 ||
      seen.has(key) ||
      SKILL_DENY.test(text) ||
      TECH_NOISE_RE.test(text) ||
      /\([^)]*\d/.test(text)
    ) {
      continue;
    }
    seen.add(key);
    unique.push(text);
  }
  const rankMap = new Map(SENIOR_SKILL_ORDER.map((s, idx) => [s.toLowerCase(), idx]));
  const isInfraOrAi = (s: string) =>
    /prometheus|loki|grafana|alertmanager|docker|postgres|pgvector|fastapi|opentelemetry|langfuse|mcp|oauth|alembic|python|typescript|next\.?js|react/i.test(s);
  const sorted = [...unique].sort((a, b) => {
    const aUi = /tailwind|shadcn|tremor/i.test(a) ? 1 : 0;
    const bUi = /tailwind|shadcn|tremor/i.test(b) ? 1 : 0;
    if (aUi !== bUi) return aUi - bUi;
    const aCore = isInfraOrAi(a) ? 0 : 1;
    const bCore = isInfraOrAi(b) ? 0 : 1;
    if (aCore !== bCore) return aCore - bCore;
    const ra = rankMap.get(a.toLowerCase()) ?? 999;
    const rb = rankMap.get(b.toLowerCase()) ?? 999;
    return ra - rb;
  });
  return sorted.slice(0, limit);
}

function projectImpact(project: NeuralProject): string {
  const outcomes = [...(project.edges_outcomes || []), ...(project.outcomes || [])]
    .map((line) =>
      sanitizeMasterCvText(
        String(line || '')
          .replace(/\([^)]*not audited[^)]*\)/gi, '')
          .replace(/€7M\+[^.;]*/gi, '')
      )
    )
    .filter((line) => line && !/internal figures|2,890|€6,100|not validated/i.test(line));
  if (outcomes.length) {
    return outcomes.slice(0, 2).map(ensureSentence).join(' ');
  }
  const context = sanitizeMasterCvText(String(project.context || ''));
  const first = context.split(/(?<=[.!?])\s+/)[0] || '';
  return ensureSentence(first.slice(0, 260));
}

const ALYGEN_IMPACT_BULLETS = [
  'Built Alygen CRM (https://github.com/alyekseyenko/alygen) for my B2B practice (React, Node.js, FastAPI, pgvector): Chromium audits, ML scoring, and multi-agent outreach scaled prospecting ~4 to ~200 leads/day (<3-min proposals), auditing 6,000+ SMBs and closing €20k+.',
  'Long-term e-commerce and events client: three production sites from zero, inbound leads from ~2/week to ~5-10/day, with e-commerce and event ticketing still running after 3+ years.'
];

const UNTRUSTED_CLAIM_RE =
  /2409|€\s*814|814\s*k|75\+\s*(?:workflow|agentic)|396\s*h|33[-‑]person|ragas|90%\s*reduction|hallucination rate/i;

function isUntrustedProject(project: NeuralProject): boolean {
  const blob = [
    project.title,
    project.name,
    project.context,
    ...(project.edges_outcomes || []),
    ...(project.outcomes || [])
  ].join(' ');
  return UNTRUSTED_CLAIM_RE.test(blob);
}

const VAGUE_GROWTH_BULLET_RE =
  /contributed to owner-partner digital programs|commercial volume grew ~?2x|growth not profit/i;

function isDuplicatePhcBulletInOlderRole(bullet: string, newerBulletsText: string): boolean {
  if (!/phc\s+erp\s+cloud\s+read\s+replica|read\s+replica/i.test(bullet)) return false;
  return /read\s+replica/i.test(newerBulletsText);
}

function seniorizeExperience(experience: AtsPdfCv['experience']): AtsPdfCv['experience'] {
  let seenHabText = '';
  return (experience || []).map((role) => {
    const isHab = /habitarmos|estoresrainha/i.test(role.company || '');
    const cleaned = (role.bullets || [])
      .map((bullet) => {
        if (/html\/css/i.test(bullet) && /wordpress/i.test(bullet)) {
          return 'Launched four brand web properties from zero and grew the catalog sites to 15k+ combined monthly visits.';
        }
        return sanitizeMasterCvText(bullet);
      })
      .filter((bullet) => {
        if (!bullet) return false;
        if (isHab && VAGUE_GROWTH_BULLET_RE.test(bullet)) return false;
        if (isHab && seenHabText && isDuplicatePhcBulletInOlderRole(bullet, seenHabText)) return false;
        return true;
      });
    if (isHab) seenHabText += ` ${cleaned.join(' ')}`;
    return {
      ...role,
      role: sanitizeMasterCvText(role.role),
      company: sanitizeMasterCvText(role.company),
      bullets: cleaned
    };
  });
}

function sharpenAlygenExperience(experience: AtsPdfCv['experience']): AtsPdfCv['experience'] {
  return (experience || []).map((role) => {
    if (!/alygen/i.test(role.company || '')) return role;
    const blob = (role.bullets || []).join(' ');
    if (!/€20k|6,000|rute|alygen crm/i.test(blob)) return role;
    return { ...role, bullets: ALYGEN_IMPACT_BULLETS };
  });
}

/** Detect whether a project is already substantively described in Professional Experience. */
function isProjectCoveredInExperience(project: NeuralProject, experienceText: string): boolean {
  if (!experienceText) return false;
  const title = cleanProjectTitle(project.title || project.name || '');
  const lower = title.toLowerCase();
  const exp = experienceText.toLowerCase();

  // Explicit product signatures that appear in experience bullets.
  const productChecks: Array<[RegExp, RegExp]> = [
    [/\bhabitai\b/i, /\bhabitai\b/i],
    [/\bzohosync\b/i, /\bzohosync\b/i],
    [/\bphc\b.*\bread replica\b/i, /\bread replica\b/i],
    [/\bapp-tecnicos\b|\bservices-blinds\b/i, /\bapp-tecnicos\b|\bservices-blinds\b/i],
    [/\borcamentos-ia\b/i, /\borcamentos-ia\b/i],
    [/\binnovation hub\b/i, /\binnovation hub\b/i],
    [/\balygen crm\b/i, /\balygen crm\b/i],
    [/\brute carreira\b/i, /\brute carreira\b/i]
  ];
  for (const [titleRe, expRe] of productChecks) {
    if (titleRe.test(lower) && expRe.test(exp)) return true;
  }

  // Generic check: leading title prefix (before " - " or ":") if distinctive (>= 6 chars).
  const lead = lower.split(/\s*[-:]\s*/)[0]?.trim() || '';
  if (lead.length >= 6 && !/^project\b/.test(lead) && exp.includes(lead)) {
    return true;
  }
  return false;
}

function formatCert(cert: string | { name?: string; issuer?: string; issued?: string }): string {
  if (typeof cert === 'string') return cert;
  const year = cert.issued ? String(cert.issued).slice(0, 4) : '';
  return [cert.name, cert.issuer].filter(Boolean).join(', ') + (year ? ` (${year})` : '');
}

function formatLanguage(lang: string | { language?: string; name?: string; level?: string; proficiency?: string }): string {
  if (typeof lang === 'string') return lang;
  const name = lang.language || lang.name || '';
  const level = lang.level || lang.proficiency || '';
  return level ? `${name} (${level})` : name;
}

/** Full general-impact CV from the neural profile. Not trimmed to a single job. */
export function buildMasterImpactCv(profile: {
  personal_info?: AtsPdfCv['personal_info'];
  summary?: string;
  experience?: AtsPdfCv['experience'];
  hard_skills?: string[];
  education?: AtsPdfCv['education'];
  certifications?: Array<string | { name?: string; issuer?: string; issued?: string }>;
  languages?: Array<string | { language?: string; name?: string; level?: string; proficiency?: string }>;
  projects?: NeuralProject[];
}): AtsPdfCv {
  const experience = sharpenAlygenExperience(seniorizeExperience(profile.experience || []));
  const experienceText = (experience || [])
    .flatMap((exp) => [exp.role || '', exp.company || '', ...(exp.bullets || [])])
    .join(' ');

  const projects = [...(profile.projects || [])]
    .filter((project) => !isCommodityWebProject(project) && !isUntrustedProject(project))
    .sort((a, b) => {
      const rank = (project: NeuralProject) => {
        const base = PRIORITY_RANK[project.portfolio_priority || 'medium'] ?? 2;
        const covered = isProjectCoveredInExperience(project, experienceText);
        const title = `${project.title || ''} ${project.name || ''}`;
        const isJobScout = /jobfinder\s+scout/i.test(title);
        const isRiskRadar = /risk\s+radar/i.test(title);
        // Keep non-duplicate projects ahead of duplicates; on general CVs prefer engineering/product over job-search scraper.
        return (covered ? 100 : 0) + base * 10 + (isRiskRadar ? -4 : 0) + (isJobScout ? 5 : 0);
      };
      return rank(a) - rank(b);
    });

  const selected_projects = projects
    .map((project) => {
      const name = cleanProjectTitle(project.title || project.name || '');
      const impact = projectImpact(project);
      // Confidentiality: ONLY show explicit public links; never fabricate GitHub URLs from private repository names.
      const rawLink = String(project.link || '').trim();
      const link = /^https?:\/\//i.test(rawLink) ? rawLink : '';
      const duplicatesExperience = isProjectCoveredInExperience(project, experienceText);
      return {
        name,
        period: project.period || '',
        company: sanitizeMasterCvText(project.company || ''),
        impact,
        tech: flattenTech(project),
        ...(link ? { link } : {}),
        ...(duplicatesExperience ? { duplicatesExperience: true } : {})
      };
    })
    .filter((project) => project.name && project.impact);

  return {
    personal_info: profile.personal_info || {},
    summary: sanitizeMasterCvText(profile.summary || ''),
    experience,
    selected_projects,
    hard_skills: seniorSkills(profile.hard_skills || []),
    education: profile.education || [],
    certifications: (profile.certifications || [])
      .map((cert) => ({ text: formatCert(cert), dated: typeof cert !== 'string' && Boolean(cert.issued) }))
      .filter((cert) => cert.text)
      .sort((a, b) => Number(b.dated) - Number(a.dated))
      .map((cert) => cert.text),
    languages: (profile.languages || []).map(formatLanguage).filter(Boolean)
  };
}
