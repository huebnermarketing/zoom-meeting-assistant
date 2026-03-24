import React, { useState } from 'react'
import { useCopilotStore } from '../../store/copilot.store'

export const FirstRunSetup: React.FC = () => {
  const setIsFirstRun = useCopilotStore((s) => s.setIsFirstRun)
  const [form, setForm] = useState({
    openaiApiKey: '',
    companyName: '',
    productDescription: '',
    repName: '',
    topObjections: ''
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const handleChange = (field: string, value: string): void => {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  const handleSave = async (): Promise<void> => {
    if (!form.openaiApiKey.trim() || !form.companyName.trim() || !form.repName.trim()) {
      setError('Please fill in all required fields')
      return
    }

    setSaving(true)
    setError('')

    try {
      await window.copilot.saveSettings({
        ...form,
        isFirstRun: false,
        speakerMap: { rep: 0, prospect: 1 }
      })
      setIsFirstRun(false)
    } catch (err) {
      setError(`Failed to save settings: ${String(err)}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-white mb-2">Set up your Sales Copilot</h1>
          <p className="text-sm text-slate-400">Enter your details to get started. All data stays on your machine.</p>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">
              OpenAI API Key <span className="text-red-400">*</span>
            </label>
            <input
              type="password"
              value={form.openaiApiKey}
              onChange={(e) => handleChange('openaiApiKey', e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              placeholder="Enter your OpenAI API key"
            />
            <p className="text-[10px] text-slate-500 mt-1">
              Used for both transcription (Whisper) and AI suggestions (GPT-4o)
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">
              Company Name <span className="text-red-400">*</span>
            </label>
            <input
              type="text"
              value={form.companyName}
              onChange={(e) => handleChange('companyName', e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              placeholder="Your company name"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">
              Your Name <span className="text-red-400">*</span>
            </label>
            <input
              type="text"
              value={form.repName}
              onChange={(e) => handleChange('repName', e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              placeholder="Your name"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">Product Description</label>
            <textarea
              value={form.productDescription}
              onChange={(e) => handleChange('productDescription', e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 h-20 resize-none"
              placeholder="Brief description of your product/service"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">Top Objections</label>
            <textarea
              value={form.topObjections}
              onChange={(e) => handleChange('topObjections', e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 h-20 resize-none"
              placeholder="Common objections you hear (one per line)"
            />
          </div>

          {error && <p className="text-xs text-red-400">{error}</p>}

          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-800 disabled:opacity-50 text-white font-semibold py-2.5 px-4 rounded-lg text-sm transition-colors"
          >
            {saving ? 'Saving...' : 'Save and Start'}
          </button>
        </div>
      </div>
    </div>
  )
}
