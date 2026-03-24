import React, { useState, useEffect } from 'react'
import { useCopilotStore } from '../../store/copilot.store'

export const SettingsPanel: React.FC = () => {
  const setShowSettings = useCopilotStore((s) => s.setShowSettings)
  const [form, setForm] = useState({
    openaiApiKey: '',
    companyName: '',
    productDescription: '',
    repName: '',
    topObjections: '',
    speakerMap: { rep: 0, prospect: 1 }
  })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    const loadSettings = async (): Promise<void> => {
      try {
        const settings = await window.copilot.getSettings()
        setForm({
          openaiApiKey: settings.openaiApiKey,
          companyName: settings.companyName,
          productDescription: settings.productDescription,
          repName: settings.repName,
          topObjections: settings.topObjections,
          speakerMap: settings.speakerMap
        })
      } catch {
        // settings may not be available
      }
    }
    loadSettings()
  }, [])

  const handleChange = (field: string, value: string): void => {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  const handleSwapSpeakers = (): void => {
    setForm((prev) => ({
      ...prev,
      speakerMap: {
        rep: prev.speakerMap.prospect,
        prospect: prev.speakerMap.rep
      }
    }))
  }

  const handleSave = async (): Promise<void> => {
    setSaving(true)
    try {
      await window.copilot.saveSettings(form)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch {
      // handle error
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center">
      <div className="bg-slate-800 rounded-xl w-full max-w-md max-h-[90vh] overflow-y-auto m-4 p-6">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-lg font-bold text-white">Settings</h2>
          <button
            onClick={() => setShowSettings(false)}
            className="text-slate-400 hover:text-white"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">OpenAI API Key</label>
            <input
              type="password"
              value={form.openaiApiKey}
              onChange={(e) => handleChange('openaiApiKey', e.target.value)}
              className="w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
            />
            <p className="text-[10px] text-slate-500 mt-1">
              Powers both Whisper transcription and GPT-4o suggestions
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">Company Name</label>
            <input
              type="text"
              value={form.companyName}
              onChange={(e) => handleChange('companyName', e.target.value)}
              className="w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">Your Name</label>
            <input
              type="text"
              value={form.repName}
              onChange={(e) => handleChange('repName', e.target.value)}
              className="w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">Product Description</label>
            <textarea
              value={form.productDescription}
              onChange={(e) => handleChange('productDescription', e.target.value)}
              className="w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500 h-20 resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">Top Objections</label>
            <textarea
              value={form.topObjections}
              onChange={(e) => handleChange('topObjections', e.target.value)}
              className="w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500 h-20 resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-2">Speaker Map</label>
            <div className="flex items-center gap-3 bg-slate-700/50 rounded-lg p-3">
              <div className="text-xs text-slate-300">
                <div>You = Speaker {form.speakerMap.rep}</div>
                <div>Prospect = Speaker {form.speakerMap.prospect}</div>
              </div>
              <button
                onClick={handleSwapSpeakers}
                className="ml-auto text-xs bg-slate-600 hover:bg-slate-500 text-white px-3 py-1 rounded transition-colors"
              >
                Swap
              </button>
            </div>
          </div>

          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-800 text-white font-semibold py-2.5 px-4 rounded-lg text-sm transition-colors"
          >
            {saved ? 'Saved!' : saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  )
}
