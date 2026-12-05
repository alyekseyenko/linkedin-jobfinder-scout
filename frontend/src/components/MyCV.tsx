import React, { useState, useEffect } from 'react';
import { 
  GraduationCap, 
  Code2, 
  ShieldCheck, 
  Mail, 
  Phone, 
  MapPin, 
  Globe, 
  FileText, 
  Download,
  CheckCircle2,
  Loader2,
  Edit3,
  Save,
  X,
  BookOpen,
  Eye
} from 'lucide-react';
import { mcpService } from '../lib/mcp-service';
import { buildMasterImpactCv } from '../lib/master-cv';
import { downloadTwoPageMasterPdf, fitCvToTwoPages } from '../lib/ats-pdf-export';
import ProfileIngestionPanel from './ProfileIngestionPanel';

export default function MyCV() {
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [previewingPdf, setPreviewingPdf] = useState(false);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [pdfPreviewPages, setPdfPreviewPages] = useState<number>(2);

  // Edit Profile Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '',
    title: '',
    email: '',
    phone: '',
    location: '',
    website: '',
    summary: ''
  });

  const loadNeuralProfile = async () => {
    try {
      const data = await mcpService.fetchNeuralCV();
      if (data.success) {
        setProfile(data.profile);
      }
    } catch (err) {
      console.error('Failed to load neural profile:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNeuralProfile();
  }, []);

  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    };
  }, [pdfPreviewUrl]);

  const openEditModal = () => {
    if (!profile) return;
    setEditForm({
      name: profile.personal_info?.name || '',
      title: profile.personal_info?.title || '',
      email: profile.personal_info?.email || '',
      phone: profile.personal_info?.phone || '',
      location: profile.personal_info?.location || '',
      website: profile.personal_info?.website || '',
      summary: profile.summary || ''
    });
    setIsEditModalOpen(true);
  };

  const handleSaveProfile = async () => {
    setIsSaving(true);
    try {
      const payload = {
        personal_info: {
          name: editForm.name,
          title: editForm.title,
          email: editForm.email,
          phone: editForm.phone,
          location: editForm.location,
          website: editForm.website
        },
        summary: editForm.summary
      };
      await mcpService.updateCV(payload);
      setStatusMsg('Perfil atualizado com sucesso!');
      await loadNeuralProfile();
      setIsEditModalOpen(false);
    } catch (err: any) {
      alert(`Erro ao guardar perfil: ${err.message}`);
    } finally {
      setIsSaving(false);
      setTimeout(() => setStatusMsg(null), 5000);
    }
  };

  if (loading) return <div className="p-8 text-center text-white/50 text-sm font-medium animate-pulse">A carregar o teu perfil de carreira...</div>;
  if (!profile) return null;

  const formatEdu = (edu: any) => typeof edu === 'string' ? edu : `${edu.degree} @ ${edu.institution}${edu.details ? ` (${edu.details})` : ''}`;

  const PRIORITY_RANK: Record<string, number> = { flagship: 0, high: 1, medium: 2, portfolio: 3, supporting: 4, low: 99 };
  const sortProjectsForUi = (projects: any[]) =>
    [...projects].sort((a, b) => (PRIORITY_RANK[a.portfolio_priority] ?? 2) - (PRIORITY_RANK[b.portfolio_priority] ?? 2));

  const projectsMain = sortProjectsForUi((profile.projects || []).filter((p: any) => p.portfolio_priority !== 'low'));
  const projectsOptional = (profile.projects || []).filter((p: any) => p.portfolio_priority === 'low');

  const truncate = (text: string, max = 320) =>
    !text || text.length <= max ? text : `${text.slice(0, max).trim()}…`;

  const flattenTechStack = (stack: Record<string, string[]> | undefined, limit = 10): string[] => {
    if (!stack || typeof stack !== 'object') return [];
    const flat = Object.values(stack).flat().filter(Boolean);
    return [...new Set(flat)].slice(0, limit);
  };

  const exportATS = async () => {
    if (!profile) return;
    const fitted = await fitCvToTwoPages(buildMasterImpactCv(profile));
    const cv = fitted.cv;
    const content = `
${cv.personal_info.name}
${cv.personal_info.title}
${cv.personal_info.location} | ${cv.personal_info.email} | ${cv.personal_info.website}

PROFESSIONAL SUMMARY
${cv.summary}

EXPERIENCE
${(cv.experience || []).map((exp) => `${exp.role} @ ${exp.company} (${exp.period})\n${(exp.bullets || []).map((b) => `• ${b}`).join('\n')}`).join('\n\n')}

TECHNICAL SKILLS
${(cv.hard_skills || []).join(', ')}

SELECTED PROJECTS
${(cv.selected_projects || []).map((p) => `${p.name}${p.period ? ` (${p.period})` : ''}\n${p.impact || ''}${p.tech?.length ? `\nTech: ${p.tech.join(', ')}` : ''}${p.link ? `\n${p.link}` : ''}`).join('\n\n')}

EDUCATION
${(cv.education || []).map(formatEdu).join('\n')}
    `.trim();
    
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `CV_${String(profile.personal_info?.name || 'CV').replace(/\s+/g, '_')}_ATS.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const closePdfPreview = () => {
    if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    setPdfPreviewUrl(null);
  };

  const previewPDF = async () => {
    if (!profile || previewingPdf) return;
    setPreviewingPdf(true);
    try {
      const cv = buildMasterImpactCv(profile);
      const fitted = await fitCvToTwoPages(cv);
      const blob = new Blob([fitted.buffer as BlobPart], { type: 'application/pdf' });
      const nextUrl = URL.createObjectURL(blob);
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
      setPdfPreviewUrl(nextUrl);
      setPdfPreviewPages(fitted.pageCount);
    } catch (err) {
      console.error(err);
      setStatusMsg('Não foi possível gerar a pré-visualização do PDF.');
      setTimeout(() => setStatusMsg(null), 6000);
    } finally {
      setPreviewingPdf(false);
    }
  };

  const exportPDF = async () => {
    if (!profile || exportingPdf) return;
    setExportingPdf(true);
    try {
      const cv = buildMasterImpactCv(profile);
      const safeName = String(profile.personal_info?.name || 'CV').replace(/\s+/g, '_');
      const { pageCount } = await downloadTwoPageMasterPdf(cv, `${safeName}_CV`);
      setStatusMsg(`PDF de ${pageCount} páginas descarregado (sem repetições nem dados internos).`);
    } catch (err) {
      console.error(err);
      setStatusMsg('Não foi possível gerar o PDF.');
    } finally {
      setExportingPdf(false);
      setTimeout(() => setStatusMsg(null), 6000);
    }
  };

  // Semantic Categorization for the Skills Cloud
  const categories = [
    { name: 'Intelligence (AI & Data)', keywords: ['AI', 'n8n', 'Python', 'ML', 'RAG', 'Prompt', 'LLM', 'Vector', 'NLP', 'Automation', 'Chroma', 'Pinecone', 'Learning'] },
    { name: 'Aura (Frontend & UI/UX)', keywords: ['React', 'Three.js', 'UI/UX', 'Figma', 'CSS', 'Tailwind', 'Design Systems', 'Motion', 'GSAP', 'Framer', 'Photography', '3D'] },
    { name: 'Core (Engineering)', keywords: ['Node.js', 'TypeScript', 'Docker', 'AWS', 'GCP', 'Vercel', 'PostgreSQL', 'SQL', 'FastAPI', 'REST', 'GraphQL', 'PHP', 'WordPress', 'Git'] },
    { name: 'Strategy (Business)', keywords: ['SEO', 'Scrum', 'Agile', 'B2B', 'CRO', 'CRM', 'Analytics', 'Growth', 'Storytelling', 'Management', 'KPI'] }
  ];

  const getCategory = (skill: string) => {
    for (const cat of categories) {
      if (cat.keywords.some(k => skill.toLowerCase().includes(k.toLowerCase()))) return cat.name;
    }
    return 'General Expertise';
  };

  const groupedSkills = (profile.hard_skills || []).reduce((acc: any, skill: string) => {
    const cat = getCategory(skill);
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(skill);
    return acc;
  }, {});

  return (
    <div className="min-h-screen bg-[#050505] text-white/90 selection:bg-green-500/30 font-sans">
      {/* Ambient background effects */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-[-10%] right-[-10%] w-[50%] h-[50%] bg-green-500/5 blur-[120px] rounded-full" />
        <div className="absolute bottom-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-500/5 blur-[120px] rounded-full" />
      </div>

      <div className="relative max-w-6xl mx-auto px-6 py-12 lg:py-24">
        {/* Modern Header */}
        <header className="mb-20">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-10">
            <div className="space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-green-500/10 border border-green-500/20 text-[10px] font-black uppercase tracking-[0.2em] text-green-400">
                <ShieldCheck size={12} /> Active & Calibrated Professional Profile
              </div>
              <h1 className="text-6xl lg:text-8xl font-black tracking-tighter text-white leading-[0.85]">
                {profile.personal_info.name.split(' ')[0]}<span className="text-green-500">.</span><br />
                <span className="opacity-20">{profile.personal_info.name.split(' ').slice(1).join(' ')}</span>
              </h1>
              <p className="text-xl lg:text-2xl font-light text-white/60 max-w-2xl leading-relaxed">
                {profile.personal_info.title}
              </p>
            </div>
            
            <div className="flex flex-wrap gap-4">
              <button 
                onClick={openEditModal}
                className="flex items-center gap-2 px-6 py-4 bg-green-500/10 hover:bg-green-500/20 text-green-400 border border-green-500/30 font-black uppercase text-xs tracking-widest rounded-full transition-all duration-300 transform hover:-translate-y-1 active:scale-95 shadow-xl shadow-green-500/5 cursor-pointer"
              >
                <Edit3 size={16} /> Edit Profile
              </button>
              <button 
                onClick={exportPDF}
                disabled={exportingPdf}
                className="flex items-center gap-2 px-8 py-4 bg-white text-black font-black uppercase text-xs tracking-widest rounded-full hover:bg-green-400 transition-all duration-300 transform hover:-translate-y-1 active:scale-95 shadow-xl shadow-white/5 cursor-pointer disabled:opacity-60"
              >
                <Download size={18} /> {exportingPdf ? 'A gerar PDF...' : 'CV PDF (2 páginas)'}
              </button>
              <button
                onClick={previewPDF}
                disabled={previewingPdf}
                className="flex items-center gap-2 px-6 py-4 bg-white/5 hover:bg-white/10 text-white/80 border border-white/15 font-black uppercase text-xs tracking-widest rounded-full transition-all duration-300 cursor-pointer disabled:opacity-60"
              >
                {previewingPdf ? <Loader2 size={16} className="animate-spin" /> : <Eye size={16} />}
                {previewingPdf ? 'A preparar...' : 'Pré-visualizar PDF'}
              </button>
              <button 
                onClick={exportATS}
                className="flex items-center gap-2 px-8 py-4 bg-white/5 text-white/60 border border-white/10 font-black uppercase text-xs tracking-widest rounded-full hover:bg-white/10 transition-all duration-300 cursor-pointer"
              >
                <FileText size={18} /> Download ATS Text
              </button>
            </div>
          </div>
          <p className="mt-6 max-w-2xl text-sm text-white/45">
            PDF executivo de 2 páginas pronto a enviar: sem repetições entre experiência e projetos, sem dados internos da empresa, e com skills agrupadas.
          </p>
          {statusMsg && (
            <div className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-green-500/10 border border-green-500/25 text-xs font-medium text-green-300">
              <CheckCircle2 size={14} /> {statusMsg}
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-8 mt-16 pt-12 border-t border-white/5">
            <div className="group flex items-center gap-4">
              <div className="p-2 bg-white/5 rounded-lg border border-white/10 group-hover:border-green-500/50 transition-colors">
                <Mail size={16} className="text-green-500" />
              </div>
              <div className="text-xs text-white/40 font-mono">{profile.personal_info.email}</div>
            </div>
            <div className="group flex items-center gap-4">
              <div className="p-2 bg-white/5 rounded-lg border border-white/10 group-hover:border-green-500/50 transition-colors">
                <Phone size={16} className="text-green-500" />
              </div>
              <div className="text-xs text-white/40 font-mono">{profile.personal_info.phone}</div>
            </div>
            <div className="group flex items-center gap-4">
              <div className="p-2 bg-white/5 rounded-lg border border-white/10 group-hover:border-green-500/50 transition-colors">
                <MapPin size={16} className="text-green-500" />
              </div>
              <div className="text-xs text-white/40 font-mono">{profile.personal_info.location}</div>
            </div>
            <div className="group flex items-center gap-4">
              <div className="p-2 bg-white/5 rounded-lg border border-white/10 group-hover:border-green-500/50 transition-colors">
                <Globe size={16} className="text-green-500" />
              </div>
              <div className="text-xs text-white/40 font-mono">{profile.personal_info.website}</div>
            </div>
          </div>
        </header>

        <ProfileIngestionPanel onIngested={loadNeuralProfile} />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-20">
          {/* Main Body (Left) */}
          <div className="lg:col-span-8 space-y-24">
            
            {/* Summary */}
            <section>
              <h3 className="text-[10px] font-black uppercase tracking-[0.4em] text-green-500 mb-8 flex items-center gap-4">
                <span className="w-12 h-[1px] bg-green-500/30" /> Professional Summary
              </h3>
              <div className="text-2xl lg:text-3xl text-white/90 font-light leading-relaxed tracking-tight">
                {profile.summary}
              </div>
            </section>

            {/* Experience */}
            <section>
              <h3 className="text-[10px] font-black uppercase tracking-[0.4em] text-green-500 mb-12 flex items-center gap-4">
                <span className="w-12 h-[1px] bg-green-500/30" /> Experience History
              </h3>
              <div className="space-y-16">
                {(profile.experience || []).map((exp: any, i: number) => (
                  <div key={i} className="group relative pl-10 border-l border-white/10 hover:border-green-500/30 transition-all duration-500">
                    <div className="absolute w-3 h-3 bg-white/20 rounded-full -left-[6.5px] top-1.5 group-hover:bg-green-500 group-hover:scale-125 transition-all shadow-[0_0_15px_rgba(74,222,128,0)] group-hover:shadow-[0_0_15px_rgba(74,222,128,0.4)]" />
                    <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
                      <div>
                        <h4 className="text-2xl font-bold text-white group-hover:text-green-400 transition-colors">{exp.role}</h4>
                        <div className="text-sm font-black text-white/30 uppercase tracking-[0.2em] mt-1">
                          {exp.company}{exp.location ? ` · ${exp.location}` : ''}
                        </div>
                      </div>
                      <div className="text-xs font-mono px-4 py-2 bg-white/5 rounded-full border border-white/10 text-white/40 group-hover:text-white/80 transition-colors">{exp.period}</div>
                    </div>
                    <ul className="space-y-4">
                      {(exp.bullets || []).map((bullet: string, idx: number) => (
                        <li key={idx} className="text-lg text-white/50 leading-relaxed flex gap-4 group/item">
                          <span className="text-green-500/20 mt-2 group-hover/item:text-green-500 transition-colors">•</span>
                          <span className="group-hover/item:text-white/80 transition-colors">{bullet}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>

            {/* Education */}
            <section>
              <h3 className="text-[10px] font-black uppercase tracking-[0.4em] text-green-500 mb-12 flex items-center gap-4">
                <span className="w-12 h-[1px] bg-green-500/30" /> Education Path
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {(profile.education || []).map((edu: any, i: number) => {
                  const isObject = typeof edu === 'object' && edu !== null;
                  return (
                    <div key={i} className="p-8 rounded-3xl bg-white/[0.02] border border-white/5 hover:bg-white/[0.04] transition-all group">
                      <GraduationCap size={24} className="text-green-500/30 mb-6 group-hover:text-green-500 transition-colors" />
                      <h4 className="text-lg font-bold text-white mb-2">{isObject ? edu.degree : edu}</h4>
                      {isObject && edu.institution && <div className="text-sm text-white/40 font-medium uppercase tracking-wider">{edu.institution}</div>}
                      {isObject && edu.details && <div className="mt-4 inline-block text-[10px] font-black text-green-500/50 bg-green-500/5 px-2 py-1 rounded border border-green-500/10 uppercase tracking-widest">{edu.details}</div>}
                    </div>
                  );
                })}
              </div>
            </section>
            {/* Flagship Projects - NEW SECTION */}
            <section>
              <h3 className="text-[10px] font-black uppercase tracking-[0.4em] text-green-500 mb-12 flex items-center gap-4">
                <span className="w-12 h-[1px] bg-green-500/30" /> Strategic Projects
              </h3>
              <div className="space-y-12">
                {projectsMain.length === 0 && (
                  <p className="text-sm text-white/35">Ainda não há projetos estruturados. Usa o separador <span className="text-white/60">3. Projeto</span> em cima e envia um de cada vez.</p>
                )}
                {projectsMain.map((project: any, i: number) => {
                  const isCompact = project.portfolio_priority === 'portfolio';
                  const outcomes = (project.edges_outcomes || []).slice(0, isCompact ? 2 : 4);
                  const techTags = flattenTechStack(project.tech_stack, isCompact ? 6 : 10);
                  return (
                  <div key={project.id || i} className={`p-8 rounded-[32px] bg-white/[0.02] border border-white/5 hover:border-green-500/30 transition-all group relative overflow-hidden ${isCompact ? 'p-6' : ''}`}>
                    <div className="absolute top-0 right-0 p-6 opacity-5 group-hover:opacity-20 transition-opacity">
                      <Code2 size={isCompact ? 28 : 40} />
                    </div>
                    <div className="flex flex-col md:flex-row justify-between items-start gap-4 mb-4">
                      <h4 className={`font-bold text-white ${isCompact ? 'text-lg' : 'text-2xl'}`}>{project.title}</h4>
                      {!isCompact && (
                        <span className="text-[9px] font-black text-green-500 bg-green-500/10 px-3 py-1 rounded-full border border-green-500/20 uppercase tracking-[0.2em] shrink-0 max-w-[12rem] text-right leading-tight">
                          {project.strategic_weight || 'Core Node'}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-white/40 mb-3">{[project.period, project.role].filter(Boolean).join(' · ')}</p>
                    <p className={`text-white/50 mb-4 leading-relaxed max-w-3xl ${isCompact ? 'text-sm' : 'text-lg'}`}>
                      {truncate(project.context, isCompact ? 200 : 360)}
                    </p>
                    {outcomes.length > 0 && (
                      <ul className="text-sm text-green-400/80 mb-4 space-y-1.5 list-disc list-inside marker:text-green-500/40">
                        {outcomes.map((o: string, idx: number) => (
                          <li key={idx}>{o}</li>
                        ))}
                      </ul>
                    )}
                    {techTags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {techTags.map((t: string, idx: number) => (
                          <span key={idx} className="text-[10px] font-mono text-green-400/60 bg-green-500/5 px-2 py-0.5 rounded border border-green-500/10">
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                    {project.link && (
                      <a href={project.link} target="_blank" rel="noreferrer" className="inline-block mt-2 text-[10px] font-mono text-green-400/70 hover:text-green-300">
                        {project.link}
                      </a>
                    )}
                  </div>
                  );
                })}
                {projectsOptional.length > 0 && (
                  <details className="text-sm text-white/35">
                    <summary className="cursor-pointer text-white/50 hover:text-white/70 uppercase tracking-widest text-[10px] font-black">
                      Outros (opcional) — {projectsOptional.length} projeto(s)
                    </summary>
                    <ul className="mt-4 space-y-2 pl-2">
                      {projectsOptional.map((p: any) => (
                        <li key={p.id} className="text-white/40">
                          <span className="text-white/60">{p.title}</span>
                          {(p.websites || []).map((w: any) => w.url).filter(Boolean).join(', ')}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            </section>
          </div>

          {/* Sidebar (Right) */}
          <div className="lg:col-span-4 space-y-16">
            
            {/* Hard Skills - Simplified for Elite Profile */}
            <section className="p-8 rounded-[40px] bg-green-500/[0.03] border border-green-500/10 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-32 h-32 bg-green-500/5 blur-3xl rounded-full" />
              <h3 className="text-[10px] font-black uppercase tracking-[0.4em] text-green-500 mb-8">Intelligence Nodes</h3>
              <div className="flex flex-wrap gap-2">
                {(profile.hard_skills || []).map((skill: string, i: number) => (
                  <span key={i} className="px-4 py-2 rounded-xl bg-white/5 border border-white/5 text-[12px] text-white/70 hover:border-green-500/30 hover:text-white transition-all duration-300">
                    {skill}
                  </span>
                ))}
              </div>
              <div className="mt-8 pt-6 border-t border-white/5">
                <div className="text-[9px] font-black text-white/20 uppercase tracking-[0.2em] mb-4">Core Ecosystem</div>
                <div className="text-[11px] text-white/40 leading-relaxed italic">
                  +100 nodes accessible via RAG-driven job adaptation engine.
                </div>
              </div>
            </section>

            {/* Certifications */}
            <section className="p-8 rounded-[40px] bg-white/[0.02] border border-white/5">
              <h3 className="text-[10px] font-black uppercase tracking-[0.4em] text-white/40 mb-8">Certifications</h3>
              <ul className="space-y-6">
                {(profile.certifications || []).map((cert: any, i: number) => (
                  <li key={i} className="flex gap-4 items-start group">
                    <div className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center shrink-0 border border-white/10 group-hover:border-green-500/50 transition-colors">
                      <ShieldCheck size={14} className="text-green-500/30 group-hover:text-green-500 transition-colors" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-white/80 group-hover:text-white transition-colors leading-snug">{typeof cert === 'string' ? cert : (cert.name || cert.title)}</div>
                      {typeof cert === 'object' && cert.issuer && <div className="text-[10px] font-black text-white/20 uppercase tracking-[0.2em] mt-1.5">{cert.issuer}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            {(profile.books_read || []).length > 0 && (
              <section className="p-8 rounded-[40px] bg-white/[0.02] border border-white/5">
                <h3 className="text-[10px] font-black uppercase tracking-[0.4em] text-white/40 mb-8">Professional Reading</h3>
                <ul className="space-y-4 max-h-64 overflow-y-auto pr-1">
                  {(profile.books_read || []).map((book: any, i: number) => (
                    <li key={i} className="flex gap-3 items-start">
                      <BookOpen size={14} className="text-green-500/40 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-sm font-bold text-white/75 leading-snug">{book.title}</div>
                        <div className="text-[10px] text-white/30 mt-1">
                          {[book.author, book.edition].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Languages & Soft Skills */}
            <section className="p-8 space-y-12">
              <div>
                <h3 className="text-[10px] font-black uppercase tracking-[0.4em] text-white/30 mb-6">Languages</h3>
                <div className="text-sm text-white/60 font-medium tracking-wide">
                  {Array.isArray(profile.languages) ? profile.languages.join(' \u2022 ') : profile.languages}
                </div>
              </div>
              <div>
                <h3 className="text-[10px] font-black uppercase tracking-[0.4em] text-white/30 mb-8">Soft Dynamics</h3>
                <div className="flex flex-wrap gap-2">
                  {(Array.isArray(profile.soft_skills) ? profile.soft_skills : (profile.soft_skills || '').split(', ')).map((skill: string, i: number) => (
                    <span key={i} className="text-[11px] font-mono text-white/20 hover:text-green-400 transition-colors cursor-default">
                      #{skill.trim().replace(/\s+/g, '')}
                    </span>
                  ))}
                </div>
              </div>
            </section>

          </div>
        </div>

        {/* Footer */}
        <footer className="mt-40 pt-16 border-t border-white/5 flex flex-col md:flex-row justify-between items-center gap-8">
          <div className="text-[10px] font-mono text-white/10 tracking-[0.8em] uppercase">
            Neural Matrix Synthesis v4.5 // 2026
          </div>
          <div className="flex gap-8 text-[10px] font-black text-white/20 uppercase tracking-widest">
            <span>Encrypted Data</span>
            <span>Real-time Sync</span>
            <span>Verified Identity</span>
          </div>
        </footer>
      </div>

      {/* PDF Preview Modal */}
      {pdfPreviewUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="bg-[#111115] border border-white/10 rounded-3xl max-w-5xl w-full h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
              <div className="flex items-center gap-3">
                <span className="text-sm font-bold text-white">Pré-visualização do CV</span>
                <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full bg-green-500/15 text-green-300 border border-green-500/25">
                  {pdfPreviewPages} páginas · A4
                </span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={exportPDF}
                  disabled={exportingPdf}
                  className="flex items-center gap-2 px-4 py-2 bg-white text-black font-black uppercase text-[10px] tracking-widest rounded-full hover:bg-green-400 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Download size={14} /> Descarregar PDF
                </button>
                <button
                  onClick={closePdfPreview}
                  className="text-white/50 hover:text-white p-2 rounded-lg hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>
            </div>
            <iframe
              src={pdfPreviewUrl}
              title="CV PDF Preview"
              className="w-full flex-1 bg-white"
            />
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {isEditModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="bg-[#111115] border border-white/10 rounded-3xl max-w-2xl w-full p-8 shadow-2xl overflow-y-auto max-h-[90vh] space-y-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-green-500/10 rounded-xl text-green-400 border border-green-500/20">
                  <Edit3 size={18} />
                </div>
                <h3 className="text-lg font-bold text-white tracking-wide">Editar Perfil Profissional</h3>
              </div>
              <button
                onClick={() => setIsEditModalOpen(false)}
                className="text-white/40 hover:text-white p-2 rounded-lg hover:bg-white/5 transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-white/40 mb-1.5 block">Nome Completo</label>
                <input
                  type="text"
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:border-green-500/50 outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-white/40 mb-1.5 block">Título Profissional / Headline</label>
                <input
                  type="text"
                  value={editForm.title}
                  onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:border-green-500/50 outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-white/40 mb-1.5 block">Email</label>
                <input
                  type="email"
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:border-green-500/50 outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-white/40 mb-1.5 block">Telefone</label>
                <input
                  type="text"
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:border-green-500/50 outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-white/40 mb-1.5 block">Localização</label>
                <input
                  type="text"
                  value={editForm.location}
                  onChange={(e) => setEditForm({ ...editForm, location: e.target.value })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:border-green-500/50 outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-white/40 mb-1.5 block">Website / LinkedIn</label>
                <input
                  type="text"
                  value={editForm.website}
                  onChange={(e) => setEditForm({ ...editForm, website: e.target.value })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:border-green-500/50 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-white/40 mb-1.5 block">Resumo Profissional</label>
              <textarea
                rows={4}
                value={editForm.summary}
                onChange={(e) => setEditForm({ ...editForm, summary: e.target.value })}
                className="w-full bg-white/5 border border-white/10 rounded-xl p-4 text-sm text-white focus:border-green-500/50 outline-none resize-none leading-relaxed"
              />
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-white/10">
              <button
                onClick={() => setIsEditModalOpen(false)}
                className="px-5 py-2.5 bg-white/5 hover:bg-white/10 text-white/60 hover:text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveProfile}
                disabled={isSaving}
                className="flex items-center gap-2 px-6 py-2.5 bg-green-500 hover:bg-green-400 text-black font-black text-xs uppercase tracking-wider rounded-xl transition-all disabled:opacity-50"
              >
                {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Guardar Alterações
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

