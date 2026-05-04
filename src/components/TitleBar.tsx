import { useState, useEffect } from 'react';
import { Minus, Settings, X, Circle } from 'lucide-react';
import { useMeetingStore } from '../stores/meeting-store';
import wordmarkUrl from '../assets/echo-iq-wordmark.png';

export function TitleBar({ onOpenSettings }: { onOpenSettings: () => void }) {
  const isRecording = useMeetingStore((s) => s.isRecording);
  const meetingStartTime = useMeetingStore((s) => s.meetingStartTime);
  const [elapsed, setElapsed] = useState('00:00:00');

  // Timer: update every second while recording
  useEffect(() => {
    if (!isRecording || !meetingStartTime) {
      setElapsed('00:00:00');
      return;
    }

    const tick = () => {
      const diff = Date.now() - meetingStartTime;
      const hrs = Math.floor(diff / 3600000);
      const mins = Math.floor((diff % 3600000) / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      setElapsed(
        `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
      );
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [isRecording, meetingStartTime]);

  const handleMinimize = () => window.copilot?.window.minimize();
  const handleClose = () => window.close();

  return (
    <div
      className="titlebar flex items-center justify-between px-3 py-2 select-none border-b border-white/[0.06]"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      {/* Left: recording indicator + timer */}
      <div className="flex items-center gap-2">
        {isRecording && (
          <Circle
            size={8}
            className="cursor-fade"
            style={{ color: 'var(--state-stop)', fill: 'var(--state-stop)' }}
            aria-hidden="true"
          />
        )}
        <span className="t-mono text-role-secondary" aria-label="Meeting elapsed time">
          {elapsed}
        </span>
      </div>

      {/* Center: app wordmark — Echo IQ logo (icon + text). Height tuned to
          sit visually balanced with the timer text on the left and the
          window-control icons on the right. Transparent background so it
          inherits the dark titlebar surface. */}
      <img
        src={wordmarkUrl}
        alt="Echo IQ"
        className="h-9 w-auto select-none pointer-events-none"
        draggable={false}
      />


      {/* Right: window controls */}
      <div
        className="flex items-center gap-1"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <button
          onClick={onOpenSettings}
          className="icon-button"
          title="Settings"
          aria-label="Open settings"
        >
          <Settings size={14} aria-hidden="true" />
        </button>
        <button
          onClick={handleMinimize}
          className="icon-button"
          title="Minimize"
          aria-label="Minimize window"
        >
          <Minus size={14} aria-hidden="true" />
        </button>
        <button
          onClick={handleClose}
          className="icon-button icon-button-danger"
          title="Close"
          aria-label="Close window"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
