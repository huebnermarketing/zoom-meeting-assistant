import React, { useEffect } from 'react'
import { Sidebar } from './components/Sidebar/Sidebar'
import { FirstRunSetup } from './components/Settings/FirstRunSetup'
import { SettingsPanel } from './components/Settings/SettingsPanel'
import { useCopilotStore } from './store/copilot.store'
import { useIPC } from './hooks/useIPC'

const App: React.FC = () => {
  const isFirstRun = useCopilotStore((s) => s.isFirstRun)
  const showSettings = useCopilotStore((s) => s.showSettings)
  const setIsFirstRun = useCopilotStore((s) => s.setIsFirstRun)

  useIPC()

  useEffect(() => {
    const checkFirstRun = async (): Promise<void> => {
      try {
        const settings = await window.copilot.getSettings()
        setIsFirstRun(settings.isFirstRun)
      } catch {
        // default to first run
      }
    }
    checkFirstRun()
  }, [setIsFirstRun])

  if (isFirstRun) {
    return <FirstRunSetup />
  }

  return (
    <>
      <Sidebar />
      {showSettings && <SettingsPanel />}
    </>
  )
}

export default App
