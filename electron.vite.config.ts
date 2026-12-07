import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const shared = { '@shared': resolve('src/shared') }
const pkgVersion = (): string => JSON.parse(readFileSync(resolve('package.json'), 'utf-8')).version

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: shared }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: shared }
  },
  renderer: {
    plugins: [react()],
    // Versão do app (a do package.json), mostrada em Configurações do app › Versão.
    define: { __APP_VERSION__: JSON.stringify(pkgVersion()) },
    resolve: {
      alias: {
        ...shared,
        // Ícones de itens, recursos e máquinas (arte oficial do jogo).
        '@icons': resolve('src/renderer/src/assets/icons'),
        // Dados do jogo (SatisfactoryTools 1.0) e nomes em pt-BR.
        '@gamedata': resolve('src/renderer/src/assets/dados')
      }
    },
    server: { fs: { allow: [resolve('.')] } }
  }
})
