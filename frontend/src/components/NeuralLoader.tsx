interface NeuralLoaderProps {
  loading: boolean;
  message?: string;
  subMessage?: string;
}

/** Zero animation libraries — avoids Rolldown TDZ / WebGL issues in isolated chunks. */
export default function NeuralLoader({
  loading,
  message = 'A carregar',
  subMessage = 'Aguarda um momento…',
}: NeuralLoaderProps) {
  if (!loading) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-[#050505]/95 backdrop-blur-md flex flex-col items-center justify-center"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex flex-col items-center gap-8 px-6">
        <div
          className="w-16 h-16 rounded-full border-2 border-green-500/25 border-t-green-400 animate-spin"
          aria-hidden
        />
        <div className="text-center space-y-2 max-w-md">
          <p className="text-base font-black text-white uppercase tracking-[0.2em]">{message}</p>
          <p className="text-[10px] font-bold text-white/40 uppercase tracking-wider animate-pulse">
            {subMessage}
          </p>
        </div>
      </div>
    </div>
  );
}
