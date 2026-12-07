// Atualização do app na interface: ao abrir o app instalado o processo principal procura uma versão
// nova; se houver, pergunta aqui se quer atualizar. Confirmou: baixa (com o progresso no canto da tela),
// e ao terminar o app fecha, instala e abre de novo. Cancelou: pergunta de novo na próxima abertura.
import { create } from 'zustand'
import type { UpdateState } from '@shared/types'
import { perguntar } from '../../components/ConfirmDialog'
import { avisar } from '../../components/Toast'
import { api } from '../../workspace'
import { t } from '../../i18n'

export const useUpdate = create<UpdateState>(() => ({ status: 'idle', current: __APP_VERSION__ }))

/** Versão já perguntada nesta sessão (a busca automática não pergunta duas vezes a mesma). */
let asked: string | null = null
let started = false

async function onState(st: UpdateState): Promise<void> {
  const prev = useUpdate.getState()
  useUpdate.setState(st, true)
  if (st.status === 'available' && st.version && (prev.status !== 'available' || prev.version !== st.version)) {
    if (!st.manual && asked === st.version) return
    asked = st.version
    const ok = await perguntar({
      titulo: t('Nova versão disponível'),
      mensagem: t('A versão {nova} do FactoryPlan está disponível (você usa a {atual}). Atualizar agora? O app baixa a atualização, fecha e abre de novo já atualizado; seus workspaces continuam como estão.', { nova: st.version, atual: st.current }),
      confirmar: t('Atualizar'),
      cancelar: t('Agora não')
    })
    if (ok) await api.update.download()
  } else if (st.status === 'ready' && prev.status === 'downloading') {
    // A pessoa já confirmou: instala assim que termina de baixar.
    await api.update.install()
  } else if (st.status === 'error' && (prev.status === 'downloading' || st.manual)) {
    avisar(t('Não deu para atualizar agora. Tente de novo mais tarde.'), 4000)
  }
}

/** Liga a atualização (uma vez, ao abrir a interface). */
export function startUpdates(): void {
  if (started) return
  started = true
  api.update.onState((st) => void onState(st))
  void api.update.get().then((st) => void onState(st))
}

/** Progresso do download no canto da tela (fica montado no App). */
export function UpdateHost() {
  const st = useUpdate()
  if (st.status !== 'downloading' && st.status !== 'ready') return null
  const pct = st.status === 'ready' ? 100 : (st.percent ?? 0)
  return (
    <div className="update-progress" role="status">
      <span className="update-progress-text">
        {st.status === 'ready' ? t('Instalando a versão {v}…', { v: st.version ?? '' }) : t('Baixando a versão {v}… {p}%', { v: st.version ?? '', p: pct })}
      </span>
      <span className="update-progress-bar">
        <span style={{ width: `${pct}%` }} />
      </span>
    </div>
  )
}
