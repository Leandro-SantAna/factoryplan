// Atualização automática pelas Releases do GitHub (electron-updater; configuração em package.json › build.publish).
// Ao abrir o app instalado, procura uma versão nova. Nada é baixado sem a pessoa confirmar: a interface
// mostra a pergunta (UpdateHost) e pede o download; terminado, o app fecha, instala e abre de novo.
import { app, BrowserWindow, ipcMain } from 'electron'
import { autoUpdater } from 'electron-updater'
import { IPC } from '@shared/ipc'
import type { UpdateState } from '@shared/types'

let state: UpdateState = { status: app.isPackaged ? 'idle' : 'dev', current: app.getVersion() }

function setState(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch }
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.updState, state)
}

async function check(manual: boolean): Promise<void> {
  if (!app.isPackaged) {
    setState({ status: 'dev', manual })
    return
  }
  if (state.status === 'checking' || state.status === 'downloading' || state.status === 'ready') return
  setState({ status: 'checking', manual, error: undefined })
  try {
    await autoUpdater.checkForUpdates()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    // Repositório ainda sem nenhuma versão publicada (o GitHub responde 404): não há o que atualizar.
    if (/404/.test(msg)) setState({ status: 'none', version: undefined })
    // Sem internet ou outro problema: só aparece para a busca pedida pela pessoa.
    else setState({ status: 'error', error: msg })
  }
}

export function setupUpdater(): void {
  autoUpdater.autoDownload = false
  // Se a pessoa baixou e fechou o app sem reiniciar, instala ao sair.
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.logger = null

  autoUpdater.on('update-available', (info) => setState({ status: 'available', version: info.version }))
  autoUpdater.on('update-not-available', () => setState({ status: 'none', version: undefined }))
  autoUpdater.on('download-progress', (p) => setState({ status: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (info) => setState({ status: 'ready', version: info.version, percent: 100 }))
  autoUpdater.on('error', (err) => {
    // Na busca, o erro chega também pelo catch de check(); aqui só o do download.
    if (state.status === 'downloading') setState({ status: 'error', error: err?.message ?? String(err) })
  })

  ipcMain.handle(IPC.updGet, () => state)
  ipcMain.handle(IPC.updCheck, (_e, manual: boolean) => check(!!manual))
  ipcMain.handle(IPC.updDownload, async () => {
    if (state.status !== 'available' && state.status !== 'error') return
    setState({ status: 'downloading', percent: 0, error: undefined })
    try {
      await autoUpdater.downloadUpdate()
    } catch (err) {
      setState({ status: 'error', error: err instanceof Error ? err.message : String(err) })
    }
  })
  ipcMain.handle(IPC.updInstall, () => {
    if (state.status !== 'ready') return
    // Instalação silenciosa (mesma pasta) e o app abre de novo. O before-quit fecha os bancos antes.
    setImmediate(() => autoUpdater.quitAndInstall(true, true))
  })

  // Procura alguns segundos depois de abrir, sem atrasar a abertura.
  if (app.isPackaged) setTimeout(() => void check(false), 4000)
}
