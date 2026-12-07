// Só em desenvolvimento: abre uma SEGUNDA instância do app, como se fosse outro computador, para
// testar a colaboração P2P na mesma máquina. Uso (com o `npm run dev` já rodando):
//   npm run dev:b
// - Dados separados em dev-data/userdata-b (workspaces, backups e configuração próprios).
// - Usa a mesma interface do servidor de desenvolvimento (porta 5173) e o processo principal
//   compilado pelo `npm run dev` (pasta out/).
// - A janela mostra "B" no título, para não confundir com a instância principal.
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import electron from 'electron'

const root = resolve(import.meta.dirname, '..')
const userData = resolve(root, 'dev-data', 'userdata-b')
mkdirSync(userData, { recursive: true })

const child = spawn(electron, ['.'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    FACTORYPLAN_USER_DATA: userData,
    FACTORYPLAN_INSTANCE: 'B',
    ELECTRON_RENDERER_URL: process.env.ELECTRON_RENDERER_URL ?? 'http://localhost:5173'
  }
})
child.on('exit', (code) => process.exit(code ?? 0))
