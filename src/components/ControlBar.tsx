import { useState } from 'react';
import { Play, Square, RefreshCw } from 'lucide-react';
import { useMeetingStore } from '../stores/meeting-store';
import { useAudioDevices } from '../hooks/useAudioDevices';
import { DemoMode } from './DemoMode';
import { StressTest } from './StressTest';

export function ControlBar() {
  const isRecording = useMeetingStore((s) => s.isRecording);
  const startMeeting = useMeetingStore((s) => s.startMeeting);
  const stopMeeting = useMeetingStore((s) => s.stopMeeting);

  const { devices, loading, refreshDevices } = useAudioDevices();
  const [selectedDevice, setSelectedDevice] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const handleStart = async () => {
    if (!window.copilot?.audio) return;
    setError(null);

    const deviceId = selectedDevice || devices.find((d) => d.isDefault)?.id || devices[0]?.id;
    if (!deviceId) {
      setError('No audio device found. Check your audio setup.');
      return;
    }

    try {
      if (deviceId === 'zoom-captions') {
        // Zoom Captions mode — no audio capture needed, just start transcription
        await window.copilot.transcript.start();
      } else {
        // Audio capture mode (ScreenCaptureKit or microphone)
        await window.copilot.audio.startCapture({
          systemAudioDeviceId: deviceId,
          sampleRate: 16000,
        });
        await window.copilot.transcript.start();
      }
      startMeeting();
    } catch (err) {
      await window.copilot.audio.stopCapture().catch(() => {});
      setError(err instanceof Error ? err.message : 'Failed to start');
    }
  };

  const handleStop = async () => {
    if (!window.copilot?.audio) return;
    try {
      // Stop transcription pipeline first (flushes remaining audio to Whisper)
      await window.copilot.transcript.stop();
      await window.copilot.audio.stopCapture();
      stopMeeting();
    } catch (err) {
      console.error('Failed to stop capture:', err);
    }
  };

  return (
    <div className="px-3 py-3 border-b border-white/[0.06]">
      {/* Device selector — hidden during recording (devices can't
          be changed mid-call). Removes a row of chrome from the
          UI's most-active state. */}
      {!isRecording && (
        <div className="flex items-center gap-2 mb-2">
          <select
            value={selectedDevice}
            onChange={(e) => setSelectedDevice(e.target.value)}
            disabled={loading}
            aria-label="Audio input device"
            className="flex-1 bg-white/5 border border-white/10 rounded px-2 py-1.5 text-xs text-white/80 outline-none focus:border-white/25 disabled:opacity-40 truncate"
          >
            {loading && <option value="">Loading devices...</option>}
            {!loading && devices.length === 0 && (
              <option value="">No audio devices found</option>
            )}
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} {d.isDefault ? '(Default)' : ''}
              </option>
            ))}
          </select>
          <button
            onClick={refreshDevices}
            className="icon-button"
            title="Refresh devices"
            aria-label="Refresh audio devices"
          >
            <RefreshCw size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Start/Stop button */}
      <button
        onClick={isRecording ? handleStop : handleStart}
        disabled={loading || (!isRecording && devices.length === 0)}
        className={`press-scale w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors duration-base ease-out-expo ${
          isRecording
            ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30 border border-red-500/30'
            : 'bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 border border-emerald-500/30'
        } disabled:opacity-30 disabled:cursor-not-allowed`}
      >
        {isRecording ? (
          <>
            <Square size={14} className="fill-current" />
            Stop Listening
          </>
        ) : (
          <>
            <Play size={14} className="fill-current" />
            Start Listening
          </>
        )}
      </button>

      {/* Error message */}
      {error && (
        <p className="mt-2 text-[11px] text-red-400/80 leading-snug">{error}</p>
      )}

      {/* Test paths — dev only. Demo (scripted) + Stress test (live AI). */}
      {import.meta.env.DEV && (
        <div className="mt-2 flex items-center justify-end gap-1.5">
          <StressTest variant="compact" />
          <DemoMode variant="compact" />
        </div>
      )}
    </div>
  );
}
