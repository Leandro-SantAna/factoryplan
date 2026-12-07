import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

// Em desenvolvimento os dados ficam em dev-data/ dentro do projeto, separados do app instalado.
// O build empacotado usa %APPDATA%\FactoryPlan.
export const isDev = !app.isPackaged

export function configureDataPaths(): void {
  if (isDev) app.setPath('userData', process.env.FACTORYPLAN_USER_DATA ?? join(app.getAppPath(), 'dev-data', 'userdata'))
}

export const dataDir = () => app.getPath('userData')
export const configFile = () => join(dataDir(), 'config.json')

export function workspacesDir(): string {
  const dir = join(dataDir(), 'workspaces')
  mkdirSync(dir, { recursive: true })
  return dir
}

export const workspaceDir = (id: string) => join(workspacesDir(), id)
export const workspaceDb = (id: string) => join(workspaceDir(id), 'workspace.db')
export const workspaceLocal = (id: string) => join(workspaceDir(id), 'local.json')
/** Lixeira do app: workspaces excluídos deste computador (uma pasta por workspace, como em workspaces/). */
export function trashDir(): string {
  const dir = join(dataDir(), 'trash')
  mkdirSync(dir, { recursive: true })
  return dir
}
export const trashedDir = (id: string) => join(trashDir(), id)
export const workspaceBackups = (id: string) => join(workspaceDir(id), 'backups')
