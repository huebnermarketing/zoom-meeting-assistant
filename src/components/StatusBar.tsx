import { useMeetingStore } from '../stores/meeting-store';
import { Volume2, WifiOff, AlertTriangle, Check, Minus } from 'lucide-react';

type LevelState = 'clipping' | 'good' | 'quiet';

function getLevelState(v: number): LevelState {
  if (v > 0.8) return 'clipping';
  if (v > 0.4) return 'good';
  return 'quiet';
}

const LEVEL_CONFIG: Record<LevelState, { color: string; label: string }> = {
  clipping: { color: 'var(--state-stop)', label: 'Clipping' },
  good: { color: 'var(--state-go)', label: 'Good level' },
  quiet: { color: 'var(--state-warn)', label: 'Quiet' },
};

export function StatusBar() {
  const clientVolume = useMeetingStore((s) => s.clientVolume);
  const isRecording = useMeetingStore((s) => s.isRecording);

  const level = getLevelState(clientVolume);
  const cfg = LEVEL_CONFIG[level];
  const LevelIcon =
    level === 'clipping' ? AlertTriangle : level === 'good' ? Check : Minus;

  return (
    <div className="flex items-center gap-3 px-3 py-2 border-b border-white/[0.06] bg-white/[0.02]">
      {/* Client audio level meter — color + icon dual-encoded for color-blind a11y */}
      <div className="flex items-center gap-2 flex-1">
        <Volume2 size={13} className="text-role-muted shrink-0" aria-hidden="true" />
        <span className="t-eyebrow text-role-muted w-10 shrink-0">Client</span>
        <div
          className={`relative flex-1 h-1.5 bg-white/10 rounded-full overflow-hidden ${
            isRecording && clientVolume < 0.05 ? 'meter-shimmer' : ''
          }`}
          role="meter"
          aria-label={`Client audio level: ${cfg.label}`}
          aria-valuenow={Math.round(Math.min(100, clientVolume * 100))}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full transition-[width] duration-fast ease-out-expo"
            style={{
              width: `${Math.min(100, clientVolume * 100)}%`,
              backgroundColor: cfg.color,
            }}
          />
        </div>
        <LevelIcon
          size={11}
          className="shrink-0"
          style={{ color: cfg.color }}
          aria-hidden="true"
        />
      </div>

      {/* Connection indicator — pulsing green dot when LIVE so the
          rep is never confused about whether captures are running. */}
      <div className="flex items-center gap-1.5" role="status" aria-live="polite">
        {isRecording ? (
          <span
            className="inline-block w-2 h-2 live-pulse"
            style={{ background: 'var(--state-go)' }}
            aria-hidden="true"
          />
        ) : (
          <WifiOff size={12} className="text-role-disabled" aria-hidden="true" />
        )}
        <span
          className="t-eyebrow"
          style={{
            color: isRecording ? 'var(--state-go)' : 'var(--text-muted)',
          }}
        >
          {isRecording ? 'Live' : 'Idle'}
        </span>
      </div>
    </div>
  );
}
