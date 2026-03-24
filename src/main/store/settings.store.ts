import Store from 'electron-store'
import { machineIdSync } from 'node-machine-id'
import type { Settings } from '../../types'
import { logger } from '../utils/logger'

const encryptionKey = machineIdSync(true)

const schema = {
  openaiApiKey: { type: 'string' as const, default: '' },
  companyName: { type: 'string' as const, default: '' },
  productDescription: { type: 'string' as const, default: '' },
  topObjections: { type: 'string' as const, default: '' },
  repName: { type: 'string' as const, default: '' },
  speakerMap: {
    type: 'object' as const,
    properties: {
      rep: { type: 'number' as const, default: 0 },
      prospect: { type: 'number' as const, default: 1 }
    },
    default: { rep: 0, prospect: 1 }
  },
  isFirstRun: { type: 'boolean' as const, default: true }
}

const store = new Store<Settings>({
  name: 'settings',
  encryptionKey,
  schema
})

export function getSettings(): Settings {
  try {
    return {
      openaiApiKey: store.get('openaiApiKey'),
      companyName: store.get('companyName'),
      productDescription: store.get('productDescription'),
      topObjections: store.get('topObjections'),
      repName: store.get('repName'),
      speakerMap: store.get('speakerMap'),
      isFirstRun: store.get('isFirstRun')
    }
  } catch (err) {
    logger.error({ err: String(err) }, 'Failed to read settings')
    throw err
  }
}

export function saveSettings(partial: Partial<Settings>): void {
  try {
    for (const [key, value] of Object.entries(partial)) {
      store.set(key as keyof Settings, value)
    }
    logger.info({ keys: Object.keys(partial) }, 'Settings saved')
  } catch (err) {
    logger.error({ err: String(err) }, 'Failed to save settings')
    throw err
  }
}
