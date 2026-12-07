// Tradução dos poucos textos que o processo principal mostra (erros, título de janelas).
// Mesmo esquema da interface: a chave é o texto em pt-BR (ver src/shared/i18n/translate.ts).
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import en from '@shared/i18n/en.json'
import { checkTranslationFile, DEFAULT_LANGUAGE, interpolate, stripContext, type TranslationFile } from '@shared/i18n/translate'
import { dataDir } from './paths'
import { readConfig } from './store/config'

const EN = en as Record<string, string>

/** Idiomas carregados pela pessoa (arquivos de tradução), em <dados do app>/idiomas/<código>.json. */
const languagesDir = () => join(dataDir(), 'idiomas')
const safeName = (c: string) => c.replace(/[^\w-]/g, '_')

export function listImportedLanguages(): TranslationFile[] {
  const dir = languagesDir()
  if (!existsSync(dir)) return []
  const out: TranslationFile[] = []
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue
    try {
      const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as TranslationFile
      if (!checkTranslationFile(d)) out.push(d)
    } catch {
      // arquivo ilegível: ignora
    }
  }
  return out
}

export function saveLanguage(d: TranslationFile): void {
  mkdirSync(languagesDir(), { recursive: true })
  writeFileSync(join(languagesDir(), `${safeName(d.idioma.codigo)}.json`), JSON.stringify(d, null, 2), 'utf8')
}

export function removeLanguage(code: string): void {
  rmSync(join(languagesDir(), `${safeName(code)}.json`), { force: true })
}

let cache: { lang: string; dict: Record<string, string> | null } | null = null
/** Esquece o idioma guardado (mudou a configuração ou os idiomas carregados). */
export const resetMainLanguage = () => (cache = null)

function dict(): Record<string, string> | null {
  if (cache) return cache.dict
  const lang = readConfig().language ?? DEFAULT_LANGUAGE
  let d: Record<string, string> | null = null
  if (lang === 'en') d = EN
  else if (lang !== DEFAULT_LANGUAGE) {
    const f = listImportedLanguages().find((x) => x.idioma.codigo === lang)
    if (f) d = Object.fromEntries(Object.entries(f.interface).map(([k, v]) => [k, v.traducao || v.en || k]))
  }
  cache = { lang, dict: d }
  return d
}

/** Texto no idioma escolhido nas Configurações do app (a chave é o texto em pt-BR). */
export function t(key: string, vars?: Record<string, string | number>): string {
  return interpolate(dict()?.[key] || stripContext(key), vars)
}
