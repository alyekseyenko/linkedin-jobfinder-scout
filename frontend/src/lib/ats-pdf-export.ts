import { ensureHref, parseTextSegments, shortUrlLabel } from './ats-linkify';

export type AtsPdfCv = {
  personal_info: {
    name?: string;
    title?: string;
    email?: string;
    phone?: string;
    location?: string;
    website?: string;
  };
  target_headline?: string;
  summary?: string;
  core_competencies?: Record<string, string[] | undefined> | null;
  experience?: Array<{
    company: string;
    role: string;
    period: string;
    role_timeline?: Array<{ role: string; period: string }>;
    bullets?: string[];
  }>;
  selected_projects?: Array<{
    name: string;
    impact?: string;
    tech?: string[];
    link?: string;
    period?: string;
    company?: string;
    duplicatesExperience?: boolean;
  }>;
  hard_skills?: string[];
  education?: Array<string | { degree?: string; institution?: string; details?: string; honors?: string }>;
  certifications?: string[];
  languages?: string[];
};

/** Repair AI/PDF glitches like "C r o s s f u n c t i o n a l" */
export function repairSpacedLetters(text: string): string {
  return text.replace(/\b((?:[A-Za-z0-9]\s){3,}[A-Za-z0-9])\b/g, (match) => match.replace(/\s+/g, ''));
}

export function normalizePdfText(text: string): string {
  if (!text) return '';
  let t = String(text);
  t = t.replace(/\s*\u2194\s*/g, ' - ');
  t = t.replace(/(?<=[A-Za-z0-9])\u2014(?=[A-Za-z0-9])/g, ' - ');
  t = t.replace(/\u2014|\u2013|\u2192|\u21D2/g, '-');
  t = t.replace(/\u2264/g, '<=');
  t = t.replace(/\u2265/g, '>=');
  t = t.replace(/\u2248/g, '~');
  t = t.replace(/\u2260/g, '!=');
  t = t.replace(/\u00D7/g, 'x');
  t = t.replace(/\u2026/g, '...');
  t = t.replace(/[\u200B-\u200D\uFEFF\u00AD\u2060]/g, '');
  t = t.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ');
  t = t.replace(/[`*#]/g, '');
  t = t.replace(/(?<![A-Za-z0-9])_+|_+(?![A-Za-z0-9])/g, '');
  t = t.replace(/\u2022/g, '-');
  t = t.replace(/\s*,\s*/g, ', ');
  t = t.replace(/(\d), (\d{3})(?!\d)/g, '$1,$2');
  t = t.replace(/(\d)\s+([%MkK])/g, '$1$2');
  t = t.replace(/\s+/g, ' ');
  t = repairSpacedLetters(t);
  t = t.replace(/\s+([,.;:])/g, '$1');
  return t.replace(/\s+/g, ' ').trim();
}

function cleanCopy(text: string) {
  return normalizePdfText(text);
}

const GENERIC_WRONG_HEADLINE_RE =
  /^(principal\s+engineer|principal\s+ai\s+engineer|lead\s+product\s+engineer|principal\s+product\s+engineer)\b/i;

export function isGenericWrongHeadline(headline: string): boolean {
  const h = cleanCopy(headline);
  if (!h) return true;
  if (GENERIC_WRONG_HEADLINE_RE.test(h)) return true;
  return /^principal\b/i.test(h) && !/digital transformation/i.test(h);
}

/** Job-adapted headline when it still describes this candidate; otherwise the real title. */
export function resolveAtsDisplayLines(cv: AtsPdfCv): { titleLine: string } {
  const official = cleanCopy(cv.personal_info?.title || '');
  const headline = cleanCopy(cv.target_headline || '');
  if (headline && !isGenericWrongHeadline(headline)) return { titleLine: headline };
  return { titleLine: official || headline };
}

export const ATS_LINKEDIN_URL = 'https://www.linkedin.com/in/vadym-alyekseyenko-0113b11b0/';
export const ATS_GITHUB_URL = 'https://github.com/alyekseyenko';

export type ContactLink = { label: string; href: string };

/** Header profile links with the URL visible as text (ATS parsers drop hyperlink targets). */
export function resolveContactLinks(pi: AtsPdfCv['personal_info'] | undefined): ContactLink[] {
  const website = cleanCopy(pi?.website || '');
  const websiteHref = website ? ensureHref(website) : '';
  const isLinkedIn = /linkedin\.com/i.test(websiteHref);
  const isGitHub = /github\.com/i.test(websiteHref);
  const hrefs = [
    isLinkedIn ? websiteHref : ATS_LINKEDIN_URL,
    isGitHub ? websiteHref : ATS_GITHUB_URL,
    ...(websiteHref && !isLinkedIn && !isGitHub ? [websiteHref] : [])
  ];
  return hrefs.map((href) => ({ label: shortUrlLabel(href), href }));
}

export type RichSegment = { text: string; href?: string };

/** Split text into plain and link segments with short visible URL labels (shared by PDF + preview). */
export function toRichSegments(text: string): RichSegment[] {
  return parseTextSegments(cleanCopy(text), { shortUrlLabels: true }).map((seg) =>
    seg.type === 'link' ? { text: seg.value, href: seg.href } : { text: seg.value }
  );
}

/** Project repo/demo link, omitted when the impact text already shows the same URL. */
export function projectLinkToShow(project: { link?: string; impact?: string }): ContactLink | null {
  const raw = cleanCopy(project.link || '');
  if (!raw) return null;
  const href = ensureHref(raw);
  const label = shortUrlLabel(href);
  if (!label) return null;
  if (project.impact && cleanCopy(project.impact).toLowerCase().includes(label.toLowerCase())) return null;
  return { label, href };
}

function toPdfRichText(text: string): string | PdfContent[] {
  const segments = toRichSegments(text);
  if (!segments.some((s) => s.href)) return segments.map((s) => s.text).join('');
  return segments.map((s) => (s.href ? { text: s.text, link: s.href, style: 'link' } : { text: s.text }));
}
export const HABITARMOS_REVENUE_FACT =
  'Contributed to owner-partner digital programs (CRM, automation, field systems) while HabitArmos PHC commercial volume grew ~2x nominal (~+60% in real terms) vs the first year after joining (internal figures; growth not profit).';

/** @deprecated Use HABITARMOS_REVENUE_FACT */
export const HABITARMOS_PROFIT_FACT = HABITARMOS_REVENUE_FACT;

export function textHasHabitarmosRevenueFact(text: string): boolean {
  const value = String(text || '');
  if (/~2x\s*nominal|commercial volume.*growth not profit/i.test(value)) return true;
  return (
    /\b(3\.8|4\.4|8\.7)\b/.test(value) &&
    /revenue|PHC/i.test(value) &&
    (/EUR|not audited|VAT/i.test(value) || /doubl|2x/i.test(value))
  );
}

export function textHasProfitFact(text: string): boolean {
  return textHasHabitarmosRevenueFact(text);
}

export function formatPeriod(period: string) {
  if (!period) return '';
  return cleanCopy(period.replace(/\s+to\s+/gi, ' - '));
}

export function formatEdu(edu: string | { degree?: string; institution?: string; details?: string; honors?: string }) {
  if (typeof edu === 'string') return cleanCopy(edu);
  const honor = edu.honors && /top|best/i.test(edu.honors) ? ', top graduate' : '';
  const details = edu.details ? ` (${cleanCopy(edu.details)}${honor})` : honor ? ` (${honor.slice(2)})` : '';
  return cleanCopy(`${edu.degree || ''}${edu.institution ? `, ${edu.institution}` : ''}${details}`);
}

/** "Portuguese (native), English (full professional proficiency)" -> one short line. */
export function formatLanguageLine(languages: string[]): string {
  const native: string[] = [];
  const rest: string[] = [];
  for (const raw of languages.map(cleanCopy).filter(Boolean)) {
    const match = raw.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    if (!match) {
      rest.push(raw);
      continue;
    }
    const name = match[1].trim();
    const level = match[2].replace(/full professional proficiency/i, 'professional').trim();
    if (/native/i.test(level)) native.push(name);
    else rest.push(`${name} (${level})`);
  }
  const parts: string[] = [];
  if (native.length) parts.push(`${native.join(', ')} (native)`);
  if (rest.length) parts.push(rest.join(', '));
  return parts.join(' · ');
}

const MONTH_TO_INDEX: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12
};

function periodEndSortKey(period: string): number {
  const p = formatPeriod(period);
  const parts = p.split(' - ');
  const end = (parts[1] || parts[0] || '').trim();
  if (/present/i.test(end)) return 999912;
  const match = end.match(/([A-Za-z]{3,9})\s*(\d{4})/);
  if (match) {
    const m = MONTH_TO_INDEX[match[1].toLowerCase().slice(0, 3)] || 6;
    return parseInt(match[2], 10) * 12 + m;
  }
  const yearOnly = end.match(/(\d{4})/);
  if (yearOnly) return parseInt(yearOnly[1], 10) * 12 + 12;
  return 0;
}

export function sortRoleTimelineDescending(steps: Array<{ role: string; period: string }>) {
  return [...steps].sort((a, b) => periodEndSortKey(b.period) - periodEndSortKey(a.period));
}

const PDF_MAX_BULLET_CHARS = 440;
const PDF_MAX_SUMMARY_CHARS = 680;
const PDF_MAX_BULLETS_HABITARMOS = 6;
const PDF_MAX_BULLETS_OTHER = 3;
const PDF_MAX_PROJECTS = 3;
const PDF_MAX_SKILLS = 16;
const PDF_MAX_CERTS = 6;

const DANGLING_END_WORDS_RE =
  /\s+(?:and|or|with|across|into|from|for|to|in|on|of|by|via|at|as|including|incl|vs|versus|between|through|under|over|while|where|when|that|which|the|a|an)$/i;

function trimBulletAtSentence(text: string, maxLen: number) {
  const c = cleanCopy(text).replace(/(\.\.)+$/, '');
  if (!c) return '';
  if (c.length <= maxLen) {
    return /[.!?)]$/.test(c) ? c : `${c}.`;
  }
  const slice = c.slice(0, maxLen);
  const lastSentence = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('; '));
  if (lastSentence >= Math.floor(maxLen * 0.45)) {
    return slice.slice(0, lastSentence + 1).trim();
  }
  const lastClause = Math.max(slice.lastIndexOf(', '), slice.lastIndexOf(' - '), slice.lastIndexOf(' ('));
  let cut = '';
  if (lastClause >= Math.floor(maxLen * 0.6)) {
    cut = slice.slice(0, lastClause).trim();
  } else {
    const lastSpace = slice.lastIndexOf(' ');
    cut = (lastSpace > 40 ? slice.slice(0, lastSpace) : slice).trim();
  }
  const openParens = (cut.match(/\(/g) || []).length;
  const closeParens = (cut.match(/\)/g) || []).length;
  if (openParens > closeParens) {
    const lastOpen = cut.lastIndexOf('(');
    if (lastOpen > 40) cut = cut.slice(0, lastOpen).trim();
  }
  cut = cut.replace(/[.,;:\-\s]+$/, '').replace(DANGLING_END_WORDS_RE, '').replace(/[.,;:\-\s]+$/, '');
  return cut.endsWith('.') ? cut : `${cut}.`;
}

const SUMMARY_GROWTH_RE =
  /commercial volume|\b(?:revenue|turnover|sales)\b[^.;]{0,30}EUR\s*\d|\b(?:revenue|turnover|sales)\b[^.;]{0,60}\b(?:grow|grew|growth|increase|doubl|\d+(?:\.\d+)?\s*[x×](?![a-z]))|\b(?:doubl\w*|\d+(?:\.\d+)?\s*[x×](?![a-z])|grew|growth)[^.;]{0,60}\b(?:revenue|turnover|sales|commercial)\b/i;
const SUMMARY_GROWTH_CLAUSE_RE =
  /\s*,?\s*(?:and\s+)?(?:supported|drove|contributed to|enabled|helped(?:\s+drive)?)\s+[^.;]*?(?:commercial volume|revenue|turnover)[^.;]*/gi;

/** Company growth is contestable as a personal claim: the summary drops it (an experience bullet carries it). */
export function stripCompanyGrowthFromSummary(summary: string): string {
  if (!summary) return summary;
  const kept: string[] = [];
  for (const part of String(summary).split(/(?<=[.;])\s+/)) {
    if (!SUMMARY_GROWTH_RE.test(part) || /overstat|reconcil|currency/i.test(part)) {
      kept.push(part);
      continue;
    }
    const trimmed = part.replace(SUMMARY_GROWTH_CLAUSE_RE, '').trim();
    if (trimmed && !SUMMARY_GROWTH_RE.test(trimmed) && trimmed.split(/\s+/).length >= 5) {
      kept.push(/[.;!?]$/.test(trimmed) ? trimmed : `${trimmed}.`);
    }
  }
  return kept.join(' ').trim().replace(/;$/, '.');
}

export type CompactCvOptions = {
  keywords?: string[];
  full?: boolean;
  maxProjects?: number;
  maxHabitBullets?: number;
  maxOtherBullets?: number;
  maxTotalBullets?: number;
  maxSkills?: number;
  maxCerts?: number;
  maxBulletChars?: number;
  maxSummaryChars?: number;
  includeRevenueFact?: boolean;
  dedupeProjectsWithExperience?: boolean;
  groupSkills?: boolean;
  twoLineHeaderContact?: boolean;
};

const ATS_SKILL_KEYWORD_PATTERNS: Array<[string, RegExp]> = [
  ['mcp', /\bmodel context protocol\b|\bmcp\b/i],
  ['python', /\bpython\b/i],
  ['fastapi', /\bfastapi\b/i],
  ['typescript', /\btypescript\b/i],
  ['react', /\breact\b/i],
  ['nextjs', /\bnext\.?js\b/i],
  ['postgresql', /\bpostgres(?:ql)?\b/i],
  ['pgvector', /\bpgvector\b/i],
  ['dbt', /\bdbt\b/i],
  ['n8n', /\bn8n\b/i],
  ['docker', /\bdocker\b/i],
  ['langgraph', /\blanggraph\b/i],
  ['tailwind', /\btailwind\b/i],
  ['zoho', /\bzoho\b/i],
  ['twenty', /\btwenty\s*crm\b/i],
  ['ci/cd', /\bci\/?cd\b/i]
];

function tokenizeAtsSkillKeywords(skill: string): Set<string> {
  const tokens = new Set<string>();
  const raw = String(skill || '');
  for (const [key, re] of ATS_SKILL_KEYWORD_PATTERNS) {
    if (re.test(raw)) tokens.add(key);
  }
  raw
    .toLowerCase()
    .split(/\s*(?:&|,|\|| and )\s*/)
    .forEach((part) => {
      const p = part.replace(/[()]/g, ' ').replace(/[^a-z0-9.+#-]/g, ' ').trim();
      if (p.length >= 3 && !/^(and|the|for|with)$/.test(p)) tokens.add(p);
    });
  if (!tokens.size) {
    const fallback = raw.toLowerCase().replace(/\s+/g, ' ').trim();
    if (fallback) tokens.add(fallback);
  }
  return tokens;
}

function atsSkillTokensOverlap(a: Set<string>, b: Set<string>): boolean {
  for (const x of a) {
    if (b.has(x)) return true;
    for (const y of b) {
      if (x.includes(y) || y.includes(x)) return true;
    }
  }
  return false;
}

function atsSkillTokenSubset(sub: Set<string>, sup: Set<string>): boolean {
  if (!sub.size) return false;
  return [...sub].every((t) => sup.has(t) || [...sup].some((s) => s.includes(t) || t.includes(s)));
}

/** Drop skills that repeat the same technology (capability line + bare tool name). */
export function dedupeOverlappingHardSkills(skills: string[], max = 16): string[] {
  const list = (skills || []).map((s) => cleanCopy(s)).filter(Boolean);
  const kept: string[] = [];
  const tokenSets: Set<string>[] = [];

  for (const skill of list) {
    const ts = tokenizeAtsSkillKeywords(skill);
    const norm = skill.toLowerCase().replace(/\s+/g, ' ');
    let merged = false;

    for (let i = 0; i < kept.length; i++) {
      const kt = tokenSets[i];
      const kn = kept[i].toLowerCase().replace(/\s+/g, ' ');
      if (norm === kn || kn.includes(norm) || norm.includes(kn)) {
        if (skill.length > kept[i].length) {
          kept[i] = skill;
          tokenSets[i] = ts;
        }
        merged = true;
        break;
      }
      if (!atsSkillTokensOverlap(ts, kt)) continue;

      const newSubset = atsSkillTokenSubset(ts, kt);
      const oldSubset = atsSkillTokenSubset(kt, ts);
      if (newSubset && !oldSubset) {
        merged = true;
        break;
      }
      if (oldSubset && !newSubset) {
        kept[i] = skill;
        tokenSets[i] = ts;
        merged = true;
        break;
      }
      if (newSubset && oldSubset) {
        if (skill.length > kept[i].length) {
          kept[i] = skill;
          tokenSets[i] = ts;
        }
        merged = true;
        break;
      }
    }
    if (!merged) {
      kept.push(skill);
      tokenSets.push(ts);
    }
  }
  return kept.slice(0, max);
}

function rankSkillsByKeywords(skills: string[], keywords: string[] | undefined): string[] {
  const kws = (keywords || []).map((k) => cleanCopy(k).toLowerCase()).filter((k) => k.length >= 2);
  if (!kws.length) return skills;
  const containsTerm = (hay: string, needle: string) => {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(hay);
  };
  const matches = (skill: string) => {
    const s = skill.toLowerCase();
    return kws.some((k) => containsTerm(s, k) || containsTerm(k, s));
  };
  return [...skills.filter(matches), ...skills.filter((s) => !matches(s))];
}

export function compactTailoredCvForPdf(cv: AtsPdfCv, options?: CompactCvOptions): AtsPdfCv {
  const full = options?.full === true;
  const bulletCharCap = options?.maxBulletChars ?? (full ? 920 : PDF_MAX_BULLET_CHARS);
  const summaryCharCap = options?.maxSummaryChars ?? (full ? 1400 : PDF_MAX_SUMMARY_CHARS);
  const skillCap = options?.maxSkills ?? (full ? 48 : PDF_MAX_SKILLS);
  const projectCap = options?.maxProjects ?? (full ? 40 : PDF_MAX_PROJECTS);
  const certCap = options?.maxCerts ?? (full ? 24 : PDF_MAX_CERTS);
  const habitBulletCap = options?.maxHabitBullets ?? (full ? 16 : PDF_MAX_BULLETS_HABITARMOS);
  const otherBulletCap = options?.maxOtherBullets ?? (full ? 16 : PDF_MAX_BULLETS_OTHER);
  const trimBullet = (b: string) => trimBulletAtSentence(b, bulletCharCap);
  const cleanedSummary = cv.summary ? stripCompanyGrowthFromSummary(cv.summary) : '';
  const summaryText = cleanedSummary ? trimBulletAtSentence(cleanedSummary, summaryCharCap) : '';
  const injectRevenueFact = options?.includeRevenueFact !== false;
  const summaryHasGrowth = textHasHabitarmosRevenueFact(summaryText);
  const habSourceBullets = (cv.experience || [])
    .filter((e) => /habitarmos|estoresrainha/i.test(e.company || ''))
    .flatMap((e) => e.bullets || []);
  let growthFactPlaced = !injectRevenueFact || summaryHasGrowth || habSourceBullets.some(textHasHabitarmosRevenueFact);

  const experience = (cv.experience || []).map((exp) => {
    let bullets = (exp.bullets || []).map(trimBullet);
    const isHab = /habitarmos|estoresrainha/i.test(exp.company || '');
    if (isHab && !growthFactPlaced && !bullets.some(textHasHabitarmosRevenueFact)) {
      bullets = [trimBullet(HABITARMOS_REVENUE_FACT), ...bullets];
      growthFactPlaced = true;
    }
    return {
      company: cleanCopy(exp.company),
      role: cleanCopy(exp.role),
      period: formatPeriod(exp.period),
      role_timeline: sortRoleTimelineDescending(
        (exp.role_timeline || [])
          .map((step) => ({
            role: cleanCopy(step.role),
            period: formatPeriod(step.period)
          }))
          .filter((step) => step.role)
      ),
      bullets: bullets.slice(0, /habitarmos|estoresrainha/i.test(exp.company || '') ? habitBulletCap : otherBulletCap)
    };
  });

  const bulletBudget = options?.maxTotalBullets;
  if (bulletBudget != null) {
    const otherCap = options?.maxOtherBullets ?? 2;
    const otherNeed = experience
      .filter((exp) => !/habitarmos|estoresrainha/i.test(exp.company || ''))
      .reduce((sum, exp) => sum + Math.min(exp.bullets.length, otherCap), 0);
    let habitLeft = Math.max(0, bulletBudget - otherNeed);
    for (const exp of experience) {
      const isHab = /habitarmos|estoresrainha/i.test(exp.company || '');
      if (isHab) {
        const take = Math.min(exp.bullets.length, habitLeft);
        exp.bullets = exp.bullets.slice(0, take);
        habitLeft -= take;
      } else {
        exp.bullets = exp.bullets.slice(0, Math.min(exp.bullets.length, otherCap));
      }
    }
  }

  const expText = experience.flatMap((e) => e.bullets || []).join(' ').toLowerCase();
  const dedupeWithExp = options?.dedupeProjectsWithExperience === true;

  const selected_projects = (cv.selected_projects || [])
    .filter((p) => {
      const name = cleanCopy(p.name || '');
      const impact = cleanCopy(p.impact || '');
      if (!name || !impact) return false;
      if (full) return true;
      if (dedupeWithExp) {
        if (p.duplicatesExperience) return false;
        const lead = name.toLowerCase().split(/\s*[-:]\s*/)[0]?.trim() || '';
        if (lead.length >= 6 && !/^project\b/.test(lead) && expText.includes(lead)) return false;
        return true;
      }
      if (options?.maxProjects != null) return true;
      if (impact.length < 48) return true;
      return !expText.includes(impact.slice(0, 64).toLowerCase());
    })
    .slice(0, projectCap)
    .map((p) => ({
      name: cleanCopy(p.name),
      ...(p.period ? { period: formatPeriod(p.period) } : {}),
      ...(p.company ? { company: cleanCopy(p.company) } : {}),
      impact: p.impact ? trimBulletAtSentence(p.impact, bulletCharCap) : '',
      ...(Array.isArray(p.tech) && p.tech.length
        ? { tech: p.tech.map(cleanCopy).filter(Boolean).slice(0, full ? 8 : 6) }
        : {}),
      ...(p.link ? { link: cleanCopy(p.link) } : {})
    }));

  const mergedSkills = dedupeOverlappingHardSkills(
    rankSkillsByKeywords((cv.hard_skills || []).map(cleanCopy).filter(Boolean), options?.keywords),
    skillCap
  ).slice(0, skillCap);

  const display = resolveAtsDisplayLines(cv);

  return {
    ...cv,
    personal_info: { ...(cv.personal_info || {}), title: display.titleLine },
    target_headline: display.titleLine,
    summary: summaryText,
    core_competencies: null,
    experience,
    selected_projects,
    hard_skills: mergedSkills,
    certifications: (cv.certifications || []).map((c) => cleanCopy(String(c))).slice(0, certCap),
    languages: (cv.languages || []).map(cleanCopy).slice(0, full ? 8 : 4)
  };
}

type PdfContent = Record<string, unknown>;

function formatPhoneDisplay(phone: string): string {
  const c = cleanCopy(phone);
  const pt = c.match(/^\+351(\d{3})(\d{3})(\d{3})$/);
  if (pt) return `+351 ${pt[1]} ${pt[2]} ${pt[3]}`;
  return c;
}

const SKILL_GROUPS: Array<{ label: string; re: RegExp }> = [
  {
    label: 'Languages & Frameworks',
    re: /\b(python|typescript|javascript|fastapi|react|next\.?js|node\.?js|graphql|tailwind|zod|express|alembic|sqlalchemy|playwright|vitest|dexie|pwa)\b/i
  },
  {
    label: 'Data & AI',
    re: /\b(postgres(?:ql)?|pgvector|sql\s*server|t-sql|dbt|metabase|looker|mcp|model context protocol|langgraph|crewai|rag|docling|colpali|qdrant|vertex|machine learning|generative ai|data analytics|data visualization|ai)\b/i
  },
  {
    label: 'Automation & Infrastructure',
    re: /\b(docker(?:\s+compose)?|n8n|zoho|twenty|make\.com|redis|celery|bullmq|gcp|google cloud(?:\s+platform)?|prometheus|promql|grafana(?:\s+alloy)?|loki|logql|alertmanager|cadvisor|node-exporter|observability|github actions|ci\/cd|opentelemetry|langfuse|linux|hetzner|slack|mattermost|telegram)\b/i
  }
];

function groupTechnicalSkills(skills: string[]): Array<{ label: string; items: string[] }> {
  const buckets = SKILL_GROUPS.map((g) => ({ label: g.label, items: [] as string[] }));
  const other: string[] = [];
  for (const skill of skills) {
    const idx = SKILL_GROUPS.findIndex((g) => g.re.test(skill));
    if (idx >= 0) buckets[idx].items.push(skill);
    else other.push(skill);
  }
  const nonEmpty = buckets.filter((b) => b.items.length > 0);
  if (other.length) {
    if (nonEmpty.length === 0) return [{ label: 'Core', items: other }];
    nonEmpty.push({ label: 'Leadership & Delivery', items: other });
  }
  return nonEmpty;
}

function sectionBlock(title: string, topMargin = 11): PdfContent {
  return {
    table: {
      widths: ['*'],
      body: [[{ text: title.toUpperCase(), style: 'section', border: [false, false, false, true] }]]
    },
    layout: {
      hLineWidth: (i: number) => (i === 1 ? 0.85 : 0),
      vLineWidth: () => 0,
      hLineColor: () => '#94a3b8',
      paddingLeft: () => 0,
      paddingRight: () => 0,
      paddingTop: () => 1,
      paddingBottom: () => 3
    },
    margin: [0, topMargin, 0, 5]
  };
}

export function buildAtsPdfDefinition(cv: AtsPdfCv, options?: CompactCvOptions): PdfContent {
  const compact = compactTailoredCvForPdf(cv, options);
  const pi = compact.personal_info || {};
  const display = resolveAtsDisplayLines(compact);
  const content: PdfContent[] = [];
  const useTwoLineContact = options?.twoLineHeaderContact === true;

  const headerStack: PdfContent[] = [{ text: cleanCopy(pi.name || 'Candidate'), style: 'name' }];
  if (display.titleLine) headerStack.push({ text: display.titleLine, style: 'title' });

  const profileLinks = resolveContactLinks(pi);
  if (useTwoLineContact) {
    const line1: Array<string | PdfContent> = [];
    const pushL1 = (bit: string | PdfContent) => {
      if (line1.length) line1.push('  |  ');
      line1.push(bit);
    };
    if (pi.location) pushL1(cleanCopy(pi.location));
    if (pi.phone) pushL1(formatPhoneDisplay(pi.phone));
    if (pi.email) {
      pushL1({ text: cleanCopy(pi.email), link: `mailto:${cleanCopy(pi.email)}`, style: 'link' });
    }
    if (line1.length) headerStack.push({ text: line1, style: 'contact', margin: [0, 2, 0, 1] });

    if (profileLinks.length) {
      const line2: Array<string | PdfContent> = [];
      profileLinks.forEach((link, idx) => {
        if (idx > 0) line2.push('  |  ');
        line2.push({ text: link.label, link: link.href, style: 'link' });
      });
      headerStack.push({ text: line2, style: 'contact', margin: [0, 0, 0, 2] });
    }
    content.push({
      table: {
        widths: ['*'],
        body: [[{ stack: headerStack, border: [false, false, false, true] }]]
      },
      layout: {
        hLineWidth: (i: number) => (i === 1 ? 1.2 : 0),
        vLineWidth: () => 0,
        hLineColor: () => '#0f172a',
        paddingLeft: () => 0,
        paddingRight: () => 0,
        paddingTop: () => 0,
        paddingBottom: () => 6
      },
      margin: [0, 0, 0, 2]
    });
  } else {
    const contactBits: Array<string | PdfContent> = [];
    const pushBit = (bit: string | PdfContent) => {
      if (contactBits.length) contactBits.push('  |  ');
      contactBits.push(bit);
    };
    if (pi.location) pushBit(cleanCopy(pi.location));
    if (pi.phone) pushBit(cleanCopy(pi.phone));
    if (pi.email) {
      pushBit({ text: cleanCopy(pi.email), link: `mailto:${cleanCopy(pi.email)}`, style: 'link' });
    }
    for (const link of profileLinks) {
      pushBit({ text: link.label, link: link.href, style: 'link' });
    }
    headerStack.push({ text: contactBits, style: 'contact' });
    content.push(...headerStack);
  }

  if (compact.summary) {
    content.push({
      stack: [
        sectionBlock('Professional summary', 8),
        { text: toPdfRichText(compact.summary), style: 'body' }
      ],
      unbreakable: true
    });
  }

  if (compact.experience?.length) {
    let firstRoleEmitted = false;
    for (const exp of compact.experience) {
      const roleHeaderNodes: PdfContent[] = [];
      if (!firstRoleEmitted) {
        roleHeaderNodes.push(sectionBlock('Professional experience'));
        firstRoleEmitted = true;
      }
      const progression = exp.role_timeline || [];
      if (progression.length > 1) {
        roleHeaderNodes.push({
          columns: [
            { text: exp.company, style: 'role', width: '*' },
            { text: exp.period, style: 'period', width: 'auto', alignment: 'right', noWrap: true }
          ],
          columnGap: 14,
          margin: [0, 5, 0, 0]
        });
        roleHeaderNodes.push({ text: 'Career progression', style: 'company', margin: [0, 2, 0, 2] });
        for (const step of progression) {
          roleHeaderNodes.push({
            columns: [
              { text: step.period, style: 'period', width: 108, noWrap: true },
              { text: step.role, style: 'body', width: '*' }
            ],
            columnGap: 10,
            margin: [0, 1, 0, 0]
          });
        }
      } else {
        roleHeaderNodes.push({
          columns: [
            { text: exp.role, style: 'role', width: '*' },
            { text: exp.period, style: 'period', width: 'auto', alignment: 'right', noWrap: true }
          ],
          columnGap: 14,
          margin: [0, 6, 0, 0]
        });
        roleHeaderNodes.push({ text: exp.company, style: 'company' });
      }

      const bullets = exp.bullets || [];
      const bulletNodes = bullets.map((b) => ({
        text: toPdfRichText(b),
        margin: [0, 0, 0, 2.5]
      }));

      if (bulletNodes.length <= 3) {
        // Keep short roles together so a 2-3 bullet role never splits awkwardly across pages.
        if (bulletNodes.length) {
          roleHeaderNodes.push({
            ul: bulletNodes,
            style: 'body',
            margin: [0, 3, 0, 2]
          });
        }
        content.push({ stack: roleHeaderNodes, unbreakable: true });
      } else {
        // Keep heading + first 2 bullets together so no role title is ever orphaned.
        roleHeaderNodes.push({
          ul: bulletNodes.slice(0, 2),
          style: 'body',
          margin: [0, 3, 0, 0]
        });
        content.push({ stack: roleHeaderNodes, unbreakable: true });
        content.push({
          ul: bulletNodes.slice(2),
          style: 'body',
          margin: [0, 0, 0, 2]
        });
      }
    }
  }

  if (compact.hard_skills?.length) {
    const grouped = options?.groupSkills ? groupTechnicalSkills(compact.hard_skills) : [];
    const skillContent: PdfContent[] =
      grouped.length > 1
        ? grouped.map((group) => ({
            text: [
              { text: `${group.label}: `, bold: true, color: '#0f172a' },
              { text: group.items.join(', ') }
            ],
            style: 'body',
            margin: [0, 0, 0, 2]
          }))
        : [{ text: compact.hard_skills.join(', '), style: 'body' }];

    content.push({
      stack: [sectionBlock('Technical skills'), ...skillContent],
      unbreakable: true
    });
  }

  if (compact.selected_projects?.length) {
    compact.selected_projects.forEach((project, idx) => {
      const projNodes: PdfContent[] = [];
      if (idx === 0) projNodes.push(sectionBlock('Selected projects'));
      projNodes.push({
        columns: [
          { text: project.name, style: 'role', width: '*' },
          ...(project.period
            ? [{ text: project.period, style: 'period', width: 'auto', alignment: 'right', noWrap: true }]
            : [])
        ],
        columnGap: 14,
        margin: [0, idx === 0 ? 2 : 6, 0, 1]
      });
      if (project.company) {
        projNodes.push({ text: project.company, style: 'company' });
      }
      if (project.impact) {
        projNodes.push({ text: toPdfRichText(project.impact), style: 'body', margin: [0, 1, 0, 2] });
      }
      const metaLine: Array<string | PdfContent> = [];
      if (project.tech?.length) metaLine.push(`Tech: ${project.tech.join(', ')}`);
      const projectLink = projectLinkToShow(project);
      if (projectLink) {
        if (metaLine.length) metaLine.push('  |  ');
        metaLine.push({ text: projectLink.label, link: projectLink.href, style: 'link' });
      }
      if (metaLine.length) {
        projNodes.push({ text: metaLine, style: 'company', margin: [0, 0, 0, 1] });
      }
      content.push({ stack: projNodes, unbreakable: true });
    });
  }

  const eduLine = (compact.education || []).map(formatEdu).filter(Boolean).join(' · ');
  const certLine = (compact.certifications || []).map((c) => cleanCopy(c)).filter(Boolean).join('; ');
  const langLine = formatLanguageLine(compact.languages || []);

  if (eduLine || certLine || langLine) {
    const eduNodes: PdfContent[] = [sectionBlock('Education & Credentials')];
    if (eduLine) {
      eduNodes.push({
        text: [{ text: 'Education: ', bold: true, color: '#0f172a' }, { text: eduLine }],
        style: 'company',
        margin: [0, 0, 0, 2]
      });
    }
    if (langLine) {
      eduNodes.push({
        text: [{ text: 'Languages: ', bold: true, color: '#0f172a' }, { text: langLine }],
        style: 'company',
        margin: [0, 0, 0, 2]
      });
    }
    if (certLine) {
      eduNodes.push({
        text: [{ text: 'Certifications: ', bold: true, color: '#0f172a' }, { text: certLine }],
        style: 'company',
        margin: [0, 0, 0, 0]
      });
    }
    content.push({ stack: eduNodes, unbreakable: true });
  }

  const candidate = cleanCopy(pi.name || 'Candidate');
  const docTitle = candidate ? `${candidate} - Resume` : 'Resume';

  return {
    info: {
      title: docTitle,
      author: candidate,
      subject: 'Resume',
      creator: 'Neural Scout CV Export'
    },
    pageSize: 'A4',
    pageMargins: [40, 34, 40, 36],
    defaultStyle: {
      font: 'Roboto',
      // Roboto's fi/fl/ff ligature glyphs copy-paste and ATS-parse as "frst", "workfows", "ofine".
      fontFeatures: { liga: false, clig: false, dlig: false },
      fontSize: 9.8,
      alignment: 'left',
      lineHeight: 1.24,
      color: '#1e293b'
    },
    styles: {
      name: { fontSize: 19, bold: true, color: '#0f172a', margin: [0, 0, 0, 2] },
      title: { fontSize: 10.8, bold: true, color: '#334155', margin: [0, 0, 0, 2] },
      job: { fontSize: 9.8, color: '#475569', margin: [0, 0, 0, 2] },
      contact: { fontSize: 8.8, color: '#475569', margin: [0, 2, 0, 4] },
      link: { color: '#0369a1', decoration: 'underline' },
      section: { fontSize: 9, bold: true, color: '#0f172a', characterSpacing: 0.6 },
      role: { fontSize: 10.5, bold: true, color: '#0f172a' },
      period: { fontSize: 8.8, color: '#64748b' },
      company: { fontSize: 8.9, color: '#475569', margin: [0, 1, 0, 2] },
      body: { fontSize: 9.6, color: '#1e293b', alignment: 'left' }
    },
    footer: (currentPage: number, pageCount: number) =>
      pageCount > 1
        ? {
            text: `${candidate}   |   Page ${currentPage} of ${pageCount}`,
            alignment: 'right',
            fontSize: 8,
            color: '#94a3b8',
            margin: [40, 8, 40, 0]
          }
        : { text: '' },
    content
  };
}

type PdfMakeApi = {
  addVirtualFileSystem: (vfs: Record<string, string>) => void;
  createPdf: (docDefinition: unknown) => {
    download: (filename?: string) => void;
    getBuffer: (cb: (buffer: Uint8Array) => void) => void;
  };
};

let pdfMakeApi: PdfMakeApi | null = null;

export async function loadPdfMake(): Promise<PdfMakeApi> {
  if (pdfMakeApi) return pdfMakeApi;
  const [pdfMod, vfsMod] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('pdfmake/build/vfs_fonts')
  ]);
  const api = (pdfMod.default ?? pdfMod) as PdfMakeApi;
  const vfs = (vfsMod.default ?? vfsMod) as Record<string, string>;
  api.addVirtualFileSystem(vfs);
  pdfMakeApi = api;
  return api;
}

export async function renderAtsPdfBuffer(cv: AtsPdfCv, options?: CompactCvOptions): Promise<Uint8Array> {
  const api = await loadPdfMake();
  const definition = buildAtsPdfDefinition(cv, options);
  return new Promise((resolve, reject) => {
    try {
      api.createPdf(definition).getBuffer((buffer) => resolve(buffer));
    } catch (err) {
      reject(err);
    }
  });
}

export function countPdfPages(buffer: Uint8Array): number {
  const raw = new TextDecoder('latin1').decode(buffer);
  return (raw.match(/\/Type\s*\/Page(?!s)/g) || []).length;
}

const MASTER_TWO_PAGE_FLAGS: Pick<
  CompactCvOptions,
  'includeRevenueFact' | 'dedupeProjectsWithExperience' | 'groupSkills' | 'twoLineHeaderContact'
> = {
  includeRevenueFact: false,
  dedupeProjectsWithExperience: true,
  groupSkills: true,
  twoLineHeaderContact: true
};

const TWO_PAGE_LAYOUTS: CompactCvOptions[] = [
  { maxProjects: 3, maxHabitBullets: 5, maxOtherBullets: 3, maxTotalBullets: 14, maxSkills: 22, maxCerts: 5, maxBulletChars: 310, maxSummaryChars: 540, ...MASTER_TWO_PAGE_FLAGS },
  { maxProjects: 3, maxHabitBullets: 5, maxOtherBullets: 3, maxTotalBullets: 13, maxSkills: 16, maxCerts: 5, maxBulletChars: 280, maxSummaryChars: 500, ...MASTER_TWO_PAGE_FLAGS },
  { maxProjects: 3, maxHabitBullets: 5, maxOtherBullets: 2, maxTotalBullets: 12, maxSkills: 16, maxCerts: 4, maxBulletChars: 255, maxSummaryChars: 460, ...MASTER_TWO_PAGE_FLAGS },
  { maxProjects: 3, maxHabitBullets: 4, maxOtherBullets: 2, maxTotalBullets: 11, maxSkills: 14, maxCerts: 4, maxBulletChars: 235, maxSummaryChars: 420, ...MASTER_TWO_PAGE_FLAGS },
  { maxProjects: 2, maxHabitBullets: 4, maxOtherBullets: 2, maxTotalBullets: 10, maxSkills: 14, maxCerts: 4, maxBulletChars: 210, maxSummaryChars: 380, ...MASTER_TWO_PAGE_FLAGS },
  { maxProjects: 2, maxHabitBullets: 3, maxOtherBullets: 1, maxTotalBullets: 8, maxSkills: 12, maxCerts: 3, maxBulletChars: 180, maxSummaryChars: 340, ...MASTER_TWO_PAGE_FLAGS }
];

/** Pick the richest layout that still renders on at most 2 A4 pages. */
export async function fitCvToTwoPages(cv: AtsPdfCv): Promise<{ cv: AtsPdfCv; layout: CompactCvOptions; buffer: Uint8Array; pageCount: number }> {
  let fallback = TWO_PAGE_LAYOUTS[TWO_PAGE_LAYOUTS.length - 1];
  let fallbackCv = compactTailoredCvForPdf(cv, fallback);
  let fallbackDoc: { buffer: Uint8Array; pageCount: number } | null = null;
  for (const layout of TWO_PAGE_LAYOUTS) {
    const next = compactTailoredCvForPdf(cv, layout);
    const doc = await buildAtsCvPdfDocument(next, layout);
    if (doc.pageCount <= 2) return { cv: next, layout, buffer: doc.buffer, pageCount: doc.pageCount };
    fallback = layout;
    fallbackCv = next;
    fallbackDoc = doc;
  }
  const finalDoc = fallbackDoc ?? (await buildAtsCvPdfDocument(fallbackCv, fallback));
  return { cv: fallbackCv, layout: fallback, buffer: finalDoc.buffer, pageCount: finalDoc.pageCount };
}

export async function downloadTwoPageMasterPdf(cv: AtsPdfCv, fileBase?: string) {
  const api = await loadPdfMake();
  const fitted = await fitCvToTwoPages(cv);
  const filename = fileBase?.trim()
    ? `${fileBase.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/_+/g, '_').slice(0, 96)}.pdf`
    : buildCvPdfFilename(fitted.cv);
  api.createPdf(buildAtsPdfDefinition(fitted.cv, fitted.layout)).download(filename);
  return { pageCount: fitted.pageCount, filename };
}

export type PdfExportOptions = CompactCvOptions & { targetRole?: string; targetCompany?: string };

export async function buildAtsCvPdfDocument(
  cv: AtsPdfCv,
  options?: PdfExportOptions
): Promise<{ buffer: Uint8Array; pageCount: number }> {
  const buffer = await renderAtsPdfBuffer(cv, options);
  return { buffer, pageCount: countPdfPages(buffer) };
}

/** Safe PDF basename: Name_Role_Company (no "ATS" prefix). */
export function buildCvPdfFilename(
  cv: AtsPdfCv,
  options?: { targetRole?: string; targetCompany?: string }
): string {
  const name = cleanCopy(cv.personal_info?.name || 'Candidate')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40);
  const role = cleanCopy(options?.targetRole || cv.target_headline || cv.personal_info?.title || '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 28);
  const company = cleanCopy(options?.targetCompany || '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 24);
  const parts = [name, role, company].filter((p) => p && p.length > 1);
  const base = parts.join('_') || name || 'Resume';
  return `${base.slice(0, 96)}.pdf`;
}

export async function downloadAtsCvPdf(
  cv: AtsPdfCv,
  fileBase?: string,
  options?: PdfExportOptions
) {
  const api = await loadPdfMake();
  const compactOptions = { keywords: options?.keywords, full: options?.full };
  const compact = compactTailoredCvForPdf(cv, compactOptions);
  const filename =
    fileBase?.trim()
      ? `${fileBase.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/_+/g, '_').slice(0, 96)}.pdf`
      : buildCvPdfFilename(compact, options);
  api.createPdf(buildAtsPdfDefinition(compact, compactOptions)).download(filename);
}
