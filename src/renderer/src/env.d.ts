/// <reference types="vite/client" />
declare module '*.css'
/** Versão do app (package.json), definida no build (electron.vite.config.ts). */
declare const __APP_VERSION__: string
declare module '*.png' {
  const src: string
  export default src
}
declare module '*.svg' {
  const src: string
  export default src
}

// Solver de programação linear (o pacote não traz tipos).
declare module 'javascript-lp-solver' {
  const solver: { Solve: (model: { optimize: string; opType: 'min' | 'max'; constraints: Record<string, Record<string, number>>; variables: Record<string, Record<string, number>> }) => Record<string, unknown> }
  export default solver
}
