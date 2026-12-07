import { BrowserWindow, dialog, ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import type { AppConfig, CreateWorkspaceInput, GameDataFile, Presence, WorkspaceLocal } from '@shared/types'
import { detectGameFolders, inspectGameFolder, listImportedGameData, removeGameData, saveGameData } from './gameData'
import { readConfig, writeConfig } from './store/config'
import { closeWorkspace, createBackup, createWorkspace, deleteWorkspace, leaveWorkspace, listTrash, purgeWorkspace, restoreWorkspace, newJoinMemberId, p2p, renameWorkspace, listWorkspaces, openBackupAsCopy, openWorkspace, pushUpdate, saveLocal } from './store/workspaces'
import { listBackups, readBackupState } from './store/backups'
import { readFileSync, writeFileSync } from 'node:fs'
import { checkTranslationFile, DEFAULT_LANGUAGE, type TranslationFile } from '@shared/i18n/translate'
import { listImportedLanguages, removeLanguage, resetMainLanguage, saveLanguage, t } from './i18n'

export function registerIpc(): void {
  ipcMain.handle(IPC.configGet, () => readConfig())
  ipcMain.handle(IPC.configSave, (_e, config: AppConfig) => {
    writeConfig(config)
    resetMainLanguage()
  })

  ipcMain.on(IPC.i18nState, (e) => {
    e.returnValue = { language: readConfig().language ?? DEFAULT_LANGUAGE, imported: listImportedLanguages() }
  })
  ipcMain.handle(IPC.i18nExport, async (e, content: string, suggestedName: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const opts = { title: t('Salvar arquivo de tradução'), defaultPath: suggestedName, filters: [{ name: 'JSON', extensions: ['json'] }] }
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (r.canceled || !r.filePath) return null
    writeFileSync(r.filePath, content, 'utf8')
    return r.filePath
  })
  ipcMain.handle(IPC.i18nImport, async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const opts = { title: t('Carregar arquivo de tradução'), filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile' as const] }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (r.canceled || !r.filePaths[0]) return null
    let data: TranslationFile
    try {
      data = JSON.parse(readFileSync(r.filePaths[0], 'utf8').replace(/^﻿/, ''))
    } catch {
      return { ok: false, error: 'not-json' }
    }
    const problem = checkTranslationFile(data)
    if (problem) return { ok: false, error: problem }
    saveLanguage(data)
    resetMainLanguage()
    return { ok: true, data }
  })
  ipcMain.handle(IPC.i18nRemove, (_e, code: string) => {
    removeLanguage(code)
    resetMainLanguage()
  })

  ipcMain.handle(IPC.wsList, () => listWorkspaces())
  ipcMain.handle(IPC.wsCreate, (_e, input: CreateWorkspaceInput) => createWorkspace(input))
  ipcMain.handle(IPC.wsOpen, (_e, id: string) => openWorkspace(id))
  ipcMain.handle(IPC.wsClose, (_e, id: string) => closeWorkspace(id))
  ipcMain.handle(IPC.wsRename, (_e, id: string, name: string) => renameWorkspace(id, name))
  ipcMain.handle(IPC.wsDelete, (_e, id: string) => deleteWorkspace(id))
  ipcMain.handle(IPC.wsLeave, (_e, id: string, keep: boolean) => leaveWorkspace(id, keep))
  ipcMain.handle(IPC.trashList, () => listTrash())
  ipcMain.handle(IPC.trashRestore, (_e, id: string) => restoreWorkspace(id))
  ipcMain.handle(IPC.trashPurge, (_e, id: string) => purgeWorkspace(id))
  ipcMain.handle(IPC.p2pDrop, (_e, wsId: string, memberId: string) => p2p.drop(wsId, memberId))
  ipcMain.handle(IPC.wsSaveLocal, (_e, id: string, local: WorkspaceLocal) => saveLocal(id, local))
  ipcMain.on(IPC.wsPushUpdate, (_e, id: string, update: Uint8Array) => pushUpdate(id, update))

  ipcMain.handle(IPC.p2pShare, (_e, id: string, regenerate: boolean) => p2p.share(id, regenerate))
  ipcMain.handle(IPC.p2pPeers, (_e, id: string) => p2p.peers(id))
  ipcMain.handle(IPC.p2pStatusGet, () => p2p.status())
  ipcMain.handle(IPC.p2pRespond, (_e, requestId: string, ok: boolean) => p2p.respond(requestId, ok))
  ipcMain.on(IPC.p2pPresenceSet, (_e, wsId: string, p: Presence | null) => p2p.setPresence(wsId, p))
  ipcMain.handle(IPC.p2pJoinCancel, () => p2p.cancelJoin())
  ipcMain.handle(IPC.p2pJoin, (e, code: string, me: { name: string; color: string }) =>
    p2p.join(code, newJoinMemberId(), me, (p) => e.sender.send(IPC.p2pJoinProgress, p))
  )

  ipcMain.on(IPC.gdImported, (e) => {
    e.returnValue = listImportedGameData()
  })
  ipcMain.handle(IPC.gdDetect, () => detectGameFolders())
  ipcMain.handle(IPC.gdPick, async (e, defaultPath?: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const opts = { title: t('Pasta onde o Satisfactory está instalado'), defaultPath, properties: ['openDirectory' as const] }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return r.canceled ? null : (r.filePaths[0] ?? null)
  })
  ipcMain.handle(IPC.gdInspect, (_e, folder: string) => inspectGameFolder(folder))
  ipcMain.handle(IPC.gdSave, (_e, data: GameDataFile) => saveGameData(data))
  ipcMain.handle(IPC.gdRemove, (_e, versao: string) => removeGameData(versao))
  ipcMain.handle(IPC.bkList, (_e, id: string) => listBackups(id))
  ipcMain.handle(IPC.bkCreate, (_e, id: string, reason: string) => createBackup(id, reason))
  ipcMain.handle(IPC.bkState, (_e, id: string, file: string) => readBackupState(id, file))
  ipcMain.handle(IPC.bkOpenCopy, (_e, id: string, file: string) => openBackupAsCopy(id, file))
}
