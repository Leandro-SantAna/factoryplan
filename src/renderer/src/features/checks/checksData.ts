// Tipos dos alertas da Verificação de consistências (as regras ficam em checksReal.ts) e as categorias.
import { N_, t } from '../../i18n'

export type Severidade = 'erro' | 'aviso'
export type ModoPlat = 'carga' | 'descarga' | 'vazia'
export type EstadoParada = 'ok' | 'erro' | 'aviso' | 'neutro' | 'fora'
export type Parada = { estacao: string; papel: string; plat: number; modo: ModoPlat; produto: string; bp: string; st: EstadoParada; nota: string }
/** Campo de um card de detalhe; `destaque` marca o campo que explica o problema. */
export type Campo = [rotulo: string, valor: string, destaque?: boolean]
/** Para onde leva um link "onde" do alerta: um blueprint, ou um trem/estação na ferrovia. */
export type Destino = { bp: string; card?: string } | { rail: { kind: 'trem' | 'estacao'; id: string } }
export type CardDetalhe = { tag: string; tipo: 'envia' | 'recebe' | 'plat' | 'versao'; onde: string; campos: Campo[] }
export type Problema = {
  id: string
  sev: Severidade
  tipo: string
  titulo: string
  resumo: string
  explic: string
  ondes: [rotulo: string, valor: string, destino?: Destino][]
  linhaCor?: string
  rotaTitulo?: string
  rotaSub?: string
  rota?: Parada[]
  volta?: boolean
  cards: CardDetalhe[]
  acoes: [titulo: string, sub: string][]
  /** Blueprint dono do alerta (onde está o problema; aparece na lista de problemas dele) e o card a mostrar lá. */
  alvos?: Record<string, string | null>
}

// Rótulos das categorias: traduzidos ao desenhar, com t(label).
export const tipos: [string, string][] = [
  ['desvio', N_('Descarga antes do destino')],
  ['sentido', N_('Sentido trocado')],
  ['tipo', N_('Item × líquido')],
  ['rota', N_('Rota não passa no destino')],
  ['vagao', N_('Vagão × plataforma')],
  ['produto', N_('Plataforma de outro blueprint')],
  ['semtransp', N_('Envio sem transporte')],
  ['orfa', N_('Plataforma sem envio')],
  ['qtd', N_('Quantidade não bate')],
  ['origem', N_('Envio excluído')],
  ['falta', N_('Falta no blueprint')],
  ['sobra', N_('Sobra no blueprint')],
  ['versao', N_('Versão do jogo')]
]
