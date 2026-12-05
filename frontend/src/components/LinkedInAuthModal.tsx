import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  ShieldCheck, 
  ShieldAlert, 
  Key, 
  LogOut, 
  RefreshCw, 
  X, 
  CheckCircle2, 
  AlertCircle,
  Chrome
} from 'lucide-react';
import { mcpService } from '../lib/mcp-service';

interface LinkedInAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStatusChange?: (connected: boolean) => void;
}

export const LinkedInAuthModal: React.FC<LinkedInAuthModalProps> = ({
  isOpen,
  onClose,
  onStatusChange
}) => {
  const [authStatus, setAuthStatus] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [companionOnline, setCompanionOnline] = useState<boolean | null>(null);
  const [capturing, setCapturing] = useState(false);

  const fetchStatus = async (silent = false) => {
    try {
      if (!silent) setIsLoading(true);
      const data = await mcpService.getLinkedInAuthStatus();
      setAuthStatus(data);
      if (data.companionOnline != null) setCompanionOnline(data.companionOnline);
      if (onStatusChange) onStatusChange(data.connected);
      return data;
    } catch (e: any) {
      if (!silent) setFeedback({ type: 'error', text: 'Não foi possível obter o estado da sessão.' });
      return null;
    } finally {
      if (!silent) setIsLoading(false);
    }
  };

  const handleOneClickCapture = async () => {
    try {
      setCapturing(true);
      setFeedback({
        type: 'info',
        text: 'Login automático (credenciais no .env) ou Chrome manual — a capturar li_at…'
      });
      const res = await mcpService.triggerDesktopLogin();
      setFeedback({ type: 'info', text: res.message || 'Chrome aberto. Faz login — a capturar li_at…' });

      for (let i = 0; i < 120; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const data = await fetchStatus(true);
        if (data?.connected) {
          setFeedback({ type: 'success', text: 'Sessão capturada e gravada no vault / .env / cookies.json.' });
          setCapturing(false);
          return;
        }
      }
      setFeedback({
        type: 'error',
        text: 'Ainda sem cookie. Confirma o login no Chrome ou cola o li_at abaixo.'
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha no login automático';
      setFeedback({ type: 'error', text: msg });
      setCompanionOnline(false);
    } finally {
      setCapturing(false);
    }
  };

  const handleNeuralHandshake = async () => {
    try {
      setIsLoading(true);
      setFeedback({ type: 'info', text: 'A revalidar a sessão já guardada no motor MCP…' });
      const res = await mcpService.triggerNeuralHandshake();
      await fetchStatus();
      setFeedback({
        type: res.success ? 'success' : 'error',
        text: res.message || (res.success ? 'Motor LinkedIn respondeu.' : 'Handshake falhou.')
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro no handshake';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setIsLoading(false);
    }
  };

  const refreshCompanion = useCallback(async () => {
    const online = await mcpService.getDesktopCompanionStatus();
    setCompanionOnline(online);
    return online;
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    fetchStatus();
    setFeedback(null);
    setTokenInput('');
    refreshCompanion();
    const poll = setInterval(refreshCompanion, 4000);
    return () => clearInterval(poll);
  }, [isOpen, refreshCompanion]);

  const handleSaveToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) {
      setFeedback({ type: 'error', text: 'Please enter your li_at session cookie.' });
      return;
    }

    try {
      setIsLoading(true);
      setFeedback({ type: 'info', text: 'Encrypting and validating token in Zero-Trust Vault...' });
      const res = await mcpService.saveLinkedInToken(tokenInput.trim());
      setFeedback({ type: 'success', text: res.message || 'Session connected successfully!' });
      setTokenInput('');
      await fetchStatus();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Erro ao guardar token.' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogout = async () => {
    if (!window.confirm('Tens a certeza que pretendes terminar sessão e remover a ligação ao LinkedIn?')) {
      return;
    }

    try {
      setIsLoading(true);
      setFeedback({ type: 'info', text: 'A revogar credenciais e limpar sessão...' });
      const res = await mcpService.logoutLinkedIn();
      setFeedback({ type: 'success', text: res.message || 'Desconectado com sucesso.' });
      await fetchStatus();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Erro ao terminar sessão.' });
    } finally {
      setIsLoading(false);
    }
  };

  if (!isOpen) return null;

  const isConnected = authStatus?.connected;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          className="relative w-full max-w-2xl bg-[#0B0F19] border border-white/10 rounded-3xl shadow-2xl overflow-hidden flex flex-col"
        >
          {/* Header */}
          <div className="px-8 py-5 border-b border-white/10 flex items-center justify-between bg-white/[0.02]">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center border shadow-lg ${
                isConnected 
                  ? 'bg-green-500/10 border-green-500/30 text-green-400 shadow-green-500/10' 
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-400 shadow-amber-500/10'
              }`}>
                {isConnected ? <ShieldCheck size={22} /> : <ShieldAlert size={22} />}
              </div>
              <div>
                <h2 className="text-base font-black text-white uppercase tracking-wider flex items-center gap-2">
                  Gestão de Sessão LinkedIn
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-widest ${
                    isConnected ? 'bg-green-500/20 text-green-400 border border-green-500/30' : 'bg-red-500/20 text-red-400 border border-red-500/30'
                  }`}>
                    {isConnected ? 'Conectado' : 'Desconectado'}
                  </span>
                </h2>
                <p className="text-xs text-white/50">
                  {isConnected 
                    ? 'A tua conta está associada para busca de emprego e Auto-Fill de candidaturas.' 
                    : 'Liga a tua conta para permitir a pesquisa em tempo real e candidaturas diretas.'}
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-2 rounded-xl text-white/40 hover:text-white hover:bg-white/5 transition-all"
            >
              <X size={18} />
            </button>
          </div>

          {/* Feedback Banner */}
          {feedback && (
            <div className={`mx-8 mt-5 p-3.5 rounded-xl border flex items-center gap-3 text-xs font-medium ${
              feedback.type === 'success' ? 'bg-green-500/10 border-green-500/30 text-green-300' :
              feedback.type === 'error' ? 'bg-red-500/10 border-red-500/30 text-red-300' :
              'bg-blue-500/10 border-blue-500/30 text-blue-300'
            }`}>
              {feedback.type === 'success' && <CheckCircle2 size={16} className="text-green-400 shrink-0" />}
              {feedback.type === 'error' && <AlertCircle size={16} className="text-red-400 shrink-0" />}
              {feedback.type === 'info' && <RefreshCw size={16} className="text-blue-400 shrink-0 animate-spin" />}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Body */}
          <div className="p-8 space-y-6 overflow-y-auto max-h-[70vh]">
            
            {/* Status Card */}
            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/5 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-white/40 font-mono uppercase tracking-wider">Connection Status:</span>
                <span className="font-bold flex items-center gap-1.5 text-white">
                  <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-green-400 animate-pulse' : 'bg-red-400'}`} />
                  {isConnected ? 'Active & Ready' : 'Disconnected'}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-white/40 font-mono uppercase tracking-wider">Session Storage:</span>
                <span className="font-mono text-cyan-400">
                  {authStatus?.method === 'browser_profile' ? 'Shared Chrome Browser Profile' :
                   authStatus?.method === 'token' ? 'Zero-Trust Vault (li_at)' : 'None'}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-white/40 font-mono uppercase tracking-wider">Scraper & AutoFill Engine:</span>
                <span className={`font-mono ${authStatus?.engineReady ? 'text-green-400' : 'text-amber-400'}`}>
                  {authStatus?.engineReady ? 'Ready' : 'Standby'}
                </span>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-gradient-to-br from-cyan-950/30 to-blue-950/20 border border-cyan-500/30 space-y-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5 text-cyan-400">
                  <Chrome size={18} />
                  <h3 className="text-sm font-bold uppercase tracking-wider">1 clique — capturar li_at</h3>
                </div>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase border ${
                  companionOnline
                    ? 'bg-green-500/20 text-green-300 border-green-500/30'
                    : 'bg-amber-500/20 text-amber-200 border-amber-500/30'
                }`}>
                  {companionOnline ? 'Agente local ON' : 'Agente local OFF'}
                </span>
              </div>
              <p className="text-[10px] text-white/35 leading-relaxed">
                O Docker já corre o backend e o scraper headless. O agente na porta 3009 é só para abrir{' '}
                <strong className="text-white/50">Chrome no Windows</strong> e capturar o cookie — não vai para dentro do
                container.
              </p>
              {isConnected && companionOnline === false && (
                <p className="text-xs text-green-300/90 border border-green-500/25 rounded-xl px-3 py-2 leading-relaxed">
                  Sessão <strong>já ativa</strong> no vault — podes pesquisar vagas. O agente local só é preciso para{' '}
                  <strong>renovar</strong> o cookie com 1 clique (sem colar li_at).
                </p>
              )}
              {companionOnline && (
                <p className="text-xs text-cyan-300/90 border border-cyan-500/25 rounded-xl px-3 py-2">
                  Agente local ativo (porta 3009). Se viste <code className="text-white/60">EADDRINUSE</code> no terminal,
                  é porque já estava a correr — está OK.
                </p>
              )}
              <p className="text-xs text-white/70 leading-relaxed">
                Abre o Chrome, faz login no LinkedIn e o sistema <strong>copia o cookie sozinho</strong> para o vault, env e
                cookies.json.
                {companionOnline === false && !isConnected && (
                  <>
                    {' '}
                    Primeiro, no PC abre um terminal na pasta <code className="text-cyan-300">backend</code> e corre{' '}
                    <code className="text-cyan-300">npm run companion</code> — deixa essa janela aberta.
                  </>
                )}
                {companionOnline === false && isConnected && (
                  <>
                    {' '}
                    Para «Atualizar sessão (1 clique)»: <code className="text-cyan-300">npm run companion</code> na pasta{' '}
                    <code className="text-cyan-300">backend</code> (ou duplo-clique em{' '}
                    <code className="text-cyan-300">start-companion.bat</code>).
                  </>
                )}
              </p>

              <button
                type="button"
                onClick={handleOneClickCapture}
                disabled={isLoading || capturing || companionOnline === false}
                title={
                  companionOnline === false
                    ? 'Inicia o agente local (npm run companion) e este botão ativa.'
                    : undefined
                }
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-black text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(6,182,212,0.4)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {capturing ? <RefreshCw size={15} className="animate-spin text-black" /> : <Chrome size={16} />}
                <span>{capturing ? 'À espera do login no Chrome…' : isConnected ? 'Atualizar sessão (1 clique)' : 'Ligar LinkedIn (1 clique)'}</span>
              </button>

              <button
                type="button"
                onClick={handleNeuralHandshake}
                disabled={isLoading || capturing || !isConnected}
                className="w-full py-2.5 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white/80 text-xs font-bold transition-all flex items-center justify-center gap-2 disabled:opacity-40"
              >
                <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
                Revalidar sessão já guardada (MCP)
              </button>
            </div>

            {/* Option 2: li_at Cookie Input */}
            <form onSubmit={handleSaveToken} className="p-5 rounded-2xl bg-white/[0.02] border border-white/5 space-y-4">
              <div className="flex items-center gap-2.5 text-white/80">
                <Key size={18} className="text-green-400" />
                <h3 className="text-sm font-bold uppercase tracking-wider">Option 2: Direct li_at Cookie</h3>
              </div>
              <p className="text-xs text-white/50 leading-relaxed">
                In your browser, open LinkedIn, press <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white font-mono text-[10px]">F12</kbd> ➔ <strong>Application</strong> ➔ <strong>Cookies</strong> ➔ copy the value of <strong>li_at</strong>:
              </p>
              
              <div className="space-y-2">
                <input
                  type="password"
                  placeholder="AQED... paste your li_at cookie here"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-black/60 border border-white/10 text-white placeholder-white/30 text-xs font-mono focus:border-green-500/50 focus:outline-none transition-all"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading || !tokenInput.trim()}
                className="w-full py-2.5 rounded-xl bg-green-500 hover:bg-green-400 disabled:opacity-40 disabled:hover:bg-green-500 text-black text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 shadow-[0_0_15px_rgba(34,197,94,0.3)]"
              >
                {isLoading ? <RefreshCw size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                Save & Connect Session
              </button>
            </form>

            {/* Logout Section */}
            {isConnected && (
              <div className="pt-2 border-t border-white/5 flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-red-400 uppercase tracking-wider">Terminate Session</h4>
                  <p className="text-[11px] text-white/40">Clear saved cookies and disconnect the autonomous system.</p>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={isLoading}
                  className="px-4 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 text-xs font-bold transition-all flex items-center gap-2 cursor-pointer"
                >
                  <LogOut size={14} />
                  Disconnect (Logout)
                </button>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
