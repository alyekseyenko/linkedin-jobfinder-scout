/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';
import { ATS_PUBLIC_CV_URL, countPdfPages, formatEdu, formatLanguageLine, loadPdfMake } from './ats-pdf-export';

export const PUBLIC_SITE_TITLE = 'Senior Product Engineer | Applied AI & Automation';

type Role = { company: string; role: string; period: string; bullets: string[] };
type Project = {
  id: string; title: string; company: string; tech: string[]; impact: string[];
  built?: string; problem?: string; decision?: string; quality?: string; link?: string;
};

/** Page-1 product stories — fixed ids, not card order. */
const PDF_PRODUCT_CASES: Array<{ id: string; title: string; metric: RegExp; unit: string }> = [
  { id: 'blinds_field_ops_pwa', title: 'Field service', metric: /field jobs/i, unit: 'jobs/month' },
  { id: 'orcamentos_ia_platform', title: 'Multi-supplier quoting', metric: /CRM client|quote/i, unit: '' },
  { id: 'habitai_unified_platform', title: 'AI-assisted CRM entry', metric: /CRM client/i, unit: 'per client' }
];

/** Page-2 senior decisions — fixed ids. */
const PDF_ENGINEERING_DECISIONS: Array<{ id: string; title: string }> = [
  { id: 'orcamentos_ia_platform', title: 'Quoting architecture' },
  { id: 'blinds_field_ops_pwa', title: 'Offline sync & access' },
  { id: 'phc_cloud_data_platform_elt', title: 'Data platform' },
  { id: 'habitai_unified_platform', title: 'AI boundaries' }
];
type PublicData = {
  personal_info: {
    name: string; location: string; phone: string; email: string; github: string;
    website: string; tagline: string; photo: string;
  };
  summary: string;
  highlights: { label: string; value: string | number }[];
  experience: Role[];
  projects: Project[];
  skill_groups: Record<string, string[]>;
  education: Parameters<typeof formatEdu>[0][];
  certifications: { name: string; issued?: string; url?: string }[];
  languages: string[];
};

// Select complete statements from the public profile. No private CV fallback or stored KPI copies.
function sentences(text = '', count = 1) {
  return text.trim().split(/(?<=[.!?])\s+/).slice(0, count).join(' ');
}

function outcome(value: string | number | undefined, unit: string) {
  return value ? `${String(value).replace(/\s*→\s*/g, ' to ')} ${unit}` : '';
}

export function buildPublicSiteCv(data: PublicData) {
  const { personal_info: person, projects, experience, highlights } = data;
  const roles = experience.filter(r => !/freelance|alygen/i.test(r.company));
  const freelance = experience.find(r => /alygen/i.test(r.company));
  const bullets = roles.flatMap(r => r.bullets ?? []);
  const fact = (pattern: RegExp) => bullets.find(b => pattern.test(b)) || '';
  const metric = (pattern: RegExp) => highlights.find(h => pattern.test(h.label));
  const project = (id: string) => projects.find(p => p.id === id);
  const paragraphs = data.summary.split(/\n\s*\n/);
  const alygen = project('alygen_crm_b2b');
  const workflow = metric(/production workflows/i);
  const savings = metric(/saved each month/i);
  const team = metric(/daily users/i);
  const metrics = [
    savings && { value: savings.value, label: 'estimated savings per month' },
    team && { value: team.value, label: 'using the tools daily' },
    workflow && { value: workflow.value, label: 'workflows in production' }
  ].filter(m => !!m);

  // Page 1 tells problem and outcome; page 2 owns the decision text, so the two never repeat.
  const caseText: Record<string, (p: Project) => string> = {
    blinds_field_ops_pwa: p => [sentences(p.problem), sentences(p.built)].filter(Boolean).join(' '),
    orcamentos_ia_platform: p => [sentences(p.problem),
      fact(/price tiers/i).replace(/,\s*and the LLM only calls tools.*$/i, '.')].filter(Boolean).join(' '),
    habitai_unified_platform: () => fact(/new-client setup/i)
  };
  const cases = PDF_PRODUCT_CASES.map(({ id, title, metric: metricRe, unit }) => {
    const src = project(id);
    const text = src && caseText[id]?.(src);
    if (!src || !text) return null;
    const turn = src.impact?.[0]?.match(/from (.+?) to (.+?) with /i);
    const caseOutcome =
      id === 'orcamentos_ia_platform' && turn
        ? `From ${turn[1]} to ${turn[2]}`
        : outcome(metric(metricRe)?.value, unit);
    return { title, source: src, outcome: caseOutcome, text };
  }).filter((c): c is NonNullable<typeof c> => !!c);

  const systems = PDF_ENGINEERING_DECISIONS.map(({ id, title }) => {
    const src = project(id);
    if (!src?.decision) return null;
    return { title, text: src.decision };
  }).filter((s): s is { title: string; text: string } => !!s);

  const group = (name: string, n: number) => data.skill_groups[name]?.slice(0, n) ?? [];
  const skills = [
    { label: 'Product', items: group('Engineering', 6) },
    { label: 'AI & automation', items: [
      ...group('AI', 20).filter(s => !/skills|spec kit/i.test(s)).slice(0, 4),
      ...group('Cloud & Ops', 20).filter(s => s === 'Gemini API'),
      ...group('Automation & CRM', 1)
    ] },
    { label: 'Data & delivery', items: [
      ...group('Data Engineering & Governance', 4),
      ...group('Cloud & Ops', 20).filter(s => /^(Docker|Hetzner Cloud|Google Cloud Platform)$/.test(s)),
      ...group('Engineering Practices & Quality', 20).filter(s => /GitHub Actions|pytest|Vitest/i.test(s))
    ] }
  ].filter(g => g.items.length);
  const certifications = [...data.certifications].sort((a, b) => (b.issued ?? '').localeCompare(a.issued ?? '')).slice(0, 3);
  if (!person.name || !roles.length || !cases.length || !systems.length) {
    throw new Error('Public CV is missing core experience or project data. Keep the previous PDF.');
  }
  return {
    person, summary: sentences(paragraphs[0], 2) || person.tagline,
    roles, metrics, cases, systems, freelance, alygen, skills,
    latest: roles[0]?.bullets?.[0],
    leadership: [
      'I prioritize the Innovation Hub (55+ tech/automation projects) by ROI and measured time saved on delivered work' +
        (savings ? ` (~${String(savings.value).replace(/^~/, '')} estimated per month).` : '.'),
      sentences(fact(/^Led adoption/), 2)
    ].filter(Boolean).join(' '),
    // €1,000 net, 8h x 22 days = €0.095/min. Desk intake 5-8 min by hand, about 1 min with Flash Lite
    // (~€0.02 on the longer metered draft). 10-20 intakes a day. Flash is the LiteLLM fallback.
    finops:
      'About 40 staff work across both companies. At ESTORESRAINHA, each colleague on the Twenty desk files 10 to 20 intakes a day. By hand that is 5 to 8 minutes each, about €5 to €15 of that person\'s day. Gemini Flash Lite on Vertex AI (EU, audit logs), metered in LiteLLM, drafts one in about a minute: about €1 to €2 of their time plus €0.20 to €0.40, and about 40 to 140 minutes back per person.',
    sales: fact(/distributors/i),
    education: data.education.slice(0, 2).map(formatEdu),
    languages: formatLanguageLine(data.languages), certifications
  };
}

type Cv = ReturnType<typeof buildPublicSiteCv>;
type Block = Record<string, unknown>;
const blue = '#173f88';
const ink = '#11223d';
const muted = '#475d75';
const margin = 42;
const width = 595.28 - 2 * margin;
const line = (color = '#ccd7e5', weight = 0.7) => ({
  canvas: [{ type: 'line', x1: 0, y1: 0, x2: width, y2: 0, lineWidth: weight, lineColor: color }]
});
const link = (text: string, href?: string) => href ? { text, link: href, color: blue } : { text };
const section = (text: string) => ({ text: text.toUpperCase(), style: 'section', margin: [0, 0, 0, 6] });
const row = (left: Block, right: string) => ({
  columns: [{ ...left, width: '*' }, { text: right, width: 'auto', style: 'meta', alignment: 'right' }], columnGap: 12
});
const title = (text: string) => ({ text, fontSize: 13, color: ink, bold: true });

function header(cv: Cv, portrait: string) {
  const p = cv.person;
  const phone = p.phone?.replace(/^\+351(\d{3})(\d{3})(\d{3})$/, '+351 $1 $2 $3');
  return {
    columns: [
      { width: '*', stack: [
        { text: p.name, color: ink, fontSize: 29, bold: true, lineHeight: 1.06 },
        { text: PUBLIC_SITE_TITLE, color: blue, fontSize: 13.1, bold: true, margin: [0, 2, 0, 9] },
        { text: [p.location, phone && link(phone, `tel:${p.phone}`), link(p.email, `mailto:${p.email}`)]
          .filter(Boolean).flatMap((item, i) => i ? ['   ·   ', item] : [item]), fontSize: 10.1, color: muted },
        { text: [link('LinkedIn', p.website), '     /     ', link('GitHub', p.github), '     /     ',
          link(new URL(ATS_PUBLIC_CV_URL).host, ATS_PUBLIC_CV_URL)], color: '#94a6bd', fontSize: 10.2, bold: true, margin: [0, 4, 0, 0] }
      ] },
      // Only the column has a fixed width. fit preserves the intrinsic aspect ratio of any new photo.
      { width: 84, stack: [{ image: portrait, fit: [84, 105], alignment: 'right' }] }
    ],
    columnGap: 13
  };
}

function highlights(cv: Cv) {
  return {
    table: {
      widths: cv.metrics.map(() => '*'),
      body: [cv.metrics.map(m => ({
        fillColor: '#edf3fb', alignment: 'center', stack: [
          { text: String(m.value), bold: true, color: blue, fontSize: 18, lineHeight: 1.05 },
          { text: m.label, color: muted, fontSize: 9.4, margin: [0, 3, 0, 0] }
        ]
      }))]
    },
    layout: {
      hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 10, paddingBottom: () => 10,
      paddingLeft: () => 2, paddingRight: () => 2
    }
  };
}

function firstPage(cv: Cv, portrait: string, trim: number): Block[] {
  const jobs: Block[] = [section('Professional experience')];
  let company = '';
  for (const role of cv.roles.slice(0, trim >= 3 ? 3 : 5)) {
    if (company !== role.company) {
      company = role.company;
      jobs.push({ ...title(company), margin: [0, 0, 0, 3] });
    }
    jobs.push({ ...row({ text: role.role, color: ink }, role.period), margin: [0, 2, 0, 0] });
  }
  if (cv.latest) jobs.push({ text: cv.latest, margin: [0, 8, 0, 0] });
  if (cv.leadership) jobs.push({ text: cv.leadership, margin: [0, 4, 0, 0] });
  if (!trim && cv.sales) jobs.push({ text: cv.sales, margin: [0, 4, 0, 0] });
  const cases = cv.cases.map((c, i) => ({ stack: [
    ...(i === 0 ? [section('Selected products')] : []),
    row(title(c.title), c.outcome),
    { text: c.text, margin: [0, 3, 0, 0] },
    ...(trim < 2 ? [{ text: c.source?.tech.slice(0, 5).join('   /   '), color: muted, fontSize: 9.6,
      margin: [0, 3, 0, 0] }] : [])
  ] }));
  return [
    header(cv, portrait), { text: trim >= 2 ? cv.person.tagline : cv.summary, color: ink },
    ...(cv.metrics.length ? [highlights(cv)] : []), { stack: jobs }, ...cases
  ];
}

function secondPage(cv: Cv, trim: number): Block[] {
  const blocks: Block[] = [
    row({ text: cv.person.name, fontSize: 15, color: ink, bold: true }, PUBLIC_SITE_TITLE),
    { stack: [section('Engineering decisions'), ...cv.systems.slice(0, trim ? 3 : 4).map((s, i) => ({
      text: [{ text: `${s.title}.  `, bold: true, color: blue }, s.text],
      margin: [0, i ? 8 : 0, 0, 0]
    }))] },
    ...(cv.finops && !trim ? [{ text: [{ text: 'Intake cost.  ', bold: true, color: blue }, cv.finops], margin: [0, 8, 0, 0] }] : [])
  ];
  if (cv.freelance) {
    const f = cv.freelance;
    const result = (f.bullets[0] ?? '').replace(/\s*\(https?:\/\/[^)]+\)/g, '');
    const contracts = result.match(/auditing ([\d,]+\+?) SMBs and closing (€[\d.,]+k?\+?)/i);
    const duration = cv.alygen?.impact[0]?.match(/under [\d.,]+ minutes?/i)?.[0];
    const evidence = contracts && duration
      ? `I built Alygen CRM to automate the research and draft a tailored proposal in ${duration}. I audited ${contracts[1]} companies and closed ${contracts[2]} in freelance work.`
      : result;
    blocks.push({ stack: [
      section('Independent work'),
      row(title(f.company), f.period),
      { text: f.role, color: muted, margin: [0, 1, 0, 5] },
      { text: [cv.alygen?.problem, evidence].filter(Boolean).join(' ') },
      ...(trim < 2 && f.bullets[1] ? [{ text: f.bullets[1].replaceAll('/week', ' a week').replaceAll('/day', ' a day'),
        margin: [0, 5, 0, 0] }] : []),
      ...(cv.alygen?.link ? [{ ...link(cv.alygen.link.replace(/^https:\/\//, ''), cv.alygen.link),
        fontSize: 10, bold: true, margin: [0, 5, 0, 0] }] : [])
    ] });
  }
  blocks.push({ stack: [section('Technical skills'), ...cv.skills.map(g => ({
    text: [{ text: `${g.label}   `, color: ink, bold: true },
      g.items.slice(0, trim >= 3 ? 4 : 7).join('  ·  ')], margin: [0, 2, 0, 0]
  }))] });
  blocks.push({ stack: [
    section('Education & credentials'),
    ...cv.education.map(text => ({ text, margin: [0, 1, 0, 0] })),
    ...cv.certifications.map((c, i) => ({ ...link(`${c.name}${c.issued ? ` (${c.issued})` : ''}`, c.url),
      margin: [0, i ? 1 : 6, 0, 0], fontSize: 10.1 })),
    { text: [{ text: 'Languages   ', bold: true, color: ink }, cv.languages], margin: [0, 7, 0, 0] }
  ] });
  return blocks;
}

type Fit = { size: number; gap: number; trim: number };
type Position = { top: number; pageNumber: number };
const target = 777;

// Measure each page independently, including the real portrait, wrapped lines and links.
// The zero-height canvas records the end of the body without counting the fixed footer.
function definition(cv: Cv, portrait: string, fits: Fit[], ends: Position[]) {
  const pages = [firstPage(cv, portrait, fits[0].trim), secondPage(cv, fits[1].trim)];
  const content = pages.map((blocks, i) => ({
    ...(i ? { pageBreak: 'before' } : {}),
    fontSize: fits[i].size,
    stack: [
      ...blocks.map((block, j) => ({ ...block, margin: [0, j ? fits[i].gap : 0, 0, 0] })),
      { id: `end${i}`, canvas: [{ type: 'line', lineColor: '#fff', x1: 0, y1: 0, x2: 0, y2: 0, lineWidth: 0 }] }
    ]
  }));
  return {
    info: { title: `${cv.person.name} | ${PUBLIC_SITE_TITLE}`, author: cv.person.name, creator: ATS_PUBLIC_CV_URL },
    pageSize: 'A4', pageMargins: [margin, 38, margin, 55],
    defaultStyle: { font: 'Roboto', color: '#263a51', lineHeight: 1.2, fontFeatures: { liga: false, clig: false } },
    styles: {
      section: { fontSize: 10, characterSpacing: 0.45, bold: true, color: blue },
      meta: { fontSize: 10, color: blue, bold: true, margin: [0, 1, 0, 0] }
    },
    footer: (page: number) => ({
      margin: [margin, 7, margin, 0], stack: [
        line(), { ...row({ text: cv.person.name, fontSize: 9.5, color: muted }, `0${page}   /   02`), margin: [0, 7, 0, 0] }
      ]
    }),
    pageBreakBefore(node: { id?: string; startPosition: Position }) {
      if (node.id === 'end0' || node.id === 'end1') ends[Number(node.id[3])] = node.startPosition;
      return false;
    },
    content
  };
}

export async function fitPublicSitePdf(cv: Cv, portraitPath: string) {
  const api = await loadPdfMake();
  const mime = /\.png$/i.test(portraitPath) ? 'png' : 'jpeg';
  const portrait = `data:image/${mime};base64,${fs.readFileSync(portraitPath).toString('base64')}`;
  const fits = [0, 1].map(() => ({ size: 11.2, gap: 12, trim: 0 }));
  for (let pass = 0; pass < 12; pass++) {
    const ends: Position[] = [];
    const doc = definition(cv, portrait, fits, ends);
    const buffer = await new Promise<Uint8Array>(resolve => api.createPdf(doc).getBuffer(resolve));
    if (!ends[0] || !ends[1]) throw new Error('Cannot verify the public PDF layout.');
    let changed = false;
    for (const [i, fit] of fits.entries()) {
      const overflow = ends[i].pageNumber > (i === 0 ? 1 : ends[0].pageNumber + 1);
      if (overflow || ends[i].top > 785) {
        if (fit.gap > 9) fit.gap = 9;
        else if (fit.size > 10.3) fit.size = Math.max(10.3, fit.size - 0.5);
        else if (fit.trim < 3) fit.trim++;
        else throw new Error(`Review page ${i + 1}: too much content for a readable CV.`);
        changed = true;
      } else if (target - ends[i].top > 10) {
        const gaps = doc.content[i].stack.length - 2;
        const gap = Math.min(28, fit.gap + (target - ends[i].top) / gaps);
        if (gap > fit.gap) {
          fit.gap = gap;
          changed = true;
        }
      }
    }
    if (!changed) {
      const pageCount = countPdfPages(buffer);
      if (pageCount !== 2) throw new Error(`Expected 2 pages, got ${pageCount}.`);
      return { buffer, pageCount, ends, fits };
    }
  }
  throw new Error('Could not balance the two CV pages. Keeping the previous PDF.');
}

export function defaultPublicCvPaths(treRoot: string) {
  return {
    json: path.join(treRoot, 'src', 'content', 'cv.generated.json'),
    portrait: path.join(treRoot, 'public', 'profile.jpeg'),
    pdf: path.join(treRoot, 'public', 'Vadym_Alyekseyenko_CV.pdf')
  };
}
