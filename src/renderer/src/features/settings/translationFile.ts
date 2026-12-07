// O arquivo de tradução (Configurações do app › Idioma › Baixar): todas as chaves da interface, com
// o inglês de referência, e todos os nomes do jogo.
import chaves from '@shared/i18n/chaves.json'
import en from '@shared/i18n/en.json'
import type { TranslationFile } from '@shared/i18n/translate'
import { allGameNames } from '../../game'
import { currentLanguage, importedLanguage } from '../../i18n'

/** Catálogo de chaves (gerado por `node scripts/i18n.mjs`). */
export const KEYS = chaves as string[]
const EN = en as Record<string, string>

/** Quanto da interface um idioma carregado traduz (0–100). */
export function cobertura(f: TranslationFile): number {
  if (!KEYS.length) return 100
  const feitas = KEYS.filter((k) => f.interface?.[k]?.traducao?.trim()).length
  return Math.floor((feitas / KEYS.length) * 100)
}

// Instruções que vão dentro do arquivo (em português e em inglês: quem traduz pode não falar um deles).
const INSTRUCOES = [
  'PT: Para traduzir o FactoryPlan para outro idioma, preencha "idioma" (codigo, ex.: "es" ou "fr-FR"; nome, ex.: "Español"; locale de datas e números, ex.: "es-ES") e o campo "traducao" de cada texto. Em "interface", a chave é o texto original em português e "en" é a referência em inglês. Mantenha iguais os valores entre chaves, como {n} ou {nome}. Numa chave com "@@", o que vem depois é só o contexto (não aparece na tela). Texto sem tradução aparece em inglês. Em "jogo" ficam os nomes de itens, máquinas e receitas, pelo ID do jogo. Depois, no app: Configurações do app › Idioma › Carregar arquivo traduzido.',
  'EN: To translate FactoryPlan into another language, fill in "idioma" (codigo = language code, e.g. "es" or "fr-FR"; nome = language name, e.g. "Español"; locale for dates and numbers, e.g. "es-ES") and the "traducao" (translation) field of every entry. In "interface", each key is the original Portuguese text and "en" is the English reference. Keep placeholders in braces, like {n} or {nome}, unchanged. In a key with "@@", what follows is only context (not shown on screen). Untranslated entries show in English. "jogo" holds item, building and recipe names, by game ID. Then, in the app: App settings › Language › Load translated file.'
]

/** O arquivo com todos os textos (interface e nomes do jogo). Idioma carregado em uso: já vem com a tradução dele. */
export function arquivoDeTraducao(): TranslationFile {
  const imp = importedLanguage(currentLanguage())
  const ui = Object.fromEntries(KEYS.map((k) => [k, { en: EN[k] ?? '', traducao: imp?.interface?.[k]?.traducao ?? '' }]))
  const nomes = allGameNames()
  const jogo = Object.fromEntries(
    Object.keys(nomes)
      .sort()
      .map((id) => [id, { pt: nomes[id].pt, en: nomes[id].en, traducao: imp?.jogo?.[id]?.traducao ?? '' }])
  )
  return {
    formato: 'factoryplan-traducao',
    versao: 1,
    idioma: imp ? imp.idioma : { codigo: '', nome: '', locale: '' },
    instrucoes: INSTRUCOES,
    interface: ui,
    jogo
  }
}

