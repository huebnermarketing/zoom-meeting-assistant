/**
 * useAudioDevices — Enumerate audio devices on mount
 * useVolume — Subscribe to real-time volume levels from main process
 */

import { useState, useEffect } from 'react';
import { useMeetingStore } from '../stores/meeting-store';
import type { AudioDeviceInfo } from '../types';

export function useAudioDevices() {
  const [devices, setDevices] = useState<AudioDeviceInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshDevices = async () => {
    if (!window.copilot?.audio) return;
    setLoading(true);
    setError(null);
    try {
      const result = await window.copilot.audio.getDevices();
      setDevices(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to list audio devices');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshDevices();
  }, []);

  return { devices, loading, error, refreshDevices };
}

export function useVolume(): void {
  const setVolume = useMeetingStore((s) => s.setVolume);

  useEffect(() => {
    if (!window.copilot?.audio) return;

    const unsub = window.copilot.audio.onVolumeLevel((level) => {
      setVolume(level);
    });

    return unsub;
  }, [setVolume]);
}
