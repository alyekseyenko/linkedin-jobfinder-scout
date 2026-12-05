import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Pyramid,
  RefreshCcw,
  Database,
  ChevronUp,
  ChevronDown,
  Plus,
  Sparkles,
  Eye,
  EyeOff,
  HelpCircle,
  Search,
  ChevronsDown,
  ChevronsUp
} from 'lucide-react';
import { mcpService } from '../lib/mcp-service';
import type {
  KnowledgePyramidItem,
  KnowledgePyramidResponse,
  KnowledgePyramidTier
} from '../lib/mcp-service';
import BentoCard from './ui/design-system/BentoCard';
import { EditorialHeader } from './ui/design-system/EditorialHeader';

const TIER_ORDER: KnowledgePyramidTier[] = ['mastered', 'familiar', 'conscious_gap', 'discovered'];
const COMPACT_PREVIEW = 12;

function filterItems(items: KnowledgePyramidItem[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter((item) => item.label.toLowerCase().includes(q));
}

const LAYER_STYLE: Record<
  KnowledgePyramidTier,
  { width: string; color: string; glow: string; icon: React.ReactNode }
> = {
  mastered: {
    width: '38%',
    color: 'from-emerald-500/25 to-emerald-600/10 border-emerald-500/40',
    glow: 'shadow-[0_0_40px_rgba(16,185,129,0.15)]',
    icon: <Sparkles size={14} className="text-emerald-400" />
  },
  familiar: {
    width: '58%',
    color: 'from-cyan-500/20 to-cyan-600/8 border-cyan-500/35',
    glow: 'shadow-[0_0_30px_rgba(34,211,238,0.1)]',
    icon: <Eye size={14} className="text-cyan-400" />
  },
  conscious_gap: {
    width: '78%',
    color: 'from-amber-500/20 to-amber-600/8 border-amber-500/35',
    glow: 'shadow-[0_0_25px_rgba(245,158,11,0.1)]',
    icon: <HelpCircle size={14} className="text-amber-400" />
  },
  discovered: {
    width: '96%',
    color: 'from-violet-500/20 to-violet-600/8 border-violet-500/35',
    glow: 'shadow-[0_0_35px_rgba(139,92,246,0.12)]',
    icon: <EyeOff size={14} className="text-violet-400" />
  }
};

function tierLabel(meta: KnowledgePyramidResponse['meta'] | undefined, tier: KnowledgePyramidTier) {
  return meta?.labels?.[tier] || tier;
}

function moveTier(tier: KnowledgePyramidTier, dir: 'up' | 'down'): KnowledgePyramidTier | null {
  const idx = TIER_ORDER.indexOf(tier);
  const next = dir === 'up' ? idx - 1 : idx + 1;
  if (next < 0 || next >= TIER_ORDER.length) return null;
  return TIER_ORDER[next];
}

export default function KnowledgePyramidPage() {
  const [data, setData] = useState<KnowledgePyramidResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [selected, setSelected] = useState<KnowledgePyramidItem | null>(null);
  const [newSkill, setNewSkill] = useState('');
  const [syncHint, setSyncHint] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [expandedTiers, setExpandedTiers] = useState<Record<KnowledgePyramidTier, boolean>>({
    mastered: false,
    familiar: false,
    conscious_gap: false,
    discovered: false
  });

  const toggleTierExpand = (tier: KnowledgePyramidTier) => {
    setExpandedTiers((prev) => ({ ...prev, [tier]: !prev[tier] }));
  };

  const expandAllTiers = () => {
    setExpandedTiers({ mastered: true, familiar: true, conscious_gap: true, discovered: true });
  };

  const load = useCallback(async (sync = false) => {
    try {
      setLoading(true);
      setLoadError(null);
      const res = await mcpService.getKnowledgePyramid(sync);
      if (!res.success) {
        setLoadError('Não foi possível carregar a pirâmide. O backend está a correr?');
        return;
      }
      setData(res);
      const stats = (res as { stats?: { upserted?: number; hint?: string | null; storage?: string } }).stats;
      if (stats?.hint) setSyncHint(stats.hint);
      else if (sync && stats?.upserted != null) {
        setSyncHint(
          `Sync: ${stats.upserted} competências (${stats.storage === 'file_cache' ? 'ficheiro — Postgres offline' : 'PostgreSQL'})`
        );
      } else if ((res.meta?.total ?? 0) === 0) {
        setSyncHint(
          'Ainda vazio: clica Sync CV → PG ou adiciona skills em Profile CV / user_cv.json no backend.'
        );
      } else {
        setSyncHint(null);
      }
    } catch (e) {
      console.error(e);
      setLoadError('Erro de rede ou API. Confirma docker compose / backend na porta 3001.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(true);
  }, [load]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await mcpService.syncKnowledgePyramid();
      setData(res);
      const stats = (res as { stats?: { upserted?: number; hint?: string | null; storage?: string } }).stats;
      if (stats?.hint) setSyncHint(stats.hint);
      else if (stats) {
        setSyncHint(
          `Sync: ${stats.upserted ?? 0} competências · ${stats.storage === 'file_cache' ? 'cache local' : 'Postgres'}`
        );
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleTierChange = async (item: KnowledgePyramidItem, dir: 'up' | 'down') => {
    const next = moveTier(item.tier, dir);
    if (!next) return;
    await mcpService.updateKnowledgePyramidTier(item.id, next);
    await load(false);
    setSelected((s) => (s?.id === item.id ? { ...s, tier: next } : s));
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = newSkill.trim();
    if (!label) return;
    await mcpService.addKnowledgePyramidItem(label, 'familiar');
    setNewSkill('');
    await load(false);
  };

  const layers = data?.layers;

  return (
    <div className="w-full max-w-6xl mx-auto px-6 py-10 space-y-8">
      <EditorialHeader
        badgeIcon={<Pyramid className="text-green-400" size={14} />}
        badgeText="PostgreSQL"
        titleMain="Pirâmide de"
        titleSecondary="Conhecimento"
        subtitle="O que sei · o que sei que não sei · o que o mercado revela"
      />

      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div className="space-y-2 max-w-2xl">
          <p className="text-sm text-white/50 leading-relaxed">
            {data?.meta?.description_pt ||
              'Competências guardadas na base Postgres. Lacunas entram ao usar ATS CV, Deep Scan em vagas ou Autopilot.'}
          </p>
          {loadError && (
            <p className="text-sm text-red-400 border border-red-500/30 rounded-xl px-3 py-2">{loadError}</p>
          )}
          {syncHint && !loadError && (
            <p className="text-xs text-amber-200/90 border border-amber-500/25 rounded-xl px-3 py-2">{syncHint}</p>
          )}
          {data?.meta?.storage === 'file_cache' && (
            <p className="text-[10px] text-white/35">Armazenamento: cache em ficheiro (Postgres indisponível).</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (e.target.value.trim()) expandAllTiers();
              }}
              placeholder="Filtrar competências…"
              className="w-full pl-9 pr-3 py-2 rounded-full bg-black/40 border border-white/10 text-xs text-white placeholder:text-white/25"
            />
          </div>
          <button
            type="button"
            onClick={expandAllTiers}
            className="flex items-center gap-1 px-3 py-2 rounded-full border border-white/10 text-[10px] font-bold uppercase tracking-wider text-white/50 hover:text-white"
          >
            <ChevronsDown size={12} /> Ver todos
          </button>
          <button
            type="button"
            onClick={() => load(false)}
            className="flex items-center gap-2 px-4 py-2 rounded-full border border-white/10 text-xs font-bold uppercase tracking-wider text-white/60 hover:text-white hover:bg-white/5"
          >
            <Database size={14} />
            Recarregar
          </button>
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="flex items-center gap-2 px-4 py-2 rounded-full bg-green-500 text-black text-xs font-black uppercase tracking-wider disabled:opacity-50"
          >
            <RefreshCcw size={14} className={syncing ? 'animate-spin' : ''} />
            Sync CV → PG
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-5 gap-8">
        <div className="lg:col-span-3 flex flex-col items-center gap-1 py-4">
          {loading && !layers ? (
            <div className="text-white/40 text-xs uppercase tracking-widest py-20">A ler Postgres…</div>
          ) : (
            TIER_ORDER.map((tier, i) => {
              const items = layers?.[tier] || [];
              const visible = filterItems(items, search);
              const expanded = expandedTiers[tier] || search.trim().length > 0;
              const shown = expanded ? visible : visible.slice(0, COMPACT_PREVIEW);
              const hiddenCount = visible.length - shown.length;
              const style = LAYER_STYLE[tier];
              return (
                <motion.div
                  key={tier}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.06 }}
                  style={{ width: style.width }}
                  className={`min-h-[88px] rounded-2xl border bg-gradient-to-b ${style.color} ${style.glow} p-3 flex flex-col`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2 px-1">
                    <span className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.2em] text-white/70">
                      {style.icon}
                      {tierLabel(data?.meta, tier)}
                    </span>
                    <span className="flex items-center gap-2">
                      {search && visible.length !== items.length && (
                        <span className="text-[9px] text-white/35">{visible.length}/{items.length}</span>
                      )}
                      <span className="text-[10px] font-mono text-white/40">{items.length}</span>
                    </span>
                  </div>
                  <div
                    className={`flex flex-wrap gap-1.5 justify-center ${
                      expanded && visible.length > COMPACT_PREVIEW ? 'max-h-52 overflow-y-auto pr-1' : ''
                    }`}
                  >
                    {shown.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelected(item)}
                        className={`text-[10px] px-2 py-1 rounded-full border transition-all ${
                          selected?.id === item.id
                            ? 'bg-white/15 border-white/30 text-white'
                            : 'bg-black/20 border-white/10 text-white/70 hover:border-white/25'
                        }`}
                      >
                        {item.label}
                        {item.times_seen > 1 ? ` ×${item.times_seen}` : ''}
                      </button>
                    ))}
                    {hiddenCount > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleTierExpand(tier)}
                        className="text-[10px] px-2 py-1 rounded-full border border-white/15 text-white/50 hover:text-white hover:border-white/30"
                      >
                        +{hiddenCount} ver todos
                      </button>
                    )}
                    {expanded && visible.length > COMPACT_PREVIEW && !search && (
                      <button
                        type="button"
                        onClick={() => toggleTierExpand(tier)}
                        className="text-[10px] text-white/35 hover:text-white/60 flex items-center gap-0.5"
                      >
                        <ChevronsUp size={12} /> compactar
                      </button>
                    )}
                    {visible.length === 0 && items.length === 0 && (
                      <span className="text-[10px] text-white/25 italic py-2">vazio — explora vagas ou sync</span>
                    )}
                    {visible.length === 0 && items.length > 0 && (
                      <span className="text-[10px] text-white/25 italic py-2">nenhum resultado para o filtro</span>
                    )}
                  </div>
                </motion.div>
              );
            })
          )}
          <p className="text-[9px] text-white/30 uppercase tracking-[0.25em] mt-4">Topo = domínio · Base = descobertas ATS</p>
        </div>

        <div className="lg:col-span-2 space-y-4">
          <BentoCard padding="md">
            <h3 className="text-xs font-black uppercase tracking-widest text-white/50 mb-3">Detalhe</h3>
            {selected ? (
              <div className="space-y-3 text-sm">
                <p className="text-lg font-bold text-white">{selected.label}</p>
                <p className="text-white/50 text-xs">
                  Nível: <span className="text-white/80">{tierLabel(data?.meta, selected.tier)}</span>
                </p>
                {selected.evidence && (
                  <p className="text-white/45 text-xs leading-relaxed border-l-2 border-green-500/30 pl-3">
                    {selected.evidence}
                  </p>
                )}
                <p className="text-[10px] text-white/35 uppercase">Fonte: {selected.source}</p>
                {selected.job_refs && selected.job_refs.length > 0 && (
                  <ul className="text-xs text-white/45 space-y-1">
                    {selected.job_refs.slice(0, 4).map((ref, idx) => (
                      <li key={idx}>
                        {ref.jobTitle || 'Vaga'}
                        {ref.company ? ` @ ${ref.company}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => handleTierChange(selected, 'up')}
                    className="flex-1 flex items-center justify-center gap-1 py-2 rounded-xl bg-white/5 border border-white/10 text-xs font-bold text-white/70 hover:bg-white/10"
                  >
                    <ChevronUp size={14} /> Subir
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTierChange(selected, 'down')}
                    className="flex-1 flex items-center justify-center gap-1 py-2 rounded-xl bg-white/5 border border-white/10 text-xs font-bold text-white/70 hover:bg-white/10"
                  >
                    <ChevronDown size={14} /> Descer
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-white/40 text-sm">Clica numa competência na pirâmide para mover entre níveis.</p>
            )}
          </BentoCard>

          <BentoCard padding="md">
            <h3 className="text-xs font-black uppercase tracking-widest text-white/50 mb-3">Adicionar manualmente</h3>
            <form onSubmit={handleAdd} className="flex gap-2">
              <input
                value={newSkill}
                onChange={(e) => setNewSkill(e.target.value)}
                placeholder="ex: Kubernetes, dbt, LangGraph…"
                className="flex-1 bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white placeholder:text-white/25"
              />
              <button
                type="submit"
                className="p-2 rounded-xl bg-green-500/20 border border-green-500/30 text-green-400 hover:bg-green-500/30"
              >
                <Plus size={18} />
              </button>
            </form>
          </BentoCard>

          {data?.meta?.total != null && (
            <p className="text-center text-[10px] text-white/30 font-mono">
              {data.meta.total} competências em knowledge_pyramid_items (Postgres)
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
