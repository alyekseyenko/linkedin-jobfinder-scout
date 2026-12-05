import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Copy, Download, Loader2, PenLine, RefreshCw, ThumbsUp } from 'lucide-react';
import {
  mcpService,
  type CoverLetterBrief,
  type CoverLetterCoverage,
  type CoverLetterFact,
  type CoverLetterIssue,
  type CoverLetterLanguage,
  type GeneratedCoverLetter
} from '../lib/mcp-service';
import { downloadCoverLetterPdf } from '../lib/cover-letter-pdf';
import type { AtsPdfCv } from '../lib/ats-pdf-export';

type JobInfo = { title: string; company: string; description: string; url?: string };
type Tab = 'full' | 'short';

const BRIEF_LABELS: Array<{ key: keyof CoverLetterBrief; label: string; hint: string }> = [
  { key: 'attraction', label: 'What attracts me to this company', hint: 'Product, market, scale, culture or technical challenge. Be specific.' },
  { key: 'method_fit', label: 'Where my method applies to their context', hint: 'Which of your proofs map to their problems.' },
  { key: 'first_90_days', label: 'What I would do in the first 90 days', hint: 'Concrete actions tied to the responsibilities.' }
];

const EMPTY_BRIEF: CoverLetterBrief = { attraction: '', method_fit: '', first_90_days: '' };

const TAB_LABELS: Record<Tab, string> = { full: 'Full letter', short: 'Short (ATS box)' };

const STATUS_STYLE: Record<CoverLetterCoverage['status'], string> = {
  proof: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  cv: 'bg-violet-50 text-violet-800 border-violet-200',
  gap: 'bg-sky-50 text-sky-800 border-sky-200',
  uncovered: 'bg-slate-100 text-slate-500 border-slate-200'
};

function humanId(id: string) {
  return id.replace(/_/g, ' ');
}

function currentView(result: GeneratedCoverLetter, tab: Tab) {
  const version = result.versions?.[tab];
  if (version) return version;
  return {
    letter: result.letter,
    text: result.text,
    word_count: result.word_count,
    word_range: undefined as [number, number] | undefined,
    issues: result.issues ?? result.warnings.map((message): CoverLetterIssue => ({ rule: 'legacy', severity: 'soft', message })),
    warnings: result.warnings
  };
}

function IssueList({ issues, tone, title }: { issues: CoverLetterIssue[]; tone: 'hard' | 'soft'; title: string }) {
  if (!issues.length) return null;
  const style = tone === 'hard' ? 'bg-red-50 border-red-200 text-red-900' : 'bg-amber-50 border-amber-200 text-amber-900';
  return (
    <div className={`rounded-lg border px-3 py-2 text-[11px] ${style}`}>
      <p className="font-semibold mb-1">{title}</p>
      <ul className="list-disc pl-4 space-y-0.5">
        {issues.map((issue, i) => (
          <li key={`${issue.rule}-${i}`}>{issue.message}</li>
        ))}
      </ul>
    </div>
  );
}

function CoverageList({ coverage }: { coverage: CoverLetterCoverage[] }) {
  if (!coverage.length) return null;
  return (
    <details className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700" open>
      <summary className="cursor-pointer font-semibold text-slate-800">What the job asks and how the letter answers</summary>
      <ul className="mt-2 space-y-1.5">
        {coverage.map((c, i) => (
          <li key={i} className="flex items-start justify-between gap-3">
            <span>
              <span className="uppercase text-[9px] font-bold tracking-wider text-slate-400 mr-1.5">{c.importance}</span>
              {c.requirement}
            </span>
            <span className={`shrink-0 px-2 py-0.5 rounded-full border ${STATUS_STYLE[c.status]}`}>
              {c.status === 'proof'
                ? c.proof_ids.map(humanId).join(', ')
                : c.status === 'cv'
                  ? `CV: ${(c.cv_skills ?? []).join(', ')}`
                  : c.status === 'gap'
                  ? `gap: ${humanId(c.gap_id || '')}`
                  : 'not covered'}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function CoverLetterPanel({
  job,
  tailoredCv,
  personalInfo,
  scoutNotes
}: {
  job: JobInfo;
  tailoredCv: unknown;
  personalInfo: AtsPdfCv['personal_info'];
  scoutNotes?: string;
}) {
  const [brief, setBrief] = useState<CoverLetterBrief>(EMPTY_BRIEF);
  const [gaps, setGaps] = useState<string[]>([]);
  const [briefLoading, setBriefLoading] = useState(false);
  const [result, setResult] = useState<GeneratedCoverLetter | null>(null);
  const [tab, setTab] = useState<Tab>('full');
  const [language, setLanguage] = useState<CoverLetterLanguage>('en');
  const [hiringManager, setHiringManager] = useState('');
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [approved, setApproved] = useState<Partial<Record<Tab, boolean>>>({});

  const jobPayload = {
    jobTitle: job.title,
    company: job.company,
    jobDescription: job.description,
    jobUrl: job.url || undefined
  };

  const draftBrief = useCallback(async () => {
    setBriefLoading(true);
    setError(null);
    try {
      const res = await mcpService.draftCoverLetterBrief({ ...jobPayload, scoutNotes });
      setBrief(res.brief);
      setGaps(res.gaps || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not draft the company brief.');
    } finally {
      setBriefLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.title, job.company, job.description, scoutNotes]);

  useEffect(() => {
    setResult(null);
    setApproved({});
    setBrief(EMPTY_BRIEF);
    void draftBrief();
  }, [draftBrief]);

  const missing = BRIEF_LABELS.filter(({ key }) => !brief[key].trim());

  const writeLetter = async () => {
    if (missing.length) {
      setError(`Fill in: ${missing.map((m) => m.label).join(', ')}.`);
      return;
    }
    setWriting(true);
    setError(null);
    setApproved({});
    try {
      const res = await mcpService.generateCoverLetter({
        ...jobPayload,
        brief,
        tailoredCv,
        length: 'both',
        language,
        hiringManager: hiringManager.trim() || undefined
      });
      setResult(res);
      setTab(res.versions?.full ? 'full' : 'short');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Cover letter generation failed.');
    } finally {
      setWriting(false);
    }
  };

  const view = result ? currentView(result, tab) : null;
  const hardIssues = view?.issues.filter((i) => i.severity === 'hard') ?? [];
  const softIssues = view?.issues.filter((i) => i.severity !== 'hard') ?? [];
  const tabs = (['full', 'short'] as Tab[]).filter((t) => result?.versions?.[t]);

  const copyLetter = async () => {
    if (!view) return;
    await navigator.clipboard.writeText(view.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const approveLetter = async () => {
    if (!view) return;
    if (hardIssues.length && !window.confirm('This version still has must-fix issues. Save it as a reference anyway?')) return;
    try {
      const res = await mcpService.approveCoverLetter({ jobTitle: job.title, company: job.company, text: view.text });
      setApproved((a) => ({ ...a, [tab]: res.success }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the approved letter.');
    }
  };

  const downloadPdf = () => {
    if (!view) return;
    void downloadCoverLetterPdf({
      letter: view.letter,
      personalInfo,
      targetRole: job.title,
      targetCompany: job.company
    }).catch((e: unknown) => setError(e instanceof Error ? e.message : 'PDF export failed.'));
  };

  return (
    <section className="rounded-xl border border-slate-200/80 bg-[#fafafa] text-slate-900 shadow-xl overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 bg-white flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <PenLine size={16} /> Cover letter for {job.title} at {job.company}
          </h2>
          <p className="text-xs text-slate-500">
            Step 1: review why this company. Step 2: write the letter from your motivation context and CV.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void draftBrief()}
          disabled={briefLoading}
          className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 disabled:opacity-50"
        >
          <RefreshCw size={13} className={briefLoading ? 'animate-spin' : ''} /> Redraft brief
        </button>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,420px)_1fr] gap-0">
        <div className="p-6 space-y-4 border-b lg:border-b-0 lg:border-r border-slate-200">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-700">
            Suggested, edit before writing
          </p>
          {BRIEF_LABELS.map(({ key, label, hint }) => (
            <label key={key} className="block space-y-1">
              <span className="text-xs font-semibold text-slate-800">{label}</span>
              <textarea
                value={brief[key]}
                onChange={(e) => setBrief((b) => ({ ...b, [key]: e.target.value }))}
                rows={4}
                placeholder={briefLoading ? 'Drafting from the job description…' : hint}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 outline-none resize-y"
              />
            </label>
          ))}
          {gaps.length > 0 && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
              <p className="font-semibold mb-1">The posting does not say this, add it yourself:</p>
              <ul className="list-disc pl-4 space-y-0.5">
                {gaps.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-800">Language</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as CoverLetterLanguage)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 outline-none"
              >
                <option value="en">English</option>
                <option value="pt-PT">Português (PT)</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-800">Hiring manager (optional)</span>
              <input
                value={hiringManager}
                onChange={(e) => setHiringManager(e.target.value)}
                placeholder="e.g. Ana Silva"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 outline-none"
              />
            </label>
          </div>
          {error && <p className="text-xs text-red-600">{error}</p>}
          <button
            type="button"
            onClick={() => void writeLetter()}
            disabled={writing || briefLoading}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-full bg-slate-900 text-white font-bold text-xs uppercase tracking-widest hover:bg-slate-800 disabled:opacity-50"
          >
            {writing ? <Loader2 size={16} className="animate-spin" /> : <PenLine size={16} />}
            {writing ? 'Writing and checking…' : result ? 'Rewrite' : 'Write cover letter'}
          </button>
          <p className="text-[11px] text-slate-500">Writes a full letter and a short version for ATS text boxes in one go.</p>
        </div>

        <div className="p-6">
          {!result && !writing && (
            <p className="text-sm text-slate-400">The letter appears here after you confirm the brief.</p>
          )}
          {writing && (
            <p className="text-sm text-slate-500 animate-pulse">
              Reading the job, mapping requirements to your proofs, writing, then checking facts, numbers and tone…
            </p>
          )}
          {result && view && (
            <div className="space-y-4">
              {tabs.length > 1 && (
                <div className="flex gap-1 rounded-lg bg-slate-200/70 p-1 w-fit" role="tablist">
                  {tabs.map((t) => (
                    <button
                      key={t}
                      type="button"
                      role="tab"
                      aria-selected={tab === t}
                      onClick={() => {
                        setTab(t);
                        setCopied(false);
                      }}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                        tab === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {TAB_LABELS[t]}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                <span className="px-2 py-0.5 rounded-full bg-slate-200 font-semibold">
                  {view.word_count} words
                  {view.word_range ? ` (target ${view.word_range[0]} to ${view.word_range[1]})` : ''}
                </span>
                {result.positioning_profile && (
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200">
                    {humanId(result.positioning_profile)}
                  </span>
                )}
                {result.proofs_used.map((p) => (
                  <span key={p.id} className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                    {p.theme}
                  </span>
                ))}
              </div>
              {result.title_check?.status === 'gap' && (
                <p className="text-[11px] text-sky-800 bg-sky-50 border border-sky-200 rounded-lg px-3 py-2">
                  {result.title_check.title_gap
                    ? `You have not held a ${result.title_check.family} title, so the letter uses your approved gap framing.`
                    : `The job asks for ${result.title_check.min_years}+ years and your CV shows about ${result.title_check.candidate_years}, so the letter never claims more.`}
                </p>
              )}
              <IssueList issues={hardIssues} tone="hard" title="Must fix before sending (facts and relevance):" />
              <IssueList issues={softIssues} tone="soft" title="Style notes:" />
              <CoverageList coverage={result.coverage ?? []} />
              <article className="bg-white rounded-lg ring-1 ring-slate-200 px-8 py-7 text-[14px] leading-relaxed space-y-3 max-w-[210mm]">
                <p>{view.letter.greeting}</p>
                {view.letter.paragraphs.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
                <p className="pt-2">
                  {view.letter.closing}
                  <br />
                  <span className="font-semibold">{view.letter.signature}</span>
                </p>
              </article>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyLetter()}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold hover:bg-slate-50"
                >
                  <Copy size={14} /> {copied ? 'Copied' : tab === 'short' ? 'Copy short text' : 'Copy text'}
                </button>
                <button
                  type="button"
                  onClick={downloadPdf}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800"
                >
                  <Download size={14} /> Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => void approveLetter()}
                  disabled={approved[tab]}
                  title="Saves this letter as a tone reference for future letters"
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 text-sm font-semibold hover:bg-emerald-100 disabled:opacity-60"
                >
                  {approved[tab] ? <CheckCircle2 size={14} /> : <ThumbsUp size={14} />}
                  {approved[tab] ? 'Saved as reference' : 'Approve as reference'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function TeachMotivationPanel() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [summary, setSummary] = useState<{ summary: string; changes: string[] } | null>(null);
  const [unverified, setUnverified] = useState<CoverLetterFact[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    mcpService
      .getCoverLetterContext()
      .then((res) => setUnverified(res.unverified))
      .catch(() => setUnverified([]));
  }, [open]);

  const learn = async () => {
    if (text.trim().length < 5) return;
    setSaving(true);
    setError(null);
    try {
      const res = await mcpService.learnCoverLetterContext(text.trim());
      setSummary({ summary: res.summary, changes: res.changes });
      setUnverified(res.unverified);
      setText('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the motivation context.');
    } finally {
      setSaving(false);
    }
  };

  const confirmFact = async (id: string) => {
    try {
      const { context } = await mcpService.getCoverLetterContext();
      context.current_situation.facts = context.current_situation.facts.map((f) =>
        f.id === id ? { ...f, verified: true, source: 'confirmed in ATS' } : f
      );
      const res = await mcpService.saveCoverLetterContext(context);
      setUnverified(res.unverified);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not confirm the fact.');
    }
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.02]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between px-6 py-4 text-left"
      >
        <span className="text-[10px] font-black uppercase tracking-widest text-white/60">Teach my motivation</span>
        <span className="text-white/40 text-xs">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <div className="px-6 pb-6 space-y-3">
          <p className="text-[11px] text-white/50 leading-relaxed">
            Write anything about your motivation, stories or goals, in Portuguese or English. It is merged into your cover
            letter context. Negative reasons stay private and never appear in a letter. Numbers stay unverified unless you
            write that you confirm them.
          </p>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            className="w-full rounded-xl bg-black/40 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-white/30 focus:border-green-500/50 outline-none resize-y"
            placeholder="e.g. Confirmo: lidero 4 pessoas diretamente. Quero trabalhar em produtos B2B com mais escala…"
          />
          <button
            type="button"
            onClick={() => void learn()}
            disabled={saving || text.trim().length < 5}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-full border border-green-500/40 text-green-400 font-black uppercase text-[10px] tracking-widest hover:bg-green-500/10 disabled:opacity-40"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : null}
            {saving ? 'Updating context…' : 'Save to my context'}
          </button>
          {error && <p className="text-amber-400 text-xs">{error}</p>}
          {summary && (
            <div className="text-[11px] text-white/70 space-y-1">
              {summary.summary && <p>{summary.summary}</p>}
              <p className="text-white/40">{summary.changes.join(' · ') || 'No changes.'}</p>
            </div>
          )}
          {unverified.length > 0 && (
            <div className="space-y-2">
              <p className="text-[10px] font-black uppercase tracking-widest text-amber-400/80">To confirm</p>
              {unverified.map((f) => (
                <div key={f.id} className="flex items-start justify-between gap-3 text-[11px] text-white/70">
                  <span>{f.text}</span>
                  <button
                    type="button"
                    onClick={() => void confirmFact(f.id)}
                    className="shrink-0 px-2 py-0.5 rounded border border-white/20 hover:border-green-500/50 hover:text-green-400"
                  >
                    Confirm
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
