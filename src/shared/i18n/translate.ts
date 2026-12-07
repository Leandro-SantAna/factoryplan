// Tradução do app (interface e nomes do jogo), compartilhada entre a interface e o processo principal.
//
// A CHAVE de cada texto é o próprio texto em português do Brasil, como está no código
// (estilo gettext): `t('Adicionar produto')`, `t('{n} receitas', { n })`. O pt-BR não tem arquivo;
// os outros idiomas são um dicionário "texto em pt-BR" → "texto traduzido". Texto sem tradução
// aparece em pt-BR. O catálogo de chaves sai do código: `node scripts/i18n.mjs`.

/** Idioma que vem com o app (o pt-BR é o original; o inglês, o de referência para traduzir). */
export type LanguageInfo = { code: string; name: string; locale: string; imported?: boolean }

export const BUILTIN_LANGUAGES: LanguageInfo[] = [
  { code: 'pt-BR', name: 'Português (Brasil)', locale: 'pt-BR' },
  { code: 'en', name: 'English', locale: 'en-US' }
]
export const DEFAULT_LANGUAGE = 'pt-BR'
/** Idioma de referência do arquivo de tradução (o texto ao lado do pt-BR). */
export const REFERENCE_LANGUAGE = 'en'

/**
 * Arquivo de tradução (baixar para traduzir; carregar um traduzido vira um idioma novo).
 * "interface": chave em pt-BR → { en: referência, traducao: texto no idioma novo }.
 * "jogo": ID do jogo (item, máquina, receita) → { pt, en, traducao }.
 */
export type TranslationFile = {
  formato: 'factoryplan-traducao'
  versao: 1
  idioma: { codigo: string; nome: string; locale: string }
  instrucoes?: string[]
  interface: Record<string, { en: string; traducao: string }>
  jogo: Record<string, { pt: string; en: string; traducao: string }>
}

/**
 * Mesmo texto em pt-BR com sentidos diferentes: a chave leva um contexto depois de `@@`
 * (ex.: t('Recusar@@prévia')). Em pt-BR o contexto não aparece.
 */
export const stripContext = (key: string) => {
  const i = key.indexOf('@@')
  return i < 0 ? key : key.slice(0, i)
}

/** Troca `{nome}` pelos valores. */
export function interpolate(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m))
}

/** Confere um arquivo de tradução carregado pela pessoa. Retorna o motivo de não servir, ou null. */
export function checkTranslationFile(f: unknown): string | null {
  const d = f as Partial<TranslationFile> | null
  if (!d || typeof d !== 'object' || d.formato !== 'factoryplan-traducao') return 'not-translation'
  const c = d.idioma?.codigo?.trim()
  if (!c || !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(c)) return 'bad-code'
  if (!d.idioma?.nome?.trim()) return 'no-name'
  if (BUILTIN_LANGUAGES.some((l) => l.code.toLowerCase() === c.toLowerCase())) return 'builtin'
  if (!d.interface || typeof d.interface !== 'object') return 'not-translation'
  return null
}
