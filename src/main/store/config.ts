import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import type { AppConfig } from '@shared/types'
import { DEFAULT_LANGUAGE } from '@shared/i18n/translate'
import { configFile } from '../paths'

function defaultConfig(): AppConfig {
  let name = 'Você'
  try {
    // Nome de usuário do sistema, com a inicial maiúscula (ex.: "maria" → "Maria").
    const user = userInfo().username
    if (user) name = user.charAt(0).toLocaleUpperCase('pt-BR') + user.slice(1)
  } catch {
    // sem nome de usuário do sistema: fica o padrão
  }
  return { me: { name, color: '#F5A524' }, showSomersloops: false, language: DEFAULT_LANGUAGE }
}

export function readConfig(): AppConfig {
  const file = configFile()
  if (!existsSync(file)) return defaultConfig()
  try {
    return { ...defaultConfig(), ...JSON.parse(readFileSync(file, 'utf-8')) }
  } catch {
    return defaultConfig()
  }
}

export function writeConfig(config: AppConfig): void {
  writeFileSync(configFile(), JSON.stringify(config, null, 2), 'utf-8')
}
