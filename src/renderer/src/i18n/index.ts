// Idioma do app: interface e nomes do jogo (Configurações do app › Idioma), por computador.
//
// A chave de cada texto é o próprio texto em pt-BR (ver src/shared/i18n/translate.ts):
//   t('Adicionar produto')            → texto simples
//   t('{n} receitas', { n })          → com valores (sempre `{nome}`, nunca template string)
//   n === 1 ? t('{n} receita', { n }) : t('{n} receitas', { n })   → plurais: um t() por ramo
//   tn('Lida de {pasta}', { pasta: <b>{p}</b> })  → valores que são elementos (JSX ou createElement)
// O primeiro argumento de t() é SEMPRE um texto literal: é assim que `node scripts/i18n.mjs` acha as
// chaves. Texto guardado numa constante fora de componente (menus, grupos) é marcado com N_('...') e
// traduzido ao desenhar, com t(texto).
//
// Trocar o idioma remonta a interface inteira (App usa o `tick` como chave) e recarrega os nomes do
// jogo; não precisa reiniciar.
import { createElement, Fragment, type ReactNode } from 'react'
import { create } from 'zustand'
import en from '@shared/i18n/en.json'
import { BUILTIN_LANGUAGES, DEFAULT_LANGUAGE, interpolate, stripContext, type LanguageInfo, type TranslationFile } from '@shared/i18n/translate'

export type { LanguageInfo }

const EN = en as Record<string, string>
type Api = { i18n?: { state?: () => { language: string; imported: TranslationFile[] } } }
const bridge = (window as unknown as { factoryplan?: Api }).factoryplan

/** Idiomas carregados pela pessoa (arquivos de tradução), por código. */
const imported: Record<string, TranslationFile> = {}

let lang = DEFAULT_LANGUAGE
let dict: Record<string, string> | null = null
let gameDict: Record<string, string> | null = null
/** Locale de datas, números e ordem alfabética do idioma escolhido (ex.: 'pt-BR', 'en-US'). */
export let LOCALE = 'pt-BR'
/** Qual nome do jogo usar: o em pt, o em en ou o do arquivo carregado (com o en de reserva). */
export let GAME_NAMES: 'pt' | 'en' | 'arquivo' = 'pt'

/** Texto traduzido para o idioma escolhido. `key` é o texto em pt-BR. */
export function t(key: string, vars?: Record<string, string | number>): string {
  return interpolate((dict && dict[key]) || stripContext(key), vars)
}
/**
 * Como t(), mas os valores podem ser elementos (negrito, links): devolve uma lista para o JSX.
 * Ex.: tn('Lida de {pasta} · build {b}', { pasta: <b>{root}</b>, b: build })
 */
export function tn(key: string, vars: Record<string, ReactNode>): ReactNode {
  const text = (dict && dict[key]) || stripContext(key)
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(/\{(\w+)\}/g)) {
    if (!(m[1] in vars)) continue
    if (m.index > last) out.push(text.slice(last, m.index))
    out.push(createElement(Fragment, { key: out.length }, vars[m[1]]))
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}
/** Marca um texto para tradução sem traduzir agora (constantes fora de componente). Traduza com t(texto) ao usar. */
export const N_ = <T extends string>(s: T): T => s

/** Nome traduzido de um ID do jogo, para idioma carregado de arquivo (null = usar o en). */
export const gameNameFromFile = (id: string): string | null => gameDict?.[id] || null

export const languages = (): LanguageInfo[] => [
  ...BUILTIN_LANGUAGES,
  ...Object.values(imported).map((f) => ({ code: f.idioma.codigo, name: f.idioma.nome, locale: f.idioma.locale || f.idioma.codigo, imported: true }))
]
export const currentLanguage = () => lang
export const importedLanguage = (code: string): TranslationFile | null => imported[code] ?? null

function apply(code: string) {
  const info = languages().find((l) => l.code === code) ?? BUILTIN_LANGUAGES[0]
  lang = info.code
  LOCALE = info.locale
  if (lang === 'en') {
    dict = EN
    gameDict = null
    GAME_NAMES = 'en'
  } else if (imported[lang]) {
    const f = imported[lang]
    // Sem tradução, cai no inglês de referência (e por fim no pt-BR).
    dict = Object.fromEntries(Object.entries(f.interface ?? {}).map(([k, v]) => [k, v.traducao || v.en || EN[k] || k]))
    gameDict = Object.fromEntries(Object.entries(f.jogo ?? {}).filter(([, v]) => v.traducao).map(([k, v]) => [k, v.traducao]))
    GAME_NAMES = 'arquivo'
  } else {
    dict = null
    gameDict = null
    GAME_NAMES = 'pt'
  }
  document.documentElement.lang = LOCALE
}

// Idioma guardado neste computador: lido antes de desenhar qualquer tela.
try {
  const st = bridge?.i18n?.state?.()
  for (const f of st?.imported ?? []) imported[f.idioma.codigo] = f
  apply(st?.language ?? DEFAULT_LANGUAGE)
} catch {
  apply(DEFAULT_LANGUAGE)
}

/** Muda a cada troca de idioma: o App usa como chave para remontar tudo já traduzido. */
export const useLang = create<{ lang: string; tick: number; languages: number }>(() => ({ lang, tick: 0, languages: 0 }))

const listeners: (() => void)[] = []
/** Módulos com nomes/listas derivados do idioma (ex.: dados do jogo) se recalculam aqui. */
export function onLanguageChange(fn: () => void): void {
  listeners.push(fn)
}

/** Passa a usar outro idioma agora (sem reiniciar). Quem chama grava na configuração. */
export function setLanguage(code: string): void {
  if (code === lang) return
  apply(code)
  for (const fn of listeners) fn()
  useLang.setState((s) => ({ lang, tick: s.tick + 1 }))
}

/** Registra (ou atualiza) um idioma carregado de arquivo. */
export function registerLanguage(f: TranslationFile): void {
  imported[f.idioma.codigo] = f
  if (f.idioma.codigo === lang) {
    apply(lang)
    for (const fn of listeners) fn()
    useLang.setState((s) => ({ tick: s.tick + 1 }))
  }
  useLang.setState((s) => ({ languages: s.languages + 1 }))
}
export function unregisterLanguage(code: string): void {
  delete imported[code]
  useLang.setState((s) => ({ languages: s.languages + 1 }))
}

// ---------- Números, datas e ordem alfabética no idioma escolhido ----------
export const fmtNumber = (n: number, opts?: Intl.NumberFormatOptions) => n.toLocaleString(LOCALE, opts)
export const fmtDate = (d: Date, opts?: Intl.DateTimeFormatOptions) => d.toLocaleDateString(LOCALE, opts)
export const fmtTime = (d: Date, opts?: Intl.DateTimeFormatOptions) => d.toLocaleTimeString(LOCALE, opts)
/** Comparação alfabética no idioma escolhido (para sort). */
export const compareText = (a: string, b: string) => a.localeCompare(b, LOCALE)
