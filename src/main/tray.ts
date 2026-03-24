import { Tray, Menu, app, nativeImage } from 'electron'
import { join } from 'path'
import { logger } from './utils/logger'
import { getMainWindow } from './windows'

let tray: Tray | null = null

export function createTray(): void {
  try {
    const iconPath = app.isPackaged
      ? join(process.resourcesPath, 'icon.png')
      : join(__dirname, '../../resources/icon.png')

    const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
    tray = new Tray(icon)

    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Show Copilot',
        click: () => {
          const win = getMainWindow()
          if (win) {
            win.show()
            win.focus()
          }
        }
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          app.quit()
        }
      }
    ])

    tray.setContextMenu(contextMenu)
    tray.setToolTip('Sales Copilot')

    logger.info({}, 'System tray created')
  } catch (err) {
    logger.error({ err: String(err) }, 'Failed to create tray')
  }
}
