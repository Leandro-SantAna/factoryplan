import { join } from 'node:path'
import { app, BrowserWindow, shell } from 'electron'
import { configureDataPaths } from './paths'
import { registerIpc } from './ipc'
import { setupUpdater } from './updater'
import { closeAll, p2p, startBackgroundSync, startBackupTimer } from './store/workspaces'

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#121418',
    title: 'FactoryPlan',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.once('ready-to-show', () => win.show())

  // Segunda instância de teste (npm run dev:b): "B" no título, para não confundir as janelas.
  const instance = process.env.FACTORYPLAN_INSTANCE
  if (instance && !app.isPackaged) {
    win.setTitle(`FactoryPlan — ${instance}`)
    win.on('page-title-updated', (e) => e.preventDefault())
  }

  // Links externos abrem no navegador do sistema; o app nunca navega para fora.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault()
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

configureDataPaths()

// Só em desenvolvimento: permite inspecionar e testar a interface por uma porta de depuração.
if (process.env.FACTORYPLAN_DEBUG_PORT && !app.isPackaged) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.FACTORYPLAN_DEBUG_PORT)
}

// Uma instância só: duas abririam os mesmos bancos dos workspaces.
const primary = app.requestSingleInstanceLock()
if (!primary) app.quit()

app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0]
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
})

if (process.platform === 'win32') app.setAppUserModelId('com.factoryplan.app')

app.whenReady().then(() => {
  if (!primary) return
  registerIpc()
  setupUpdater()
  startBackupTimer()
  startBackgroundSync()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Junta as alterações e fecha os bancos antes de sair.
app.on('before-quit', () => {
  closeAll()
  void p2p.destroy()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
