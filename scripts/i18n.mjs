// Catálogo de textos da tradução.
//
//   node scripts/i18n.mjs            → varre src/ e grava src/shared/i18n/chaves.json; mostra o que falta no inglês
//   node scripts/i18n.mjs --check    → igual, e termina com erro se faltar tradução ou sobrar chave
//   node scripts/i18n.mjs --prune    → tira do en.json as chaves que não existem mais no código
//
// As chaves são os textos em pt-BR passados a t('...'), tn('...') e N_('...') (ver src/renderer/src/i18n/index.ts).
// O primeiro argumento precisa ser um texto literal; template string só sem `${}`.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = join(import.meta.dirname, '..')
const src = join(root, 'src')
const keysFile = join(src, 'shared', 'i18n', 'chaves.json')
const enFile = join(src, 'shared', 'i18n', 'en.json')
const args = new Set(process.argv.slice(2))

function* walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) {
      if (f !== 'assets' && f !== 'node_modules') yield* walk(p)
    } else if (/\.(ts|tsx)$/.test(f) && !f.endsWith('.d.ts')) yield p
  }
}

// t('...'), t("..."), t(`...`), tn(...) e N_(...) — o texto até a aspa de fechamento (com escapes).
const RE = /(?<![\w$.])(?:t|tn|N_)\(\s*(?:'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|`((?:\\.|[^`\\$])*)`)/g
const unescape = (s, q) => Function(`"use strict"; return ${q}${s}${q}`)()

const keys = new Map() // chave → arquivos
const dynamic = []
for (const file of walk(src)) {
  // Linhas de comentário não contam (exemplos de uso nos comentários).
  const code = readFileSync(file, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\/?\*)/.test(l)).join('\n')
  const rel = relative(root, file).replaceAll('\\', '/')
  for (const m of code.matchAll(RE)) {
    const [raw, q1, q2, q3] = m
    const q = q1 !== undefined ? "'" : q2 !== undefined ? '"' : '`'
    const k = unescape(q1 ?? q2 ?? q3, q)
    if (!keys.has(k)) keys.set(k, new Set())
    keys.get(k).add(rel)
    void raw
  }
  // t( com algo que não é texto literal: só vale para textos marcados com N_ em outro lugar.
  for (const m of code.matchAll(/(?<![\w$.])t\(\s*([^'"`\s)][^,)]*)/g)) dynamic.push(`${rel}: t(${m[1]}`)
}

const sorted = [...keys.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR'))
writeFileSync(keysFile, JSON.stringify(sorted, null, 2) + '\n', 'utf8')

const en = JSON.parse(readFileSync(enFile, 'utf8'))
const missing = sorted.filter((k) => !en[k])
const extra = Object.keys(en).filter((k) => !keys.has(k))
const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')
const badVars = sorted.filter((k) => en[k] && vars(k) !== vars(en[k]))

console.log(`${sorted.length} chaves (gravadas em ${relative(root, keysFile)}); en.json: ${Object.keys(en).length}`)
if (missing.length) console.log(`\nSem tradução em inglês (${missing.length}):\n` + missing.map((k) => `  ${JSON.stringify(k)}  ← ${[...keys.get(k)].join(', ')}`).join('\n'))
if (badVars.length) console.log(`\nValores {…} diferentes entre pt-BR e inglês (${badVars.length}):\n` + badVars.map((k) => `  ${JSON.stringify(k)} → ${JSON.stringify(en[k])}`).join('\n'))
if (args.has('--prune') && extra.length) {
  for (const k of extra) delete en[k]
  const out = Object.fromEntries(Object.entries(en).sort(([a], [b]) => a.localeCompare(b, 'pt-BR')))
  writeFileSync(enFile, JSON.stringify(out, null, 2) + '\n', 'utf8')
  console.log(`\n${extra.length} chaves sem uso tiradas do en.json.`)
} else if (extra.length) console.log(`\nNo en.json mas não no código (${extra.length}; --prune tira):\n` + extra.map((k) => `  ${JSON.stringify(k)}`).join('\n'))
if (args.has('--dynamic') && dynamic.length) console.log(`\nt() com chave não literal (precisa de N_ na origem):\n  ` + dynamic.join('\n  '))
if (args.has('--check') && (missing.length || extra.length || badVars.length)) process.exit(1)
if (!missing.length && !extra.length && !badVars.length) console.log('Inglês completo.')
