import { useState } from 'react';
import { TitleBar } from './components/TitleBar';
import { StatusBar } from './components/StatusBar';
import { ControlBar } from './components/ControlBar';
import { TranscriptPanel } from './components/TranscriptPanel';
import { SettingsModal } from './components/SettingsModal';
import { useTranscript } from './hooks/useTranscript';
import { useSuggestions } from './hooks/useSuggestions';
import { useVolume } from './hooks/useAudioDevices';

export default function App() {
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Wire IPC events into Zustand store
  useTranscript();
  useSuggestions();
  useVolume();

  return (
    <div className="h-screen flex flex-col bg-surface-base text-role-primary overflow-hidden">
      {/* Custom titlebar — draggable region */}
      <TitleBar onOpenSettings={() => setSettingsOpen(true)} />

      {/* Audio levels + connection status */}
      <StatusBar />

      {/* Start/stop + device selection */}
      <ControlBar />

      {/* Main content: ChatGPT-style conversation thread */}
      <div className="flex-1 flex flex-col min-h-0">
        {/* Inline conversation: transcript + AI suggestions interleaved (ChatGPT-style) */}
        <TranscriptPanel />
      </div>

      {/* Settings modal overlay */}
      <SettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
