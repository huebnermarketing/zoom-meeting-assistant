import { useState, useEffect } from 'react';
import { X, Eye, EyeOff, Save, Upload, FileText, Trash2, Loader2, CheckCircle2, AlertCircle, Globe, User, Sparkles, ChevronDown, ChevronUp, Pencil } from 'lucide-react';
import type { AppSettings, PdfKnowledgeStatus } from '../types';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function SettingsModal({ isOpen, onClose }: SettingsModalProps) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [openaiKey, setOpenaiKey] = useState('');
  const [tavilyKey, setTavilyKey] = useState('');
  const [showOpenaiKey, setShowOpenaiKey] = useState(false);
  const [showTavilyKey, setShowTavilyKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  // PDF upload state
  const [pdfStatus, setPdfStatus] = useState<PdfKnowledgeStatus | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // System prompt editor state
  const [defaultSystemPrompt, setDefaultSystemPrompt] = useState<string>('');
  const [systemPromptDraft, setSystemPromptDraft] = useState<string>('');
  const [systemPromptOpen, setSystemPromptOpen] = useState<boolean>(false);
  const [isEditingPrompt, setIsEditingPrompt] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen && window.copilot?.settings) {
      window.copilot.settings.get().then((s) => {
        setSettings(s);
        setSystemPromptDraft(s.customSystemPrompt ?? '');
      });
      window.copilot.knowledge.getStatus().then((s) => setPdfStatus(s));

      // Load saved API keys into input fields
      window.copilot.settings.getApiKey('openai').then((k) => { if (k) setOpenaiKey(k); });
      window.copilot.settings.getApiKey('tavily').then((k) => { if (k) setTavilyKey(k); });

      // Fetch read-only default system prompt for "Reset to default" + placeholder
      window.copilot.settings.getDefaultSystemPrompt().then((p) => setDefaultSystemPrompt(p));
    }
  }, [isOpen]);

  // Subscribe to live indexing progress + status snapshots.
  // Always active (even when modal closed) so the in-flight upload state
  // is fresh when the user reopens the panel.
  useEffect(() => {
    if (!window.copilot?.knowledge) return;

    const unsubProgress = window.copilot.knowledge.onProgress(({ fileId, current, total }) => {
      setPdfStatus((prev) => {
        if (!prev) return prev;
        const fileExists = prev.files.some((f) => f.id === fileId);
        // Defensive: if a progress event arrives before its status-changed
        // snapshot (rare cross-channel race), refetch full status so the new
        // file row appears in the list. The next progress event will land.
        if (!fileExists) {
          window.copilot?.knowledge.getStatus().then((s) => setPdfStatus(s));
          return prev;
        }
        const files = prev.files.map((f) =>
          f.id === fileId
            ? { ...f, status: 'indexing' as const, progress: { current, total } }
            : f
        );
        return { ...prev, files };
      });
    });

    const unsubStatus = window.copilot.knowledge.onStatusChange((status) => {
      setPdfStatus(status);
    });

    return () => {
      unsubProgress();
      unsubStatus();
    };
  }, []);

  if (!isOpen || !settings) return null;

  const handleSave = async () => {
    if (!window.copilot?.settings) return;
    setSaving(true);
    try {
      // Treat empty/whitespace as "use default"
      const promptToSave = systemPromptDraft.trim().length > 0 ? systemPromptDraft : null;

      await window.copilot.settings.set({
        sidebarSide: 'right',
        sidebarWidth: settings.sidebarWidth,
        opacity: settings.opacity,
        temperature: settings.temperature,
        autoScroll: settings.autoScroll,
        questionSensitivity: settings.questionSensitivity,
        webSearchEnabled: settings.webSearchEnabled,
        zoomDisplayName: settings.zoomDisplayName,
        customSystemPrompt: promptToSave,
      });

      if (openaiKey.trim()) await window.copilot.settings.setApiKey('openai', openaiKey.trim());
      if (tavilyKey.trim()) await window.copilot.settings.setApiKey('tavily', tavilyKey.trim());

      setSaved(true);
      setIsEditingPrompt(false);
      // Auto-close the settings panel after a short confirmation flash
      setTimeout(() => {
        setSaved(false);
        onClose();
      }, 600);
    } catch (err) {
      console.error('Failed to save settings:', err);
    } finally {
      setSaving(false);
    }
  };

  const handlePdfUpload = async () => {
    setUploading(true);
    setUploadError(null);

    try {
      // Opens native file dialog from main process, uploads + indexes
      const status = await window.copilot.knowledge.uploadPdf();
      setPdfStatus(status);

      if (status.status === 'error') {
        setUploadError(status.error || 'Upload failed');
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveFile = async (fileId?: string) => {
    try {
      await window.copilot.knowledge.remove(fileId);
      // Refresh status after removal
      const status = await window.copilot.knowledge.getStatus();
      setPdfStatus(status);
      setUploadError(null);
    } catch (err) {
      console.error('Failed to remove file:', err);
    }
  };


  const updateSetting = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setSettings((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const isPdfReady = pdfStatus?.status === 'ready' && pdfStatus.isUploaded;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center pt-8">
      <div className="bg-surface-overlay border border-white/10 rounded-xl w-[360px] max-h-[90vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <h2 className="text-sm font-semibold text-white/80">Settings</h2>
          <button onClick={onClose} className="p-1 rounded hover:bg-white/10 text-white/40 hover:text-white/70 transition-colors">
            <X size={15} />
          </button>
        </div>

        <div className="p-4 space-y-5">
          {/* OpenAI Key — only key needed for the active pipeline */}
          <section>
            <label className="block text-xs font-medium text-white/50 mb-1.5">
              OpenAI API Key
              <span className="ml-1 text-blue-400/60">(AI Suggestions)</span>
            </label>
            <div className="flex items-center gap-1">
              <input
                type={showOpenaiKey ? 'text' : 'password'}
                value={openaiKey}
                onChange={(e) => setOpenaiKey(e.target.value)}
                placeholder="sk-..."
                className="flex-1 bg-white/5 border border-white/10 rounded px-2.5 py-1.5 text-xs text-white/80 placeholder:text-white/20 outline-none focus:border-white/25 font-mono"
              />
              <button onClick={() => setShowOpenaiKey(!showOpenaiKey)} className="p-1.5 rounded hover:bg-white/10 text-white/30 transition-colors">
                {showOpenaiKey ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </div>
            <p className="mt-1 text-[10px] text-white/25 leading-snug">
              Powers AI response suggestions and PDF knowledge indexing.
            </p>
          </section>

          {/* Zoom Display Name */}
          <section>
            <label className="flex items-center gap-1.5 text-xs font-medium text-white/50 mb-1.5">
              <User size={13} className="text-emerald-400/60" />
              Zoom Display Name
              <span className="ml-0.5 text-emerald-400/60">(Speaker ID)</span>
            </label>
            <input
              type="text"
              value={settings.zoomDisplayName ?? ''}
              onChange={(e) => updateSetting('zoomDisplayName', e.target.value || null)}
              placeholder="Auto-detected from macOS..."
              className="w-full bg-white/5 border border-white/10 rounded px-2.5 py-1.5 text-xs text-white/80 placeholder:text-white/20 outline-none focus:border-white/25"
            />
            <p className="mt-1 text-[10px] text-white/20 leading-snug">
              Your Zoom display name — used to label your speech as "You" in the transcript.
              Leave blank to auto-detect from your macOS account name.
            </p>
          </section>

          {/* Temperature — controls LLM creativity for AI suggestions */}
          <section>
            <div className="flex items-baseline justify-between mb-1.5">
              <label className="block text-xs font-medium text-white/50">
                Temperature — {Math.round((settings.temperature ?? 0.3) * 100)}%
              </label>
              <span className="text-[10px] text-white/35">Optimal: 30–50%</span>
            </div>
            <input
              type="range" min={0} max={100}
              value={Math.round((settings.temperature ?? 0.3) * 100)}
              onChange={(e) => updateSetting('temperature', parseInt(e.target.value) / 100)}
              className="w-full h-1 bg-white/10 rounded-full appearance-none cursor-pointer
                [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3
                [&::-webkit-slider-thumb]:bg-white/60 [&::-webkit-slider-thumb]:rounded-full"
              aria-label="LLM temperature for AI suggestions"
            />
            <p className="mt-1 text-[10px] text-white/35 leading-snug">
              Lower values produce more focused, deterministic answers. Higher values make replies more varied. We recommend 30–50% for sales calls.
            </p>
          </section>

          {/* ── Knowledge Base (Multi-File) ── */}
          <section>
            <label className="block text-xs font-medium text-white/50 mb-1.5">
              Product Knowledge
              <span className="ml-1 text-purple-400/60">(PDF, TXT, MD)</span>
            </label>

            {/* ── List of uploaded files ── */}
            {pdfStatus?.files && pdfStatus.files.length > 0 && (
              <div className="space-y-1.5 mb-2">
                {pdfStatus.files.map((file) => {
                  const isIndexing = file.status === 'indexing';
                  const cur = file.progress?.current ?? 0;
                  const tot = file.progress?.total ?? Math.max(file.chunkCount, 1);
                  const pct = tot > 0 ? Math.min(100, Math.round((cur / tot) * 100)) : 0;

                  return (
                    <div
                      key={file.id}
                      className={`rounded-lg p-2.5 border transition-colors ${
                        isIndexing
                          ? 'bg-blue-500/5 border-blue-500/25'
                          : 'bg-emerald-500/5 border-emerald-500/20'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <div
                          className={`mt-0.5 p-1 rounded ${
                            isIndexing ? 'bg-blue-500/10' : 'bg-emerald-500/10'
                          }`}
                        >
                          <FileText
                            size={12}
                            className={isIndexing ? 'text-blue-400' : 'text-emerald-400'}
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] font-medium text-white/80 truncate">
                            {file.fileName}
                          </p>

                          {isIndexing ? (
                            <>
                              <div className="flex items-center gap-1 mt-0.5">
                                <Loader2 size={9} className="text-blue-400 animate-spin" />
                                <span className="text-[9px] text-blue-400/80 tabular-nums">
                                  Indexing… {cur} / {tot} chunks ({pct}%)
                                </span>
                              </div>
                              <div
                                className="mt-1 h-[2px] w-full bg-white/5 rounded-full overflow-hidden"
                                role="progressbar"
                                aria-label={`Indexing ${file.fileName}`}
                                aria-valuemin={0}
                                aria-valuemax={tot}
                                aria-valuenow={cur}
                              >
                                <div
                                  className="h-full bg-blue-400/60 transition-[width] duration-fast ease-out-expo"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="flex items-center gap-1 mt-0.5">
                                <CheckCircle2 size={9} className="text-emerald-400" />
                                <span className="text-[9px] text-emerald-400/80">
                                  Indexed & ready — {file.chunkCount} chunks
                                </span>
                              </div>
                              <p className="text-[9px] text-white/20 mt-0.5">
                                Uploaded {new Date(file.uploadedAt).toLocaleDateString()}
                              </p>
                            </>
                          )}
                        </div>
                        <button
                          onClick={() => !isIndexing && handleRemoveFile(file.id)}
                          disabled={isIndexing}
                          className="p-1 rounded hover:bg-red-500/10 text-white/20 hover:text-red-400 disabled:opacity-25 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-white/20 transition-colors"
                          title={isIndexing ? 'Cannot remove during indexing' : 'Remove file'}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {/* Summary + Remove All */}
                <div className="flex items-center justify-between px-1 pt-1">
                  <span className="text-[9px] text-white/30">
                    {pdfStatus.files.length} file{pdfStatus.files.length > 1 ? 's' : ''} — {pdfStatus.chunkCount || 0} total chunks indexed
                  </span>
                  {pdfStatus.files.length > 1 && (
                    <button
                      onClick={() => handleRemoveFile()}
                      className="text-[9px] text-red-400/50 hover:text-red-400 transition-colors"
                    >
                      Remove all
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* ── Upload Area (always visible to add more) ── */}
            <div
              onClick={() => !uploading && handlePdfUpload()}
              className={`relative border-2 border-dashed rounded-lg p-3 text-center cursor-pointer transition-colors ${
                uploading
                  ? 'border-white/10 bg-white/[0.02] cursor-wait opacity-60'
                  : 'border-white/10 hover:border-white/20 hover:bg-white/[0.02]'
              }`}
            >
              <div className="space-y-1.5">
                <Upload size={18} className="mx-auto text-white/20" />
                <p className="text-[11px] text-white/40">
                  {uploading
                    ? 'Indexing in progress…'
                    : pdfStatus?.files && pdfStatus.files.length > 0
                      ? '+ Add more files'
                      : 'Upload your sales playbook or product knowledge'}
                </p>
                <p className="text-[10px] text-white/15">
                  PDF, TXT, or MD files. Select multiple at once. AI will search all files for answers.
                </p>
              </div>
            </div>

            {/* Upload Error */}
            {uploadError && (
              <div className="flex items-start gap-1.5 mt-2 p-2 bg-red-500/5 border border-red-500/20 rounded">
                <AlertCircle size={12} className="text-red-400 mt-0.5 flex-shrink-0" />
                <p className="text-[10px] text-red-400/80 leading-snug">{uploadError}</p>
              </div>
            )}

            <p className="mt-2 text-[10px] text-white/20 leading-snug">
              Upload PDFs with your product info, pricing, features, and objection responses.
              The AI will search all documents during calls to give grounded suggestions.
            </p>
          </section>

          {/* ── Web Search Fallback ── */}
          <section>
            <div className="flex items-center justify-between mb-2">
              <label className="flex items-center gap-1.5 text-xs font-medium text-white/50">
                <Globe size={13} className="text-sky-400/60" />
                Web Search Fallback
                <span className="ml-0.5 text-sky-400/60">(Tavily)</span>
              </label>
              {/* Toggle */}
              <button
                onClick={() => updateSetting('webSearchEnabled', !settings.webSearchEnabled)}
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none ${
                  settings.webSearchEnabled ? 'bg-sky-500/70' : 'bg-white/10'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    settings.webSearchEnabled ? 'translate-x-4' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <p className="text-[10px] text-white/20 leading-snug mb-2">
              When your PDF has no relevant answer, the AI will automatically search the web
              using Tavily. Results are clearly labelled "Web Search" in suggestions.
            </p>

            {settings.webSearchEnabled && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1">
                  <input
                    type={showTavilyKey ? 'text' : 'password'}
                    value={tavilyKey}
                    onChange={(e) => setTavilyKey(e.target.value)}
                    placeholder="tvly-..."
                    className="flex-1 bg-white/5 border border-white/10 rounded px-2.5 py-1.5 text-xs text-white/80 placeholder:text-white/20 outline-none focus:border-white/25 font-mono"
                  />
                  <button
                    onClick={() => setShowTavilyKey(!showTavilyKey)}
                    className="p-1.5 rounded hover:bg-white/10 text-white/30 transition-colors"
                  >
                    {showTavilyKey ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </div>
                <p className="text-[10px] text-white/20 leading-snug">
                  Get a free Tavily API key at{' '}
                  <span className="text-sky-400/60">tavily.com</span>.
                  Free tier: 1,000 searches/month.
                </p>
              </div>
            )}
          </section>

          {/* ── AI Behavior — Editable System Prompt ── */}
          <section className="border-t border-white/5 pt-4">
            <button
              type="button"
              onClick={() => setSystemPromptOpen((o) => !o)}
              className="w-full flex items-center justify-between text-left"
            >
              <label className="flex items-center gap-1.5 text-xs font-medium text-white/50 cursor-pointer">
                <Sparkles size={13} className="text-violet-400/60" />
                AI Behavior — System Prompt
                {settings.customSystemPrompt && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-300 border border-violet-500/25">
                    custom
                  </span>
                )}
              </label>
              {systemPromptOpen ? (
                <ChevronUp size={14} className="text-white/30" />
              ) : (
                <ChevronDown size={14} className="text-white/30" />
              )}
            </button>

            {systemPromptOpen && (
              <div className="mt-2 space-y-2">
                <p className="text-[10px] text-white/25 leading-snug">
                  System prompt used for AI suggestions. Click Edit to modify. Changes apply
                  to the next AI suggestion (mid-call too).
                </p>

                <textarea
                  value={
                    isEditingPrompt
                      ? systemPromptDraft
                      : (settings.customSystemPrompt ?? defaultSystemPrompt)
                  }
                  onChange={(e) => setSystemPromptDraft(e.target.value)}
                  readOnly={!isEditingPrompt}
                  placeholder={defaultSystemPrompt || 'Loading default prompt...'}
                  spellCheck={false}
                  className={`w-full h-64 border rounded p-2.5 text-[11px] placeholder:text-white/20 outline-none font-mono leading-relaxed resize-y scrollbar-thin transition-colors ${
                    isEditingPrompt
                      ? 'bg-white/[0.05] border-violet-500/40 text-white/90 focus:border-violet-500/60'
                      : 'bg-white/[0.02] border-white/5 text-white/55 cursor-default'
                  }`}
                />

                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-white/25 tabular-nums">
                    {(isEditingPrompt
                      ? systemPromptDraft
                      : (settings.customSystemPrompt ?? defaultSystemPrompt)
                    ).length.toLocaleString()}{' '}
                    chars
                    {isEditingPrompt && systemPromptDraft.trim().length === 0 && (
                      <span className="ml-2 text-violet-400/60">→ using default</span>
                    )}
                  </span>

                  {isEditingPrompt ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSystemPromptDraft(settings.customSystemPrompt ?? '');
                        setIsEditingPrompt(false);
                      }}
                      className="flex items-center gap-1 text-[10px] text-white/40 hover:text-white/70 transition-colors"
                      title="Discard edits"
                    >
                      <X size={10} />
                      Cancel
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSystemPromptDraft(
                          settings.customSystemPrompt ?? defaultSystemPrompt
                        );
                        setIsEditingPrompt(true);
                      }}
                      disabled={!defaultSystemPrompt}
                      className="flex items-center gap-1 text-[10px] text-violet-300/80 hover:text-violet-200 disabled:opacity-30 transition-colors"
                      title="Edit the system prompt"
                    >
                      <Pencil size={10} />
                      Edit
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-white/10">
          <button onClick={onClose} className="px-3 py-1.5 rounded text-xs text-white/40 hover:text-white/60 hover:bg-white/5 transition-colors">
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-white/10 text-white/70 hover:bg-white/15 disabled:opacity-40 transition-colors"
          >
            <Save size={12} />
            {saved ? 'Saved!' : saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
