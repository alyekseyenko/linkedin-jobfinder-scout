import { describe, it, expect } from 'vitest';
import {
  compactTailoredCvForPdf,
  buildAtsCvPdfDocument,
  buildCvPdfFilename,
  buildAtsPdfDefinition,
  fitCvToTwoPages,
  formatLanguageLine,
  formatEdu,
  repairSpacedLetters,
  normalizePdfText,
  stripCompanyGrowthFromSummary,
  isGenericWrongHeadline,
  sortRoleTimelineDescending,
  resolveContactLinks,
  toRichSegments,
  projectLinkToShow,
  resolveAtsDisplayLines,
  type AtsPdfCv
} from '../lib/ats-pdf-export';
import { ATS_CV_PRESETS } from '../lib/ats-cv-presets';
import { buildMasterImpactCv } from '../lib/master-cv';

const richSampleCv: AtsPdfCv = {
  personal_info: {
    name: 'Vadym Alyekseyenko',
    title: 'Digital Transformation Lead & AI/Automation Engineer',
    email: 'alex@example.com',
    phone: '+351000000000',
    location: 'Portugal · EU remote · US remote (contractor)',
    website: 'https://www.linkedin.com/in/vadym-alyekseyenko-0113b11b0/'
  },
  target_headline: 'Digital Transformation Lead, AI Automation and Data Platforms',
  summary:
    'Principal engineer and digital transformation lead for HABITARMOS / ESTORESRAINHA GROUP: built HABITAI unifying ERP, CRM, predictive inventory, logistics 360, and MCP agent orchestration across 4 brands. Founder of ALYGEN B2B lead intelligence engine (https://github.com/alyekseyenko/alygen). Leads product squad and 55-project Innovation Hub saving ~465h/month with ~2,890% modeled ROI.',
  core_competencies: {
    leadership_and_delivery: [
      'Digital Transformation & PMO',
      'FinOps & ROI Governance',
      'Executive Stakeholder Alignment',
      'Cross-Functional Squad Leadership',
      'Change Management (40+ Staff)'
    ],
    technical: [
      'Multi-Agent Systems (LangGraph, CrewAI, MCP)',
      'Hybrid Cloud ELT & Data Warehousing (dbt, Postgres)',
      'Modular Monolith & Microservices Architecture',
      'Multimodal RAG (Docling, ColPali, Qdrant)',
      'Full-Stack & Offline-First PWAs (Next.js, FastAPI)'
    ],
    platforms_and_tools: [
      'Python, TypeScript, React 19, Next.js 16',
      'PostgreSQL, pgvector, SQL Server (PHC ERP), Redis',
      'n8n, Zoho Bigin, Zoho Flow, Twenty CRM',
      'Docker Compose, Hetzner Cloud, GCP Vertex AI',
      'Prometheus, Grafana, Loki, Alertmanager'
    ]
  },
  hard_skills: [
    'Python',
    'TypeScript',
    'FastAPI',
    'Next.js',
    'React',
    'PostgreSQL',
    'pgvector',
    'LangGraph',
    'Model Context Protocol (MCP)',
    'Qdrant',
    'Docling',
    'ColPali',
    'dbt',
    'SQL Server (PHC ERP)',
    'Zoho Bigin',
    'Twenty CRM',
    'n8n',
    'Docker Compose',
    'Prometheus',
    'Grafana',
    'Loki',
    'GCP Vertex AI',
    'Hetzner Cloud',
    'Playwright'
  ],
  experience: [
    {
      company: 'HABITARMOS / ESTORESRAINHA GROUP',
      role: 'Digital Transformation Lead & AI/Automation Engineer',
      period: 'Jul 2020 - Present',
      role_timeline: [
        {
          role: 'Digital Transformation Lead & AI/Automation Engineer',
          period: 'Jan 2026 - Present'
        },
        {
          role: 'Senior AI Systems and Automation Engineer',
          period: 'Jan 2024 - Dec 2025'
        },
        {
          role: 'Software and Automation Developer',
          period: 'Jul 2020 - Dec 2023'
        }
      ],
      bullets: [
        'Own HABITAI unified operations platform connecting PHC SQL Server, Zoho Bigin, Twenty CRM, predictive inventory, and MCP natural-language agent tools across 4 group brands.',
        'Run the 55-project Innovation Hub control tower with ~28-day average delivery, ~465 hours/month saved, ~EUR 825k modeled annual pipeline impact, and ~2,890% modeled ROI.',
        'Designed and shipped habitarmos-phc-replica: outbound-only Python sync from dual PHC SQL Server databases into VPS PostgreSQL (5M+ rows, 24+22 tables, ~8.9 GB, 15-min incremental sync in ~5s, 99.1% reliability, ~12k weekly quality checks).',
        'Orchestrate 80+ production workflows across n8n, Zoho Flow, and Make.com (~22.5k n8n executions/7d and ~4k Zoho Flow runs/month) decoupling CRM and field ops from LAN SQL.',
        'Delivered app-tecnicos offline-first PWA (https://github.com/alyekseyenko/services-blinds) in production for 40 daily users across technicians, warehouse, dispatch, and office.',
        'Built orcamentos-ia multi-supplier quoting engine with 20+ catalog plug-ins, 124k+ deterministic pricing tiers, and Docling PDF ingestion reducing quote turnaround from days to minutes.'
      ]
    },
    {
      company: 'ALYGEN',
      role: 'Founder — B2B Lead Intelligence & Automation',
      period: 'Jan 2025 - Present',
      bullets: [
        'Founded ALYGEN and built Alygen CRM (https://github.com/alyekseyenko/alygen): distributed Chromium audit engine (12+ SEO/GDPR/security checks), RandomForest Q-Score, and multi-agent PT-PT outreach.',
        'Scaled outbound prospecting from ~4 to ~200 leads/day with sub-3-minute proposal turnaround, generating EUR 20k+ in closed deals across 6,000+ audited companies.',
        'Engineered local-first polyglot stack (React/Vite, Node.js Express + Zod, Python FastAPI, PostgreSQL/pgvector with SQLite WAL failover) and Praxis evaluation-first agent harness (https://github.com/alyekseyenko/praxis-alygen).'
      ]
    },
    {
      company: 'ALYGEN (freelance B2B practice)',
      role: 'Freelance Digital Transformation Partner & Technical Owner',
      period: '2021 - Present',
      bullets: [
        'Long-term e-commerce and events client: three production sites from zero, with custom plugins and technical SEO.',
        'Grew inbound lead acquisition from ~2 leads/week to ~5-10 leads/day and operated e-commerce plus event ticketing in production for 3+ years.'
      ]
    }
  ],
  selected_projects: [
    {
      name: 'HABITAI — Unified Operations & Intelligence Platform',
      company: 'HABITARMOS GROUP',
      period: '2023 - Present',
      tech: ['Next.js', 'FastAPI', 'TypeScript', 'Python', 'PHC ERP', 'Qdrant', 'Docling', 'ColPali', 'MCP'],
      impact:
        'Single source of truth across warehouses, 500+ distributors, finance, and field ops with MCP agent Q&A and 80+ production workflows.'
    },
    {
      name: 'PHC ERP -> Cloud Read Replica (habitarmos-phc-replica)',
      company: 'HABITARMOS GROUP',
      period: '2025 - 2026',
      tech: ['Python', 'SQL Server', 'PostgreSQL', 'JSONB', 'dbt', 'Docker', 'n8n', 'Twenty CRM'],
      impact:
        'Replicated 5M+ rows across 24+22 tables from twin PHC databases (~14.9k catalog tables) with 15-min incremental sync (~5s median) and <=0.5% daily reconciliation delta.'
    },
    {
      name: 'Container Risk Radar (Riskyfractor)',
      company: 'HABITARMOS GROUP',
      period: 'Jan 2026 - Present',
      tech: ['Prometheus', 'PromQL', 'Loki', 'Grafana Alloy', 'Next.js 16', 'Python', 'Alertmanager'],
      impact:
        'Unified observability control plane computing explainable per-container risk_score (0.0-1.0) across VPS fleet, websites, and n8n workers with Slack/Telegram alerting.'
    },
    {
      name: 'LFG Valorant — Discord Community Platform (lfgbot)',
      company: 'Independent / Open Source',
      period: 'Oct 2025 - Present',
      tech: ['Python', 'FastAPI', 'PostgreSQL 16', 'React', 'Docker Compose', 'Discord OAuth2'],
      impact:
        'Serves ~13k-member community with structured NPVP lobbies and gamification, driving ~1k messages/day and +35% engagement in the first 3 days post-migration (https://github.com/alyekseyenko/lfgbot).'
    },
    {
      name: 'LinkedIn Jobfinder Scout — Agentic Career Intelligence',
      company: 'Open Source Portfolio',
      period: '2025 - Present',
      tech: ['LangGraph', 'CrewAI', 'FastAPI', 'React 19', 'pgvector', 'Qdrant', 'Playwright'],
      impact:
        '6-agent recruitment intelligence swarm with dual vector memory, factual ATS resume tailoring, and OpenTelemetry tracing (https://github.com/alyekseyenko/linkedin-jobfinder-scout).'
    }
  ],
  education: [
    { degree: 'BA in Multimedia Design', institution: 'ESAD.CR', details: '2017 - 2020' },
    { degree: 'BSc studies in Computer Engineering', institution: 'ESTG Leiria', details: '2014 - 2017' }
  ],
  certifications: [
    'Microsoft Generative AI Engineering, Microsoft (2026)',
    'Machine Learning, DeepLearning.AI (2026)',
    'Google Advanced Data Analytics, Google',
    'Professional Scrum Master I (PSM I), Scrum.org (2026)',
    'Generative AI Leader, Google Cloud',
    'IBM AI Product Manager, IBM (2025)'
  ],
  languages: [
    'Portuguese (native)',
    'Ukrainian (native)',
    'Russian (native)',
    'English (full professional proficiency)'
  ]
};

describe('ATS PDF Exporter (clean minimal layout)', () => {
  it('sortRoleTimelineDescending orders career progression newest-first', () => {
    const sorted = sortRoleTimelineDescending([
      { role: 'Senior AI', period: 'Jan 2024 - Dec 2025' },
      { role: 'Lead', period: 'Jan 2026 - Present' },
      { role: 'Developer', period: 'Jul 2020 - Dec 2023' }
    ]);
    expect(sorted.map((s) => s.period)).toEqual([
      'Jan 2026 - Present',
      'Jan 2024 - Dec 2025',
      'Jul 2020 - Dec 2023'
    ]);
  });

  it('repairSpacedLetters fixes broken letter spacing from AI text', () => {
    expect(repairSpacedLetters('C r o s s f u n c t i o n a l')).toBe('Crossfunctional');
    expect(normalizePdfText('modular monolith → microservices')).toBe('modular monolith - microservices');
    expect(normalizePdfText('~2,890% ROI across 6,000+ audits,with 4 brands')).toBe(
      '~2,890% ROI across 6,000+ audits, with 4 brands'
    );
    expect(normalizePdfText('MCP obter_metrica over raw_rows, **bold** _italic_')).toBe(
      'MCP obter_metrica over raw_rows, bold italic'
    );
  });

  it('renders without fi/fl/ff ligature glyphs so copied text and ATS parsing stay intact', async () => {
    const pdfMod = await import('pdfmake/build/pdfmake');
    const vfsMod = await import('pdfmake/build/vfs_fonts');
    const api = (pdfMod.default ?? pdfMod) as unknown as {
      addVirtualFileSystem: (vfs: Record<string, string>) => void;
      createPdf: (d: unknown) => { getBuffer: (cb: (b: Uint8Array) => void) => void };
    };
    api.addVirtualFileSystem((vfsMod.default ?? vfsMod) as unknown as Record<string, string>);
    const definition = {
      ...(buildAtsPdfDefinition({
        ...richSampleCv,
        summary: 'First official field workflows offline with efficient staff figures and proficiency.'
      }) as Record<string, unknown> & { defaultStyle: Record<string, unknown> }),
      compress: false
    };
    const render = (d: unknown) =>
      new Promise<string>((resolve) =>
        api.createPdf(d).getBuffer((b) => resolve(new TextDecoder('latin1').decode(b).toLowerCase()))
      );
    const ligatureGlyphMap = /<0066 ?00(?:66|69|6c)/;

    const withLigatures = await render({
      ...definition,
      defaultStyle: { ...definition.defaultStyle, fontFeatures: undefined }
    });
    expect(withLigatures).toMatch(ligatureGlyphMap);

    const raw = await render(definition);
    expect(raw).toContain('begincmap');
    expect(raw).not.toMatch(ligatureGlyphMap);
  });

  it('strips company growth from the summary but keeps unrelated multipliers and EUR figures', () => {
    expect(
      stripCompanyGrowthFromSummary(
        'AI engineer with 80+ production workflows and supported a 2x commercial volume increase. Ships MCP tools for governed metrics.'
      )
    ).toBe('AI engineer with 80+ production workflows. Ships MCP tools for governed metrics.');
    expect(stripCompanyGrowthFromSummary('Cut deploy time 2x with CI caching across 5 services.')).toBe(
      'Cut deploy time 2x with CI caching across 5 services.'
    );
    expect(
      stripCompanyGrowthFromSummary('Semantic layer caught a revenue overstatement of more than 2.5x before it reached the CRM.')
    ).toMatch(/2\.5x/);
  });

  it('compactTailoredCvForPdf keeps HABITARMOS impact bullets (up to 6) and 3 projects', () => {
    const compacted = compactTailoredCvForPdf(richSampleCv);
    expect(compacted.experience?.[0]?.bullets?.length).toBe(6);
    expect(compacted.experience?.[0]?.role_timeline?.map((step) => step.role)).toEqual([
      'Digital Transformation Lead & AI/Automation Engineer',
      'Senior AI Systems and Automation Engineer',
      'Software and Automation Developer'
    ]);
    expect(compacted.selected_projects?.length).toBe(3);
    expect(compacted.selected_projects?.[0]?.tech?.length).toBeGreaterThan(0);
    expect(compacted.hard_skills?.length).toBeLessThanOrEqual(16);
    expect(compacted.core_competencies).toBeNull();
    const growthMentions =
      (compacted.summary?.match(/~2x nominal|commercial volume/gi) || []).length +
      (compacted.experience?.[0]?.bullets || []).filter((b) =>
        /~2x nominal|commercial volume/i.test(b)
      ).length;
    expect(growthMentions).toBeGreaterThanOrEqual(1);
    expect(growthMentions).toBeLessThanOrEqual(2);
    expect(compacted.summary).not.toMatch(/EUR\s*8\.7/);
    expect(compacted.summary).not.toMatch(/ROI\.8M|\(2019\)/);
    expect(compacted.target_headline).toBe('Digital Transformation Lead, AI Automation and Data Platforms');
    expect(isGenericWrongHeadline('Principal Engineer')).toBe(true);
    expect(compacted.languages?.length).toBe(4);

    for (const exp of compacted.experience || []) {
      for (const b of exp.bullets || []) {
        expect(b.endsWith('.')).toBe(true);
        expect(b.includes('..')).toBe(false);
        expect(b).not.toMatch(/\s+(?:and|or|with|across|into|from)\.$/i);
      }
    }

    const longPhcBullet =
      'Architected habitarmos-phc-replica in production: a 5M+ row (~5.4M measured, ~8.9 GB PostgreSQL) dual-tenant PHC ERP cloud read-replica across 24 + 22 tables with 15-minute incremental sync (~5s median, 99.1% reliability), hourly dbt semantic marts (67 models, 114 tests across HabitArmos and Estores), and an MCP metric server (obter_metrica, 41/41 eval Q&A) so AI agents and CRM pipelines never query raw ERP JSONB.';
    const compactedLong = compactTailoredCvForPdf({
      ...richSampleCv,
      experience: [
        {
          ...richSampleCv.experience![0],
          bullets: [longPhcBullet]
        }
      ]
    });
    expect(compactedLong.experience?.[0]?.bullets?.some((b) => b.includes('never query raw ERP JSONB.'))).toBe(true);
  });

  it('buildCvPdfFilename uses candidate name (no ATS prefix)', () => {
    const name = buildCvPdfFilename(richSampleCv, {
      targetRole: 'Senior DevOps Engineer',
      targetCompany: 'Allia Health'
    });
    expect(name).toMatch(/^Vadym_Alyekseyenko_/);
    expect(name).not.toMatch(/ATS/i);
    expect(name.endsWith('.pdf')).toBe(true);
    expect(name).toContain('Allia_Health');
  });

  it('header contact links show visible short URLs (ATS-readable)', () => {
    const links = resolveContactLinks(richSampleCv.personal_info);
    expect(links.map((l) => l.label)).toEqual([
      'linkedin.com/in/vadym-alyekseyenko-0113b11b0',
      'github.com/alyekseyenko'
    ]);
    const json = JSON.stringify(buildAtsPdfDefinition(richSampleCv));
    expect(json).toContain('"text":"linkedin.com/in/vadym-alyekseyenko-0113b11b0"');
    expect(json).toContain('"text":"github.com/alyekseyenko"');
  });

  it('URLs inside bullets become short clickable link segments, keeping trailing punctuation', () => {
    const segs = toRichSegments('Built Alygen CRM (https://github.com/alyekseyenko/alygen). See github.com/alyekseyenko/lfgbot.');
    const links = segs.filter((s) => s.href);
    expect(links.map((l) => l.text)).toEqual(['github.com/alyekseyenko/alygen', 'github.com/alyekseyenko/lfgbot']);
    expect(links[0].href).toBe('https://github.com/alyekseyenko/alygen');
    expect(segs.map((s) => s.text).join('')).toBe(
      'Built Alygen CRM (github.com/alyekseyenko/alygen). See github.com/alyekseyenko/lfgbot.'
    );
    const json = JSON.stringify(buildAtsPdfDefinition(richSampleCv));
    expect(json).toContain('"link":"https://github.com/alyekseyenko/alygen"');
  });

  it('dedupes overlapping hard skills in compact PDF output', () => {
    const compacted = compactTailoredCvForPdf({
      ...richSampleCv,
      hard_skills: [
        'Model Context Protocol (MCP) & Agent Orchestration',
        'Model Context Protocol (MCP)',
        'Python & FastAPI Backend Development',
        'Python',
        'FastAPI',
        'TypeScript',
        'PostgreSQL',
        'Next.js',
        'React',
        'pgvector',
        'Docker, CI/CD & Production Reliability',
        'Docker'
      ],
      core_competencies: {
        technical: ['TypeScript', 'PostgreSQL', 'Next.js']
      }
    });
    const skills = compacted.hard_skills || [];
    expect(skills.filter((s) => /\bmcp\b/i.test(s)).length).toBe(1);
    expect(skills.filter((s) => /\bpython\b/i.test(s)).length).toBe(1);
    expect(skills).not.toContain('Python');
    expect(skills).not.toContain('Docker');
  });

  it('ranks hard skills matching job keywords first before the 16-skill cut', () => {
    const compacted = compactTailoredCvForPdf(
      { ...richSampleCv, hard_skills: [...(richSampleCv.hard_skills || []), 'Kubernetes', 'Terraform'] },
      { keywords: ['Terraform', 'kubernetes', 'Grafana'] }
    );
    expect(compacted.hard_skills?.slice(0, 3)).toEqual(['Grafana', 'Kubernetes', 'Terraform']);
    expect(compacted.hard_skills?.length).toBeLessThanOrEqual(16);
  });

  it('keeps project period and link, and hides link already present in impact', () => {
    const compacted = compactTailoredCvForPdf({
      ...richSampleCv,
      selected_projects: [
        { name: 'Repo project', period: 'Oct 2025 to Present', impact: 'Short impact.', link: 'https://github.com/alyekseyenko/x' }
      ]
    });
    const p = compacted.selected_projects?.[0];
    expect(p?.period).toBe('Oct 2025 - Present');
    expect(projectLinkToShow(p!)).toEqual({ label: 'github.com/alyekseyenko/x', href: 'https://github.com/alyekseyenko/x' });
    expect(
      projectLinkToShow({ link: 'https://github.com/alyekseyenko/lfgbot', impact: 'Bot (https://github.com/alyekseyenko/lfgbot).' })
    ).toBeNull();
  });

  it('does not rewrite EUR millions outside HabitArmos revenue context', () => {
    const compacted = compactTailoredCvForPdf({
      ...richSampleCv,
      summary: 'Led ALYGEN to a EUR 20M addressable pipeline. HabitArmos PHC revenue grew from EUR 1.1M to EUR 2.2M.'
    });
    expect(compacted.summary).toContain('EUR 20M addressable pipeline');
    expect(compacted.summary).not.toMatch(/EUR\s*2\.2/);
  });

  it('builds a left-aligned document definition', () => {
    const definition = buildAtsPdfDefinition(richSampleCv) as {
      defaultStyle?: { alignment?: string };
      content?: unknown[];
    };
    expect(definition.defaultStyle?.alignment).toBe('left');
    expect(JSON.stringify(definition)).toContain('https://github.com/alyekseyenko');
    expect(JSON.stringify(definition)).toContain('linkedin.com/in/vadym-alyekseyenko');
    expect((definition.content || []).length).toBeGreaterThan(4);
  });

  it('buildAtsCvPdfDocument renders rich CV across at most 2 pages', async () => {
    const { buffer, pageCount } = await buildAtsCvPdfDocument(richSampleCv, {
      targetRole: 'Principal AI Engineer',
      targetCompany: 'Acme AI'
    });

    expect(buffer.byteLength).toBeGreaterThan(1000);
    expect(pageCount).toBeGreaterThanOrEqual(1);
    expect(pageCount).toBeLessThanOrEqual(2);
  });

  it('fits concise CV on a single page cleanly when content is short', async () => {
    const shortCv: AtsPdfCv = {
      personal_info: {
        name: 'Vadym Alyekseyenko',
        title: 'AI Engineer',
        email: 'vadym@example.com',
        location: 'Portugal'
      },
      summary: 'Concise summary with factual metrics.',
      hard_skills: ['Python', 'FastAPI', 'PostgreSQL', 'React'],
      experience: [
        {
          company: 'HABITARMOS',
          role: 'Principal AI Engineer',
          period: '2020 - Present',
          bullets: [
            'Built HABITAI platform across 4 brands.',
            'Delivered 80+ production workflows.'
          ]
        }
      ],
      selected_projects: [
        {
          name: 'HABITAI',
          impact: 'Unified ERP and CRM operations.'
        }
      ],
      education: ['BA in Design, ESAD.CR (2020)']
    };

    const { pageCount } = await buildAtsCvPdfDocument(shortCv);
    expect(pageCount).toBe(1);
  });

  it('renders all 4 October 2026 market presets to at most 2 A4 pages with clean ATS rules', async () => {
    expect(ATS_CV_PRESETS.length).toBe(4);
    for (const preset of ATS_CV_PRESETS) {
      const compacted = compactTailoredCvForPdf(preset.cv, { keywords: preset.keywords });
      const { titleLine } = resolveAtsDisplayLines(compacted);
      expect(titleLine.length).toBeGreaterThan(10);
      expect(isGenericWrongHeadline(titleLine)).toBe(false);
      expect(compacted.experience?.[0]?.bullets?.length).toBe(6);
      expect(compacted.selected_projects?.length).toBe(3);
      expect(compacted.hard_skills?.length).toBeLessThanOrEqual(16);

      const { buffer, pageCount } = await buildAtsCvPdfDocument(preset.cv, {
        targetRole: preset.trackTitle,
        keywords: preset.keywords
      });
      expect(buffer.byteLength).toBeGreaterThan(1500);
      expect(pageCount).toBeGreaterThanOrEqual(1);
      expect(pageCount).toBeLessThanOrEqual(2);
    }
  });

  it('keeps every project and experience bullet in the full general CV', () => {
    const cv = buildMasterImpactCv({
      personal_info: { name: 'Vadym Alyekseyenko', title: 'Lead' },
      summary: 'Built production systems.',
      experience: [
        {
          company: 'ALYGEN practice',
          role: 'Lead',
          period: '2024 - Present',
          bullets: ['One.', 'Two.', 'Three.', 'Four.', 'Five.', 'Six.', 'Seven.']
        }
      ],
      hard_skills: ['Python', 'Docker'],
      projects: [
        { title: 'HABITAI', portfolio_priority: 'flagship', edges_outcomes: ['Unified operations cockpit for four brands.'] },
        { title: 'Risk Radar', portfolio_priority: 'high', context: 'Prometheus and Grafana fleet observability in production.' },
        { title: 'Extra', portfolio_priority: 'low', edges_outcomes: ['A smaller shipped tool used by the team.'] }
      ]
    });
    const full = compactTailoredCvForPdf(cv, { full: true });
    expect(full.experience?.[0]?.bullets?.length).toBe(7);
    expect(full.selected_projects?.map((p) => p.name)).toEqual(['HABITAI', 'Risk Radar', 'Extra']);
    expect(full.hard_skills).toEqual(['Python', 'Docker']);
  });

  it('drops HTML and WordPress from the senior general CV', () => {
    const cv = buildMasterImpactCv({
      personal_info: { name: 'Vadym Alyekseyenko', title: 'Lead' },
      summary: 'Built production systems.',
      experience: [
        {
          company: 'HABITARMOS / ESTORESRAINHA GROUP',
          role: 'Developer',
          period: '2020 - 2023',
          bullets: [
            'Built sites in custom HTML/CSS and WordPress catalogs with 15k visits.',
            'Shipped a FastAPI service.'
          ]
        }
      ],
      hard_skills: ['WordPress', 'HTML/CSS', 'Python', 'FastAPI', 'PostgreSQL', 'Docker'],
      projects: [
        { title: 'Brand websites', context: 'WordPress and HTML/CSS catalogs.', edges_outcomes: ['15k visits on the catalog sites.'] },
        { title: 'PHC replica', portfolio_priority: 'flagship', edges_outcomes: ['5.4M governed PostgreSQL rows in the read replica.'] }
      ]
    });
    expect(cv.hard_skills?.some((skill) => /wordpress|html/i.test(skill))).toBe(false);
    expect(cv.hard_skills?.[0]).toBe('Python');
    expect(cv.experience?.[0]?.bullets?.[0]).not.toMatch(/wordpress|html/i);
    expect(cv.selected_projects?.map((project) => project.name)).toEqual(['PHC replica']);
  });

  it('fits a long general CV onto at most 2 pages', async () => {
    const bullet = 'Architected production systems across ERP, CRM, field operations, and automation with measurable delivery for owners.';
    const cv = buildMasterImpactCv({
      personal_info: { name: 'Vadym Alyekseyenko', title: 'Digital Transformation Lead', email: 'a@b.c', location: 'Portugal' },
      summary: 'Digital transformation lead for a four-brand group. Built the operations cockpit, the ERP read replica, field apps, and the automation portfolio.',
      experience: [0, 1, 2].map((i) => ({
        company: 'HABITARMOS / ESTORESRAINHA GROUP',
        role: `Role ${i}`,
        period: '2024 - Present',
        bullets: Array.from({ length: 6 }, () => bullet)
      })).concat([
        {
          company: 'ALYGEN',
          role: 'Consultant',
          period: '2021 - Present',
          bullets: [
            'Closed €20k+ in client work after prospecting 6,000+ companies with automated audits.',
            'Built Alygen CRM and scaled outreach from ~4 to ~200 leads/day.',
            'Long-term e-commerce client sites grew leads from ~2/week to ~5-10/day.'
          ]
        }
      ]),
      hard_skills: Array.from({ length: 30 }, (_, i) => `Skill${i}`),
      projects: Array.from({ length: 12 }, (_, i) => ({
        title: `Project ${i}`,
        portfolio_priority: i < 2 ? 'flagship' : 'high',
        edges_outcomes: [bullet, bullet]
      })),
      education: [{ degree: 'BA', institution: 'ESAD', details: '2020' }],
      certifications: ['PSM I, Scrum.org (2024)', 'Google Data Analytics, Google (2023)'],
      languages: ['English (professional)', 'Portuguese (native)']
    });
    const fitted = await fitCvToTwoPages(cv);
    const { pageCount } = await buildAtsCvPdfDocument(fitted.cv, fitted.layout);
    expect(pageCount).toBeLessThanOrEqual(2);
    expect(pageCount).toBeGreaterThanOrEqual(1);
    expect((fitted.cv.selected_projects || []).length).toBeGreaterThan(0);
    const alygen = fitted.cv.experience?.find((role) => /alygen/i.test(role.company));
    expect(alygen?.bullets?.some((b) => /€20k/i.test(b))).toBe(true);
    expect((alygen?.bullets || []).length).toBeGreaterThanOrEqual(2);
  });

  it('packs languages and education onto short lines', () => {
    expect(
      formatLanguageLine([
        'Portuguese (native)',
        'Ukrainian (native)',
        'Russian (native)',
        'English (full professional proficiency)'
      ])
    ).toBe('Portuguese, Ukrainian, Russian (native) · English (professional)');
    expect(
      formatEdu({
        degree: 'BA in Multimedia Design',
        institution: 'ESAD.CR',
        details: '2017 - 2020',
        honors: 'Best student / top graduate'
      })
    ).toContain('top graduate');
  });

  it('normalizes double arrows and math symbols missing from Roboto VFS', () => {
    expect(normalizePdfText('PHC ERP ↔ Zoho · ≤0.5% · ≈2x · 3×4')).toBe('PHC ERP - Zoho · <=0.5% · ~2x · 3x4');
  });

  it('produces a clean, non-repetitive, confidential-safe 2-page master CV from backend/user_cv.json', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const cvPath = path.resolve(__dirname, '../../../backend/user_cv.json');
    if (!fs.existsSync(cvPath)) return;
    const rawCv = JSON.parse(fs.readFileSync(cvPath, 'utf8'));
    rawCv.projects.push({
      title: 'HABITARMOS 75+ Workflow Ecosystem',
      edges_outcomes: ['2409% portfolio ROI with €814K annual pipeline value', 'Reclaimed ~396h/month across a 33-person organization']
    });
    const master = buildMasterImpactCv(rawCv);
    const fitted = await fitCvToTwoPages(master);

    expect(fitted.pageCount).toBe(2);
    expect(fitted.buffer.byteLength).toBeGreaterThan(2000);

    const expBlob = (fitted.cv.experience || []).flatMap((e) => e.bullets || []).join(' ');
    const projNames = (fitted.cv.selected_projects || []).map((p) => p.name);
    const fullBlob = JSON.stringify(fitted.cv);

    // Proof in Experience (not only in summary).
    expect(fitted.cv.personal_info?.title).toMatch(/Applied AI & Automation Engineer/);
    expect(expBlob).toMatch(/I design and ship the production systems myself/);
    expect(expBlob).not.toMatch(/4-person|2409|75\+/i);
    expect(fitted.cv.hard_skills).toEqual(
      expect.arrayContaining(['Qdrant', 'Docling', 'Celery', 'Twenty CRM', 'Zoho Bigin', 'Make.com', 'Vitest', 'Linux', 'GitHub Actions'])
    );
    expect((fitted.cv.certifications || []).join(' ')).toMatch(/2026/);
    expect((fitted.cv.certifications || []).join(' ')).not.toMatch(/Generative AI Leader/);
    expect(expBlob).toMatch(/465h\/month/i);
    expect(expBlob).toMatch(/~40 people/i);

    // Zero repetition between Experience and Selected Projects.
    expect(projNames.length).toBeGreaterThanOrEqual(2);
    expect(projNames.length).toBeLessThanOrEqual(3);
    expect(projNames.some((n) => /habitai|zohosync|phc erp|alygen crm/i.test(n))).toBe(false);
    expect(projNames.some((n) => /risk radar/i.test(n))).toBe(true);
    expect(projNames.some((n) => /lfg valorant/i.test(n))).toBe(true);

    // No confidentiality leaks, no draft clutter, no vague attribution.
    expect(fullBlob).not.toMatch(/habitarmos-phc-replica|ssh tunnel|hetzner|\blan sql\b/i);
    expect(fullBlob).not.toMatch(/runs\/7d|24\+22|\(oct 2026|internal figures|growth not profit/i);
    expect(fullBlob).not.toMatch(/4,186\s+weekly\s+active\s+users/i);
    expect(fullBlob).not.toMatch(/2409|€814|396h|33-person/i);
  });
});
