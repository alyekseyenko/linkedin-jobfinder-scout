import { useCallback, useEffect, useMemo, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  RefreshCcw,
  Database,
  Zap,
  ShieldAlert,
  Briefcase,
  Sparkles,
} from 'lucide-react'
import SearchConfig, { type SearchConfig as SearchConfigType } from './SearchConfig'
import JobCard from './JobCard'
import { EditorialHeader } from './ui/design-system/EditorialHeader'
import { mcpService, type Job } from '../lib/mcp-service'

function deduplicateJobs<T extends { id?: unknown; linkedin_id?: unknown; title?: string; company?: string }>(
  jobsList: T[]
): T[] {
  if (!Array.isArray(jobsList)) return []
  const seenIds = new Set<string>()
  const seenFp = new Set<string>()
  const out: T[] = []
  for (const job of jobsList) {
    if (!job) continue
    const id = (job.linkedin_id || job.id)?.toString().trim()
    const fp = `${(job.title || '').toLowerCase().replace(/[^a-z0-9]/g, '')}___${(job.company || '').toLowerCase().replace(/[^a-z0-9]/g, '')}`
    if (id && seenIds.has(id)) continue
    if (fp.length > 5 && seenFp.has(fp)) continue
    if (id) seenIds.add(id)
    if (fp.length > 5) seenFp.add(fp)
    out.push(job)
  }
  return out
}

/** Alinhado com backend MIN_MATCH_SCORE (default 85). */
const MIN_MATCH_SCORE = 85

const DEFAULT_CONFIG: SearchConfigType = {
  keywords: 'AI Systems & Automation Engineer',
  location: 'Portugal',
  experience: ['Senior'],
  skills: [],
  jobType: ['Full-time'],
  remote: true,
  workMode: 'remote',
  maxPages: 1,
  resultsLimit: 10,
  maxDays: 15,
}

function loadSavedConfig(): SearchConfigType {
  try {
    const raw = localStorage.getItem('skillhunter_config')
    if (!raw) return DEFAULT_CONFIG
    const parsed = JSON.parse(raw) as SearchConfigType
    return { ...DEFAULT_CONFIG, ...parsed }
  } catch {
    return DEFAULT_CONFIG
  }
}

const MATCH_PRESETS = [0, 60, 70, 75, 80, 85, 90, 95] as const

function loadMinMatchPercent(): number {
  try {
    const raw = localStorage.getItem('skillhunter_min_match')
    if (raw == null) return 0
    const n = parseInt(raw, 10)
    if (!Number.isFinite(n)) return 0
    return Math.min(100, Math.max(0, n))
  } catch {
    return 0
  }
}

export default function Dashboard() {
  const [searchConfig, setSearchConfig] = useState<SearchConfigType>(loadSavedConfig)
  const [liveJobs, setLiveJobs] = useState<Job[]>([])
  const [dbJobs, setDbJobs] = useState<Job[]>([])
  const [jobTab, setJobTab] = useState<'live' | 'db'>('db')
  const [loading, setLoading] = useState(false)
  const [searchMessage, setSearchMessage] = useState('A ligar ao motor de vagas…')
  const [minMatchPercent, setMinMatchPercent] = useState(loadMinMatchPercent)
  const [lastSearchHint, setLastSearchHint] = useState<string | null>(null)
  const [skills, setSkills] = useState<string[]>([])
  const [linkedInOk, setLinkedInOk] = useState<boolean | null>(null)
  const [linkedInDetail, setLinkedInDetail] = useState<{ method?: string | null; engineReady?: boolean }>({})
  const [showAuthError, setShowAuthError] = useState(false)
  const [autopilotOn, setAutopilotOn] = useState(false)
  const [autopilotLoading, setAutopilotLoading] = useState(false)
  const [autopilotStats, setAutopilotStats] = useState<{
    todayCount: number
    dailyLimit: number
    lastRunAt: string | null
    nextRunAt: string | null
    totalJobsFound: number
    minMatchScore: number
  } | null>(null)

  useEffect(() => {
    localStorage.setItem('skillhunter_config', JSON.stringify(searchConfig))
  }, [searchConfig])

  useEffect(() => {
    localStorage.setItem('skillhunter_min_match', String(minMatchPercent))
  }, [minMatchPercent])

  const fetchDbJobs = useCallback(async () => {
    try {
      const all = await mcpService.fetchCRMJobs()
      const discovered = deduplicateJobs(
        all
          .filter(
            (j) =>
              j.status === 'discovered' ||
              j.status === 'scanned' ||
              !j.status
          )
          .sort((a, b) => {
            const ta = new Date(a.updated_at || 0).getTime()
            const tb = new Date(b.updated_at || 0).getTime()
            return tb - ta
          })
      )
      setDbJobs(discovered)
    } catch (e) {
      console.error('[Radar] DB jobs:', e)
    }
  }, [])

  const loadProfile = useCallback(async () => {
    try {
      const kb = await mcpService.getExpertProfile()
      if (kb.skills?.length) setSkills(kb.skills)
      const niche = kb.identity?.industryNiche || kb.identity?.title
      if (niche && (!searchConfig.keywords || searchConfig.keywords === DEFAULT_CONFIG.keywords)) {
        setSearchConfig((prev) => ({ ...prev, keywords: niche }))
      }
      if (kb.skills?.length) {
        setSearchConfig((prev) => ({
          ...prev,
          skills: [...new Set([...(prev.skills || []), ...kb.skills])],
        }))
      }
    } catch {
      /* optional */
    }
  }, [searchConfig.keywords])

  const refreshStatus = useCallback(async () => {
    try {
      const auth = await mcpService.getLinkedInAuthStatus()
      setLinkedInOk(auth.connected)
      setLinkedInDetail({ method: auth.method, engineReady: auth.engineReady })
    } catch {
      setLinkedInOk(false)
    }
    try {
      const s = await mcpService.getAutopilotStatus()
      setAutopilotOn(!!s.enabled)
      setAutopilotStats({
        todayCount: s.todayCount,
        dailyLimit: s.dailyLimit,
        lastRunAt: s.lastRunAt,
        nextRunAt: s.nextRunAt,
        totalJobsFound: s.totalJobsFound,
        minMatchScore: s.minMatchScore ?? MIN_MATCH_SCORE,
      })
    } catch {
      /* optional */
    }
  }, [])

  useEffect(() => {
    loadProfile()
    fetchDbJobs()
    refreshStatus()
    const poll = setInterval(() => {
      fetchDbJobs()
      refreshStatus()
    }, 60_000)
    return () => clearInterval(poll)
  }, [fetchDbJobs, loadProfile, refreshStatus])

  const handleSearch = async (config: SearchConfigType) => {
    setLoading(true)
    setShowAuthError(false)
    setSearchMessage('Pesquisa LinkedIn + scoring CV…')
    try {
      const finalConfig = { ...config }
      if (!finalConfig.keywords.trim() && finalConfig.skills.length > 0) {
        finalConfig.keywords = finalConfig.skills.slice(0, 3).join(' ')
      }
      setSearchConfig(finalConfig)
      const { jobs: data, meta } = await mcpService.searchJobsWithMeta({
        ...finalConfig,
        minMatchScore: minMatchPercent
      })
      const ranked = deduplicateJobs(data).sort(
        (a, b) => (b.matchScore || b.match_score || 0) - (a.matchScore || a.match_score || 0)
      )
      setLiveJobs(ranked)
      setJobTab('live')

      const threshold = minMatchPercent
      const passing = ranked.filter(
        (j) => (j.matchScore || j.match_score || 0) >= threshold
      ).length

      if (ranked.length > 0 && passing === 0 && threshold > 0) {
        setMinMatchPercent(0)
        const top = ranked[0]
        const topScore = top.matchScore || top.match_score || 0
        setLastSearchHint(
          `Encontrámos ${ranked.length} vagas (melhor match ~${topScore}%). Nenhuma ≥${threshold}% — filtro em «Todas» para veres a lista.`
        )
      } else if (meta) {
        const min = meta.minMatchScore ?? threshold
        if (meta.scanned === 0) {
          setLastSearchHint(
            'LinkedIn não devolveu vagas (rate limit ou zero resultados). Tenta noutra hora ou vê Guardadas.'
          )
        } else if (meta.qualified > 0) {
          setLastSearchHint(
            `${meta.qualified} vaga(s) ≥${min}% · ${meta.scanned} analisadas. ${ranked.length} visíveis na lista.`
          )
        } else {
          setLastSearchHint(
            `${meta.scanned} vagas analisadas — vê scores nos cartões e ajusta o match mínimo.`
          )
        }
      } else if (ranked.length > 0) {
        setLastSearchHint(`${ranked.length} vagas na pesquisa ao vivo.`)
      } else {
        setLastSearchHint(null)
      }
      fetchDbJobs()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : ''
      if (msg.includes('LINKEDIN') || msg.includes('401')) setShowAuthError(true)
      setLastSearchHint(msg || 'Erro na pesquisa. Confirma LinkedIn + backend (docker) e tenta de novo.')
      console.error('[Radar] search failed:', err)
    } finally {
      setLoading(false)
    }
  }

  const handleImportJob = async (jobData: {
    url?: string
    description?: string
    title?: string
    company?: string
    location?: string
  }) => {
    setLoading(true)
    try {
      const data = await mcpService.importJob(jobData)
      if (data?.job) await fetchDbJobs()
    } finally {
      setLoading(false)
    }
  }

  const findJob = (jobId: string) =>
    [...liveJobs, ...dbJobs].find((j) => (j.linkedin_id || j.id) === jobId)

  const handleAccept = async (jobId: string) => {
    const job = findJob(jobId)
    try {
      await mcpService.updateJobStatus(jobId, 'interested', job)
      setLiveJobs((p) => p.filter((j) => (j.linkedin_id || j.id) !== jobId))
      setDbJobs((p) => p.filter((j) => (j.linkedin_id || j.id) !== jobId))
    } catch (e) {
      console.error(e)
    }
  }

  const handleReject = async (jobId: string) => {
    const job = findJob(jobId)
    try {
      await mcpService.updateJobStatus(jobId, 'ignored', job)
      setLiveJobs((p) => p.filter((j) => (j.linkedin_id || j.id) !== jobId))
      setDbJobs((p) => p.filter((j) => (j.linkedin_id || j.id) !== jobId))
    } catch (e) {
      console.error(e)
    }
  }

  const toggleAutopilot = async () => {
    setAutopilotLoading(true)
    try {
      const res = await mcpService.toggleAutopilot()
      setAutopilotOn(res.enabled)
      await refreshStatus()
    } finally {
      setAutopilotLoading(false)
    }
  }

  const autopilotMin = autopilotStats?.minMatchScore ?? MIN_MATCH_SCORE

  const currentTabJobs = jobTab === 'live' ? liveJobs : dbJobs

  const displayedJobs = useMemo(() => {
    const list = deduplicateJobs(currentTabJobs)
    if (minMatchPercent <= 0) return list
    return list.filter((j) => (j.matchScore || j.match_score || 0) >= minMatchPercent)
  }, [currentTabJobs, minMatchPercent])

  const filteredCount = useMemo(() => {
    const list = deduplicateJobs(currentTabJobs)
    if (minMatchPercent <= 0) return list.length
    return list.filter((j) => (j.matchScore || j.match_score || 0) >= minMatchPercent).length
  }, [currentTabJobs, minMatchPercent])

  return (
    <div className="min-h-screen bg-[#050505] px-4 md:px-8 py-8 pb-24">
      <div className="max-w-5xl mx-auto space-y-8">
        <EditorialHeader
          badgeIcon={<Briefcase size={14} className="text-green-400" />}
          badgeText="Job Radar"
          titleMain="Vagas"
          titleSecondary="simples"
          subtitle="Pesquisa, guarda no Postgres e analisa cada vaga no cartão. Versão leve — sem Vision/Memory/3D."
          actions={
            <button
              type="button"
              onClick={() => fetchDbJobs()}
              className="flex items-center gap-2 px-4 py-2 rounded-full border border-white/10 text-xs font-bold uppercase tracking-wider text-white/60 hover:text-white"
            >
              <RefreshCcw size={13} /> Sync DB
            </button>
          }
        />

        <div
          className={`px-4 py-3 rounded-2xl border text-xs space-y-2 ${
            linkedInOk === false
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
              : 'bg-white/[0.03] border-white/10 text-white/50'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <p>
                LinkedIn:{' '}
                <strong className="text-white/90">
                  {linkedInOk === null ? '…' : linkedInOk ? 'sessão OK' : 'desligado'}
                </strong>
                {linkedInOk && linkedInDetail.method && (
                  <span className="text-white/40"> ({linkedInDetail.method})</span>
                )}
              </p>
              <p className="text-[10px] text-white/40">
                Motor MCP: {linkedInDetail.engineReady ? 'pronto' : 'a arrancar — reinicia o backend se a pesquisa falhar'}
              </p>
            </div>
            <button
              type="button"
              disabled={autopilotLoading}
              onClick={toggleAutopilot}
              className={`px-3 py-1.5 rounded-full font-black uppercase tracking-wider border shrink-0 ${
                autopilotOn
                  ? 'bg-blue-500/20 border-blue-400 text-blue-300'
                  : 'bg-white/5 border-white/10 text-white/50'
              }`}
            >
              <Zap size={12} className="inline mr-1" />
              Autopilot {autopilotOn ? 'ON' : 'OFF'}
            </button>
          </div>
          {!autopilotOn && (
            <p className="text-[10px] text-amber-300/80 border-t border-white/5 pt-2">
              Autopilot <strong>desligado</strong> — só pesquisas manuais (HUNT JOBS). Liga o botão para caça em fundo.
            </p>
          )}
          {autopilotOn && autopilotStats && (
            <p className="text-[10px] text-blue-300/80 border-t border-white/5 pt-2">
              Caça automática: {autopilotStats.todayCount}/{autopilotStats.dailyLimit} hoje · só grava ≥
              {autopilotStats.minMatchScore}% · última:{' '}
              {autopilotStats.lastRunAt
                ? new Date(autopilotStats.lastRunAt).toLocaleString('pt-PT')
                : 'ainda não correu'}
              {autopilotStats.nextRunAt && (
                <> · próxima ~{new Date(autopilotStats.nextRunAt).toLocaleString('pt-PT')}</>
              )}
            </p>
          )}
          <p className="text-[10px] text-white/35">
            Sessão permanente: barra superior → <strong className="text-white/50">Connect LinkedIn</strong> → cola{' '}
            <code>li_at</code> ou atualiza após login no browser.
          </p>
        </div>

        <AnimatePresence>
          {showAuthError && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              className="p-4 rounded-2xl bg-red-500/10 border border-red-500/25 flex items-center gap-3 text-sm text-red-300"
            >
              <ShieldAlert size={20} />
              Sessão LinkedIn expirada. Conecta na barra superior e tenta de novo.
            </motion.div>
          )}
        </AnimatePresence>

        <SearchConfig
          onSearch={handleSearch}
          onImportJob={handleImportJob}
          loading={loading}
          initialConfig={searchConfig}
        />

        <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-full bg-white/[0.03] border border-white/10 w-fit">
          <button
            type="button"
            onClick={() => setJobTab('live')}
            className={`px-4 py-2 rounded-full text-xs font-black uppercase tracking-wider flex items-center gap-2 ${
              jobTab === 'live' ? 'bg-green-500 text-black' : 'text-white/50'
            }`}
          >
            <Zap size={12} /> Pesquisa ({liveJobs.length})
          </button>
          <button
            type="button"
            onClick={() => setJobTab('db')}
            className={`px-4 py-2 rounded-full text-xs font-black uppercase tracking-wider flex items-center gap-2 ${
              jobTab === 'db' ? 'bg-white text-black' : 'text-white/50'
            }`}
          >
            <Database size={12} /> Guardadas ({dbJobs.length})
          </button>
        </div>

        {lastSearchHint && (
          <p className="text-xs text-amber-200/90 border border-amber-500/25 rounded-xl px-4 py-2 leading-relaxed">
            {lastSearchHint}
          </p>
        )}

        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-white/60">
              <Sparkles size={12} className="text-green-400" />
              Match mínimo
            </span>
            <span className="text-xs font-mono text-green-400">
              {minMatchPercent <= 0 ? 'Todas' : `≥ ${minMatchPercent}%`} · {filteredCount}/{currentTabJobs.length}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={minMatchPercent}
              onChange={(e) => setMinMatchPercent(parseInt(e.target.value, 10))}
              className="flex-1 min-w-[140px] accent-green-500 h-1.5"
            />
            <input
              type="number"
              min={0}
              max={100}
              value={minMatchPercent}
              onChange={(e) => {
                const n = parseInt(e.target.value, 10)
                if (Number.isFinite(n)) setMinMatchPercent(Math.min(100, Math.max(0, n)))
              }}
              className="w-14 px-2 py-1 rounded-lg bg-black/50 border border-white/10 text-xs text-white text-center font-mono"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {MATCH_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setMinMatchPercent(p)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                  minMatchPercent === p
                    ? 'bg-green-500/25 text-green-300 border border-green-500/40'
                    : 'bg-white/5 text-white/45 border border-white/10 hover:text-white'
                }`}
              >
                {p === 0 ? 'Todas' : `≥${p}%`}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-white/35">
            Radar e pesquisa manual usam este mínimo. Autopilot em background continua com ≥{autopilotMin}% (servidor).
          </p>
        </div>

        <div className="space-y-4">
          {loading && displayedJobs.length === 0 ? (
            <p className="text-center text-white/40 text-sm py-12">A carregar resultados…</p>
          ) : displayedJobs.length > 0 ? (
            displayedJobs.map((job, i) => (
              <JobCard
                key={(job.linkedin_id || job.id || i).toString()}
                job={job}
                userSkills={skills.length ? skills : searchConfig.skills}
                onAccept={() => handleAccept(String(job.linkedin_id || job.id))}
                onReject={() => handleReject(String(job.linkedin_id || job.id))}
              />
            ))
          ) : (
            <div className="text-center py-16 rounded-3xl border border-white/10 bg-white/[0.02] space-y-3">
              <p className="text-white/60 text-sm max-w-md mx-auto leading-relaxed">
                {jobTab === 'live'
                  ? 'Clica HUNT JOBS acima (~30s). Baixa o match mínimo ou escolhe «Todas» se a lista ficar vazia.'
                  : 'Ajusta o slider de match ou escolhe «Todas» para ver as vagas guardadas.'}
              </p>
              {minMatchPercent > 0 && filteredCount === 0 && currentTabJobs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMinMatchPercent(0)}
                  className="text-cyan-400 text-xs font-bold uppercase"
                >
                  Ver todas ({currentTabJobs.length}) — nenhuma ≥{minMatchPercent}%
                </button>
              )}
              {jobTab === 'live' && dbJobs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setJobTab('db')}
                  className="text-green-400 text-xs font-bold uppercase"
                >
                  Ver {dbJobs.length} guardadas
                </button>
              )}
            </div>
          )}
        </div>

        <p className="text-[10px] text-white/25 text-center">
          Dashboard completo antigo: <code className="text-white/40">components/_backup/Dashboard.full.tsx</code>
        </p>
      </div>

      {loading && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 flex flex-col items-center justify-center gap-4"
          role="status"
        >
          <div className="w-12 h-12 rounded-full border-2 border-green-500/30 border-t-green-400 animate-spin" />
          <p className="text-xs font-bold text-white/70 uppercase tracking-widest">A procurar vagas</p>
          <p className="text-[10px] text-white/40 max-w-xs text-center">{searchMessage}</p>
        </div>
      )}
    </div>
  )
}
