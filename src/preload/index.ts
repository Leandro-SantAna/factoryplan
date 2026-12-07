import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC } from '@shared/ipc'
import type { FactoryPlanApi } from '@shared/types'

// Ponte entre a interface e o processo principal: a interface nunca acessa o disco direto.
const api: FactoryPlanApi = {
  platform: process.platform,
  config: {
    get: () => ipcRenderer.invoke(IPC.configGet),
    save: (config) => ipcRenderer.invoke(IPC.configSave, config)
  },
  workspaces: {
    list: () => ipcRenderer.invoke(IPC.wsList),
    create: (input) => ipcRenderer.invoke(IPC.wsCreate, input),
    open: (id) => ipcRenderer.invoke(IPC.wsOpen, id),
    close: (id) => ipcRenderer.invoke(IPC.wsClose, id),
    pushUpdate: (id, update) => ipcRenderer.send(IPC.wsPushUpdate, id, update),
    saveLocal: (id, local) => ipcRenderer.invoke(IPC.wsSaveLocal, id, local),
    rename: (id, name) => ipcRenderer.invoke(IPC.wsRename, id, name),
    remove: (id) => ipcRenderer.invoke(IPC.wsDelete, id),
    leave: (id, keep) => ipcRenderer.invoke(IPC.wsLeave, id, keep),
    onRemoteUpdate: (listener) => {
      const wrapped = (_e: IpcRendererEvent, id: string, update: Uint8Array) => listener(id, update)
      ipcRenderer.on(IPC.wsRemoteUpdate, wrapped)
      return () => ipcRenderer.removeListener(IPC.wsRemoteUpdate, wrapped)
    }
  },
  trash: {
    list: () => ipcRenderer.invoke(IPC.trashList),
    restore: (id) => ipcRenderer.invoke(IPC.trashRestore, id),
    purge: (id) => ipcRenderer.invoke(IPC.trashPurge, id)
  },
  p2p: {
    share: (id, regenerate) => ipcRenderer.invoke(IPC.p2pShare, id, !!regenerate),
    peers: (id) => ipcRenderer.invoke(IPC.p2pPeers, id),
    join: (code, me) => ipcRenderer.invoke(IPC.p2pJoin, code, me),
    cancelJoin: () => ipcRenderer.invoke(IPC.p2pJoinCancel),
    onJoinProgress: (listener) => {
      const wrapped = (_e: IpcRendererEvent, p: Parameters<typeof listener>[0]) => listener(p)
      ipcRenderer.on(IPC.p2pJoinProgress, wrapped)
      return () => ipcRenderer.removeListener(IPC.p2pJoinProgress, wrapped)
    },
    onRequest: (listener) => {
      const wrapped = (_e: IpcRendererEvent, r: Parameters<typeof listener>[0]) => listener(r)
      ipcRenderer.on(IPC.p2pRequest, wrapped)
      return () => ipcRenderer.removeListener(IPC.p2pRequest, wrapped)
    },
    onRequestGone: (listener) => {
      const wrapped = (_e: IpcRendererEvent, id: string) => listener(id)
      ipcRenderer.on(IPC.p2pRequestGone, wrapped)
      return () => ipcRenderer.removeListener(IPC.p2pRequestGone, wrapped)
    },
    respond: (requestId, ok) => ipcRenderer.invoke(IPC.p2pRespond, requestId, ok),
    drop: (wsId, memberId) => ipcRenderer.invoke(IPC.p2pDrop, wsId, memberId),
    status: () => ipcRenderer.invoke(IPC.p2pStatusGet),
    onStatus: (listener) => {
      const wrapped = (_e: IpcRendererEvent, st: { online: boolean }) => listener(st)
      ipcRenderer.on(IPC.p2pStatus, wrapped)
      return () => ipcRenderer.removeListener(IPC.p2pStatus, wrapped)
    },
    setPresence: (wsId, p) => ipcRenderer.send(IPC.p2pPresenceSet, wsId, p),
    onPresence: (listener) => {
      const wrapped = (_e: IpcRendererEvent, wsId: string, list: Parameters<typeof listener>[1]) => listener(wsId, list)
      ipcRenderer.on(IPC.p2pPresence, wrapped)
      return () => ipcRenderer.removeListener(IPC.p2pPresence, wrapped)
    }
  },
  gameData: {
    imported: () => ipcRenderer.sendSync(IPC.gdImported),
    detect: () => ipcRenderer.invoke(IPC.gdDetect),
    pickFolder: (defaultPath) => ipcRenderer.invoke(IPC.gdPick, defaultPath),
    inspect: (folder) => ipcRenderer.invoke(IPC.gdInspect, folder),
    save: (data) => ipcRenderer.invoke(IPC.gdSave, data),
    remove: (versao) => ipcRenderer.invoke(IPC.gdRemove, versao)
  },
  update: {
    get: () => ipcRenderer.invoke(IPC.updGet),
    check: (manual) => ipcRenderer.invoke(IPC.updCheck, manual),
    download: () => ipcRenderer.invoke(IPC.updDownload),
    install: () => ipcRenderer.invoke(IPC.updInstall),
    onState: (listener) => {
      const wrapped = (_e: IpcRendererEvent, st: Parameters<typeof listener>[0]) => listener(st)
      ipcRenderer.on(IPC.updState, wrapped)
      return () => ipcRenderer.removeListener(IPC.updState, wrapped)
    }
  },
  i18n: {
    state: () => ipcRenderer.sendSync(IPC.i18nState),
    exportFile: (content, suggestedName) => ipcRenderer.invoke(IPC.i18nExport, content, suggestedName),
    importFile: () => ipcRenderer.invoke(IPC.i18nImport),
    remove: (code) => ipcRenderer.invoke(IPC.i18nRemove, code)
  },
  backups: {
    list: (id) => ipcRenderer.invoke(IPC.bkList, id),
    create: (id, reason) => ipcRenderer.invoke(IPC.bkCreate, id, reason),
    state: (id, file) => ipcRenderer.invoke(IPC.bkState, id, file),
    openCopy: (id, file) => ipcRenderer.invoke(IPC.bkOpenCopy, id, file)
  }
}

contextBridge.exposeInMainWorld('factoryplan', api)
