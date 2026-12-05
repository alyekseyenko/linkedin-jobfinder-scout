import React, { useEffect, useMemo, useState } from 'react';
import { Database, FileText, Download, Loader2, Sparkles, Target, TrendingUp } from 'lucide-react';
import { mcpService } from '../lib/mcp-service';
import {
  buildAtsCvPdfDocument,
  buildCvPdfFilename,
  compactTailoredCvForPdf,
  downloadAtsCvPdf
} from '../lib/ats-pdf-export';
import { ATS_CV_PRESETS, type AtsCvPreset } from '../lib/ats-cv-presets';
import { AtsCvDocument } from './AtsCvDocument';
import { CoverLetterPanel, TeachMotivationPanel } from './CoverLetterPanel';

type CoreCompetencies = {
  leadership_and_delivery?: string[];
  technical?: string[];
  platforms_and_tools?: string[];
};

type TailoredCv = {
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
  core_competencies?: CoreCompetencies | null;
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
  }>;
  hard_skills?: string[];
  education?: Array<string | { degree?: string; institution?: string; details?: string }>;
  certifications?: string[];
  languages?: string[];
  keywords_used?: string[];
  fit_notes?: string;
};

type FitBreakdown = {
  titleScore: number;
  skillsScore: number;
  domainScore: number;
};

type AgentTraceLine = {
  agent: string;
  tool: string;
  one_line: string;
};

type ContextInsights = {
  vector_memory_count: number;
  memory_hits: Array<{ source: string; similarity_percent: number; snippet: string }>;
  ranked_projects: Array<{
    title: string;
    company?: string;
    portfolio_priority?: string;
    relevance_score: number;
    tech: string[];
  }>;
  experience_focus: Array<{ company: string; role: string; period: string }>;
  metric_highlights: string[];
  data_sources: string[];
};

type FitAssessment = {
  admission_chance_percent: number;
  match_score: number;
  keyword_overlap_only?: boolean;
  overlap_label_en?: string;
  level: string;
  label_en: string;
  matched_skills: string[];
  skills_gaps: string[];
  breakdown?: FitBreakdown;
  chance_rationale?: string;
  disclaimer_en?: string;
};

const CIRC = 100.53;

function cleanAtsCopy(text: string) {
  if (!text) return '';
  return text.replace(/\u2014|\u2013/g, ',').replace(/\s+/g, ' ').trim();
}

function ChanceRing({
  percent,
  label,
  keywordOverlapOnly
}: {
  percent: number;
  label: string;
  keywordOverlapOnly?: boolean;
}) {
  const dashOffset = CIRC - (CIRC * percent) / 100;
  const color =
    percent >= 80 ? '#22c55e' : percent >= 65 ? '#38bdf8' : percent >= 45 ? '#fbbf24' : '#f87171';
  return (
    <div className="flex items-center gap-4">
      <div className="relative w-20 h-20 shrink-0">
        <svg className="w-20 h-20 -rotate-90" viewBox="0 0 36 36">
          <circle cx="18" cy="18" r="16" fill="none" stroke="#e2e8f0" strokeWidth="3" />
          <circle
            cx="18"
            cy="18"
            r="16"
            fill="none"
            stroke={color}
            strokeWidth="3"
            strokeDasharray={CIRC}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-lg font-black text-slate-900">
          {percent}%
        </span>
      </div>
      <div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
          {keywordOverlapOnly ? 'Keyword overlap' : 'Screening fit'}
        </p>
        <p className="text-base font-bold text-slate-900">{label}</p>
        {keywordOverlapOnly ? (
          <p className="text-[10px] text-slate-500 mt-0.5">Heuristic overlap with the job description only</p>
        ) : (
          <p className="text-[10px] text-slate-500 mt-0.5">Screening estimate: {percent}%</p>
        )}
      </div>
    </div>
  );
}

export default function AtsCvPage() {
  const [jobUrl, setJobUrl] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [company, setCompany] = useState('');
  const [tailored, setTailored] = useState<TailoredCv | null>(null);
  const [fitAssessment, setFitAssessment] = useState<FitAssessment | null>(null);
  const [target, setTarget] = useState<{ jobTitle: string; company: string } | null>(null);
  const [agentTrace, setAgentTrace] = useState<AgentTraceLine[]>([]);
  const [jobSource, setJobSource] = useState<string | null>(null);
  const [contextInsights, setContextInsights] = useState<ContextInsights | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wantCoverLetter, setWantCoverLetter] = useState(false);
  const [coverJob, setCoverJob] = useState<{ title: string; company: string; description: string; url?: string } | null>(
    null
  );
  const [activePresetId, setActivePresetId] = useState<string | null>(null);

  const loadPreset = (preset: AtsCvPreset) => {
    setError(null);
    setActivePresetId(preset.id);
    setFitAssessment(null);
    setAgentTrace([]);
    setJobSource('curated_2026_preset');
    setContextInsights(null);
    setTarget({ jobTitle: preset.trackTitle, company: '' });
    setTailored({
      ...preset.cv,
      keywords_used: preset.keywords,
      fit_notes: preset.fitNotes
    });
  };

  const downloadPresetPdf = (preset: AtsCvPreset) => {
    void downloadAtsCvPdf(preset.cv, preset.fileBase, {
      targetRole: preset.trackTitle,
      keywords: preset.keywords
    }).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'PDF export failed.');
    });
  };

  const downloadAllPresetsPdf = async () => {
    for (const preset of ATS_CV_PRESETS) {
      try {
        await downloadAtsCvPdf(preset.cv, preset.fileBase, {
          targetRole: preset.trackTitle,
          keywords: preset.keywords
        });
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'PDF export failed.');
        break;
      }
    }
  };

  const handleGenerate = async () => {
    const url = jobUrl.trim();
    const desc = jobDescription.trim();
    if (!url && desc.length < 10) {
      setError('Paste a job URL or a description with at least 10 characters.');
      return;
    }
    setError(null);
    setActivePresetId(null);
    setLoading(true);
    setTailored(null);
    setCoverJob(null);
    setFitAssessment(null);
    setAgentTrace([]);
    setJobSource(null);
    setContextInsights(null);
    try {
      const normalizedUrl = url
        ? /^https?:\/\//i.test(url)
          ? url.trim()
          : `https://${url.trim().replace(/^\/+/, '')}`
        : '';
      const result = await mcpService.tailorCvFromDescription({
        jobUrl: normalizedUrl || undefined,
        jobDescription: desc || undefined,
        jobTitle: jobTitle.trim() || undefined,
        company: company.trim() || undefined
      });
      if (result.job_context) {
        setJobTitle(result.job_context.title || jobTitle);
        setCompany(result.job_context.company || company);
        setJobDescription(result.job_context.description || desc);
        if (result.job_context.jobUrl) setJobUrl(result.job_context.jobUrl);
      }
      setTailored(result.tailored_cv);
      setCoverJob({
        title: result.job_context?.title || result.target?.jobTitle || jobTitle.trim(),
        company: result.job_context?.company || result.target?.company || company.trim(),
        description: result.job_context?.description || desc,
        url: result.job_context?.jobUrl || normalizedUrl || undefined
      });
      setFitAssessment(result.fit_assessment ?? null);
      setTarget(result.target);
      setAgentTrace(result.agent_trace || []);
      setJobSource(result.job_resolution?.source || null);
      setContextInsights(result.context_insights ?? null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to generate ATS CV.');
    } finally {
      setLoading(false);
    }
  };

  const keywordsUsed = tailored?.keywords_used;
  const targetRole = target?.jobTitle || jobTitle;
  const targetCompany = target?.company || company;

  const exportSinglePagePdf = () => {
    if (!tailored) return;
    const activePreset = ATS_CV_PRESETS.find((p) => p.id === activePresetId);
    void downloadAtsCvPdf(tailored, activePreset?.fileBase, {
      targetRole,
      targetCompany,
      keywords: keywordsUsed
    }).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'PDF export failed.');
    });
  };

  const companyDisplay = targetCompany;
  const pdfCv = useMemo(
    () => (tailored ? compactTailoredCvForPdf(tailored, { keywords: keywordsUsed }) : null),
    [tailored, keywordsUsed]
  );
  const pdfFilename = useMemo(
    () => (pdfCv ? buildCvPdfFilename(pdfCv, { targetRole, targetCompany }) : null),
    [pdfCv, targetRole, targetCompany]
  );

  const [pdfPageCount, setPdfPageCount] = useState<number | null>(null);
  useEffect(() => {
    setPdfPageCount(null);
    if (!pdfCv) return;
    let cancelled = false;
    buildAtsCvPdfDocument(pdfCv, { keywords: keywordsUsed })
      .then(({ pageCount }) => {
        if (!cancelled) setPdfPageCount(pageCount);
      })
      .catch(() => {
        if (!cancelled) setPdfPageCount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [pdfCv, keywordsUsed]);

  return (
    <div className="min-h-screen bg-[#050505] text-white/90 px-4 sm:px-6 py-10 lg:py-14">
      <div className="max-w-7xl mx-auto space-y-8">
        <header className="space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-green-500/10 border border-green-500/20 text-[10px] font-black uppercase tracking-[0.2em] text-green-400">
            <Target size={12} /> Impact ATS Resume · Max 2 Pages
          </div>
          <h1 className="text-3xl lg:text-4xl font-black tracking-tight text-white">
            Tailored ATS resume
          </h1>
          <p className="text-white/50 max-w-2xl text-sm leading-relaxed">
            Paste a <span className="text-white/70">job URL</span> (LinkedIn or any public posting) or the description.
            Scout + Strategist agents analyze the role; your master CV, 12+ real projects, operational metrics, and pgvector memory produce a balanced 1-to-2 page resume in{' '}
            <span className="text-white/70">professional English</span>.
          </p>
        </header>

        <section className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.04] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-400">
                Ready-to-Send 2026 Market CVs · 4 Core Tracks (Max 2 Pages)
              </p>
              <p className="text-xs text-white/60 mt-1">
                Instant, quota-free ATS resumes curated from your October 2026 metrics and stack. Click a track to preview or download its A4 PDF.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void downloadAllPresetsPdf()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-500 text-black font-black uppercase text-[11px] tracking-wider hover:bg-emerald-400 transition-all shrink-0"
            >
              <Download size={14} /> Download All 4 PDFs
            </button>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {ATS_CV_PRESETS.map((preset) => {
              const isSelected = activePresetId === preset.id;
              return (
                <div
                  key={preset.id}
                  className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 transition-all ${
                    isSelected
                      ? 'border-emerald-400 bg-emerald-500/15 shadow-lg shadow-emerald-950/40'
                      : 'border-white/10 bg-black/40 hover:border-white/25'
                  }`}
                >
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold text-white leading-snug">{preset.shortLabel}</p>
                    <p className="text-[11px] text-white/55 leading-relaxed">
                      {preset.targetRoles.slice(0, 3).join(' · ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => loadPreset(preset)}
                      className="flex-1 py-1.5 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white transition-all"
                    >
                      {isSelected ? 'Previewing' : 'Preview CV'}
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadPresetPdf(preset)}
                      title={`Download ${preset.fileBase}.pdf`}
                      className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-500/30 text-[11px] font-semibold text-emerald-300 transition-all"
                    >
                      <Download size={12} /> PDF
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <div className="grid lg:grid-cols-[minmax(0,380px)_1fr] gap-8 items-start">
          <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.02] p-6 lg:sticky lg:top-6">
            <label className="text-[10px] font-black uppercase tracking-widest text-white/40">Job posting URL</label>
            <input
              value={jobUrl}
              onChange={(e) => setJobUrl(e.target.value)}
              className="w-full rounded-xl bg-black/40 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-white/30 focus:border-green-500/50 outline-none"
              placeholder="https://www.linkedin.com/jobs/view/… or any careers page"
            />
            <label className="text-[10px] font-black uppercase tracking-widest text-white/40">Job title (optional)</label>
            <input
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              className="w-full rounded-xl bg-black/40 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-white/30 focus:border-green-500/50 outline-none"
              placeholder="e.g. Senior Full Stack Engineer"
            />
            <label className="text-[10px] font-black uppercase tracking-widest text-white/40">Company (optional)</label>
            <input
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              className="w-full rounded-xl bg-black/40 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-white/30 focus:border-green-500/50 outline-none"
              placeholder="e.g. Acme Corp"
            />
            <label className="text-[10px] font-black uppercase tracking-widest text-white/40">
              Job description {jobUrl.trim() ? '(optional if URL works)' : ''}
            </label>
            <textarea
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              rows={12}
              className="w-full rounded-xl bg-black/40 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-white/30 focus:border-green-500/50 outline-none resize-y min-h-[180px] font-mono text-[12px] leading-relaxed"
              placeholder="Requirements, responsibilities, stack..."
            />
            {error && <p className="text-amber-400 text-xs">{error}</p>}
            <button
              type="button"
              onClick={handleGenerate}
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-4 rounded-full bg-green-500 text-black font-black uppercase text-xs tracking-widest hover:bg-green-400 disabled:opacity-50 transition-all"
            >
              {loading ? <Loader2 className="animate-spin" size={18} /> : <Sparkles size={18} />}
              {loading ? 'Fetching job & tailoring…' : 'Generate Impact ATS CV'}
            </button>
            <label className="flex items-center gap-2.5 text-xs text-white/70 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={wantCoverLetter}
                onChange={(e) => setWantCoverLetter(e.target.checked)}
                className="h-4 w-4 accent-green-500"
              />
              Also write a cover letter
            </label>
            <TeachMotivationPanel />
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-[#fafafa] text-slate-900 shadow-xl min-h-[520px] overflow-hidden">
            {!tailored && !loading && (
              <div className="h-full min-h-[420px] flex flex-col items-center justify-center text-slate-400 gap-3 p-8">
                <FileText size={40} className="opacity-30" />
                <p className="text-sm text-center max-w-sm">Your ATS resume preview will appear here after generation.</p>
              </div>
            )}
            {loading && (
              <div className="min-h-[420px] flex flex-col items-center justify-center text-slate-500 text-sm animate-pulse p-8 gap-2">
                <span>Resolving job, running Scout + Strategist, building CV…</span>
                <span className="text-[10px] text-slate-400">Usually 30–90 seconds</span>
              </div>
            )}
            {tailored && !loading && (
              <div className="flex flex-col">
                {fitAssessment && (
                  <section className="border-b border-slate-200 bg-white px-6 sm:px-10 py-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <ChanceRing
                        percent={fitAssessment.match_score}
                        label={fitAssessment.label_en || 'Keyword overlap'}
                        keywordOverlapOnly={fitAssessment.keyword_overlap_only}
                      />
                      {companyDisplay && (
                        <div className="text-right text-xs text-slate-500">
                          <TrendingUp size={14} className="inline text-sky-600 mb-1" />
                          <div className="font-semibold text-slate-800">{companyDisplay}</div>
                          {target?.jobTitle && <div className="text-slate-500">{target.jobTitle}</div>}
                        </div>
                      )}
                    </div>
                    {fitAssessment.chance_rationale && (
                      <p className="text-sm text-slate-600 leading-relaxed mt-4 max-w-3xl">
                        {cleanAtsCopy(fitAssessment.chance_rationale)}
                      </p>
                    )}
                    {fitAssessment.breakdown && (
                      <div className="flex flex-wrap gap-2 mt-3 text-[10px] text-slate-600">
                        <span className="rounded-md bg-slate-100 px-2 py-1">
                          Title alignment: {fitAssessment.breakdown.titleScore}/35
                        </span>
                        <span className="rounded-md bg-slate-100 px-2 py-1">
                          Skills overlap: {fitAssessment.breakdown.skillsScore}/45
                        </span>
                        <span className="rounded-md bg-slate-100 px-2 py-1">
                          Domain fit: {fitAssessment.breakdown.domainScore}/20
                        </span>
                      </div>
                    )}
                    <div className="grid sm:grid-cols-2 gap-4 mt-4 text-xs">
                      <div className="rounded-lg bg-emerald-50/80 border border-emerald-100 p-3">
                        <p className="font-bold text-emerald-800 uppercase tracking-wider mb-1.5">Strengths</p>
                        <p className="text-slate-700 leading-relaxed">
                          {(fitAssessment.matched_skills || []).slice(0, 8).join(', ') || '—'}
                        </p>
                      </div>
                      <div className="rounded-lg bg-amber-50/80 border border-amber-100 p-3">
                        <p className="font-bold text-amber-900 uppercase tracking-wider mb-1.5">Gaps</p>
                        <p className="text-slate-700 leading-relaxed">
                          {(fitAssessment.skills_gaps || []).slice(0, 6).join(', ') || 'No critical gaps flagged'}
                        </p>
                      </div>
                    </div>
                    {jobSource && (
                      <p className="text-[10px] text-slate-500 mt-2">
                        Job data source: <span className="font-mono text-slate-600">{jobSource}</span>
                      </p>
                    )}
                    {contextInsights && (
                      <div className="mt-4 rounded-lg border border-sky-100 bg-gradient-to-br from-sky-50/90 to-white p-4">
                        <div className="flex items-center gap-2 mb-3">
                          <Database size={14} className="text-sky-700" />
                          <p className="text-[10px] font-bold uppercase tracking-wider text-sky-900">
                            Profile context (CV + vector memory)
                          </p>
                        </div>
                        <ul className="text-[10px] text-slate-600 space-y-1 mb-3">
                          {contextInsights.data_sources.map((src, i) => (
                            <li key={i} className="flex gap-2">
                              <span className="text-sky-600 shrink-0">•</span>
                              <span>{src}</span>
                            </li>
                          ))}
                        </ul>
                        {contextInsights.metric_highlights.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mb-3">
                            {contextInsights.metric_highlights.map((m, i) => (
                              <span
                                key={i}
                                className="text-[10px] px-2 py-0.5 rounded-full bg-white border border-sky-100 text-slate-700"
                              >
                                {m}
                              </span>
                            ))}
                          </div>
                        )}
                        {contextInsights.ranked_projects.length > 0 && (
                          <div className="mb-3">
                            <p className="text-[10px] font-semibold text-slate-700 mb-1.5">
                              Projects ranked for this job
                            </p>
                            <ul className="space-y-2">
                              {contextInsights.ranked_projects.slice(0, 6).map((p, i) => (
                                <li
                                  key={i}
                                  className="text-[11px] rounded-md bg-white/80 border border-slate-100 px-2.5 py-2"
                                >
                                  <div className="flex flex-wrap justify-between gap-1">
                                    <span className="font-semibold text-slate-800">{p.title}</span>
                                    <span className="text-[10px] text-sky-700 font-mono">
                                      relevance {p.relevance_score}
                                    </span>
                                  </div>
                                  {p.company && <p className="text-slate-500 text-[10px]">{p.company}</p>}
                                  {p.tech?.length > 0 && (
                                    <p className="text-slate-600 text-[10px] mt-1 leading-snug">
                                      {p.tech.join(' · ')}
                                    </p>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {contextInsights.memory_hits.length > 0 ? (
                          <div>
                            <p className="text-[10px] font-semibold text-slate-700 mb-1.5">
                              Vector memory hits ({contextInsights.vector_memory_count})
                            </p>
                            <ul className="space-y-2 max-h-40 overflow-y-auto pr-1">
                              {contextInsights.memory_hits.slice(0, 5).map((hit, i) => (
                                <li
                                  key={i}
                                  className="text-[10px] text-slate-600 border-l-2 border-sky-200 pl-2 leading-snug"
                                >
                                  <span className="font-mono text-sky-800">{hit.similarity_percent}%</span>
                                  <span className="text-slate-400"> · {hit.source}</span>
                                  <p className="text-slate-700 mt-0.5">
                                    {hit.snippet}
                                    {hit.snippet.length >= 238 ? '…' : ''}
                                  </p>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : (
                          <p className="text-[10px] text-slate-500 leading-snug">
                            No strong vector matches yet. Tailoring uses your master CV and knowledge base. Add notes via
                            Teach / profile ingest to enrich pgvector memory.
                          </p>
                        )}
                      </div>
                    )}
                    {agentTrace.length > 0 && (
                      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/80 p-3">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-2">Agent trace</p>
                        <ul className="space-y-1.5 text-[11px] text-slate-700">
                          {agentTrace.map((line, i) => (
                            <li key={i}>
                              <span className="font-semibold text-slate-800">{line.agent}</span>
                              <span className="text-slate-400"> · {line.tool}</span>
                              <span className="block text-slate-600 leading-snug">{cleanAtsCopy(line.one_line)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <p className="text-[10px] text-slate-400 mt-3 leading-snug">
                      {fitAssessment.disclaimer_en ||
                        'Estimate based on your profile and the job description. Not a guarantee of interview or offer.'}
                    </p>
                  </section>
                )}

                <div className="bg-slate-100/90 border-t border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-slate-200 bg-white">
                    <div className="text-xs text-slate-600 space-y-1">
                      <p>Preview matches the PDF layout (A4, left-aligned, ATS-friendly).</p>
                      {pdfFilename && (
                        <p>
                          {pdfPageCount !== null && (
                            <span className={pdfPageCount > 2 ? 'font-semibold text-amber-700' : 'text-slate-700'}>
                              {pdfPageCount} {pdfPageCount === 1 ? 'page' : 'pages'} ·{' '}
                            </span>
                          )}
                          <span className="font-mono text-slate-800">{pdfFilename}</span>
                        </p>
                      )}
                      {pdfPageCount !== null && pdfPageCount > 2 && (
                        <p className="text-amber-700">
                          Over the 2-page target: regenerate or trim the job description focus before sending.
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={exportSinglePagePdf}
                      className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-slate-900 text-white font-semibold text-sm hover:bg-slate-800 shrink-0"
                    >
                      <Download size={16} /> Download PDF
                    </button>
                  </div>
                  {pdfCv && (
                    <AtsCvDocument
                      cv={pdfCv}
                      id="ats-cv-document"
                      className="shadow-sm ring-1 ring-slate-200/80"
                    />
                  )}
                  {(tailored.fit_notes || (tailored.keywords_used && tailored.keywords_used.length > 0)) && (
                    <div className="px-6 py-4 bg-white border-t border-slate-200 text-[11px] text-slate-600 space-y-3 max-w-[210mm] mx-auto">
                      {tailored.fit_notes && (
                        <p>
                          <span className="font-semibold text-slate-700">Tailoring notes: </span>
                          {cleanAtsCopy(tailored.fit_notes)}
                        </p>
                      )}
                      {tailored.keywords_used && tailored.keywords_used.length > 0 && (
                        <p>
                          <span className="font-semibold text-slate-700">ATS keywords: </span>
                          {tailored.keywords_used.map(cleanAtsCopy).join(', ')}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {wantCoverLetter && tailored && coverJob?.title && coverJob.company && coverJob.description.length >= 10 && (
          <CoverLetterPanel
            job={coverJob}
            tailoredCv={tailored}
            personalInfo={tailored.personal_info}
            scoutNotes={agentTrace.map((line) => line.one_line).join('\n')}
          />
        )}
      </div>
    </div>
  );
}
