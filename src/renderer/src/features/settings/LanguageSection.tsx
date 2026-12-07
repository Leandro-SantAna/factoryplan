// Configurações do app › Idioma: o idioma da interface e dos nomes do jogo neste computador, e o
// arquivo de tradução (baixar para traduzir; carregar um traduzido vira um idioma novo na lista).
import { useState } from 'react'
import { Icon } from '../../components/Icon'
import { perguntar } from '../../components/ConfirmDialog'
import { avisar } from '../../components/Toast'
import { api, useWorkspace } from '../../workspace'
import { allGameNames } from '../../game'
import { arquivoDeTraducao, cobertura, KEYS } from './translationFile'
import { currentLanguage, importedLanguage, languages, N_, registerLanguage, setLanguage, t, unregisterLanguage, useLang } from '../../i18n'

/** Grava o idioma na configuração deste computador. */
async function gravar(code: string) {
  const cfg = useWorkspace.getState().config ?? (await api.config.get())
  const next = { ...cfg, language: code }
  await api.config.save(next)
  useWorkspace.setState({ config: next })
}

// Motivos de recusa do arquivo (códigos vindos do processo principal), traduzidos ao mostrar.
const ERROS: Record<string, string> = {
  'not-json': N_('O arquivo não é um JSON válido.'),
  'not-translation': N_('Este arquivo não é um arquivo de tradução do FactoryPlan. Baixe o arquivo de tradução nesta tela e traduza ele.'),
  'bad-code': N_('Falta o código do idioma em "idioma" › "codigo" (ex.: "es" ou "fr-FR").'),
  'no-name': N_('Falta o nome do idioma em "idioma" › "nome" (ex.: "Español").'),
  builtin: N_('Este idioma já vem com o app. Use outro código em "idioma" › "codigo".')
}

export function LanguageSection() {
  useLang((s) => s.languages)
  const [busy, setBusy] = useState(false)
  const atual = currentLanguage()

  const escolher = async (code: string) => {
    if (code === atual) return
    await gravar(code)
    setLanguage(code)
  }

  const baixar = async () => {
    const f = arquivoDeTraducao()
    const nome = f.idioma.codigo ? `factoryplan-traducao-${f.idioma.codigo}.json` : 'factoryplan-traducao.json'
    const salvo = await api.i18n.exportFile(JSON.stringify(f, null, 2) + '\n', nome)
    if (salvo) avisar(t('Arquivo de tradução salvo em {caminho}', { caminho: salvo }), 5000)
  }

  const carregar = async () => {
    setBusy(true)
    const res = await api.i18n.importFile().finally(() => setBusy(false))
    if (!res) return
    if (!res.ok) {
      await perguntar({ titulo: t('Não deu para carregar a tradução'), mensagem: ERROS[res.error] ? t(ERROS[res.error]) : res.error, confirmar: t('Entendi'), cancelar: null, perigo: true })
      return
    }
    const f = res.data
    const code = f.idioma.codigo
    registerLanguage(f)
    if (code === atual) {
      avisar(t('Tradução “{nome}” atualizada.', { nome: f.idioma.nome }))
      return
    }
    const ok = await perguntar({
      titulo: t('Idioma “{nome}” carregado', { nome: f.idioma.nome }),
      mensagem: t('{p}% dos textos da interface estão traduzidos; o que faltar aparece em inglês. Usar este idioma agora?', { p: cobertura(f) }),
      confirmar: t('Usar agora'),
      cancelar: t('Depois')
    })
    if (ok) await escolher(code)
  }

  const remover = async (code: string, nome: string) => {
    const ok = await perguntar({
      titulo: t('Remover o idioma “{nome}”?', { nome }),
      mensagem: t('Ele sai da lista deste computador. Dá para carregar o arquivo de novo depois.'),
      confirmar: t('Remover'),
      perigo: true
    })
    if (!ok) return
    if (code === atual) await escolher('pt-BR')
    await api.i18n.remove(code)
    unregisterLanguage(code)
  }

  return (
    <>
      <div className="set-head">
        <h2>{t('Idioma')}</h2>
        <span className="muted">{t('O idioma da interface e dos nomes do jogo (máquinas, itens e receitas) neste computador. Não muda nada nos workspaces: cada participante vê no seu idioma.')}</span>
      </div>
      <div className="set-versions" role="radiogroup" aria-label={t('Idioma')}>
        {languages().map((l) => {
          const f = l.imported ? importedLanguage(l.code) : null
          return (
            <div key={l.code} className="set-version-row">
              <button type="button" role="radio" aria-checked={l.code === atual} className="set-version" onClick={() => void escolher(l.code)}>
                <span className="set-version-radio" />
                <span className="grow" style={{ gap: 2 }}>
                  <b>
                    {l.name}
                    {l.code === atual && <span className="set-version-tag on">{t('em uso')}</span>}
                  </b>
                  <span className="muted small">
                    {f ? t('Carregado de arquivo · {p}% da interface traduzida', { p: cobertura(f) }) : l.code === 'pt-BR' ? t('Original do app (padrão)') : t('Vem com o app')}
                  </span>
                </span>
              </button>
              {f ? (
                <button type="button" className="btn-icon set-version-remove" title={t('Remover o idioma {nome} deste computador', { nome: l.name })} aria-label={t('Remover o idioma {nome}', { nome: l.name })} onClick={() => void remover(l.code, l.name)}>
                  <Icon name="trash" size={15} />
                </button>
              ) : (
                <span className="set-version-remove-gap" aria-hidden="true" />
              )}
            </div>
          )
        })}
      </div>

      <section className="set-group set-lang-files">
        <div className="set-group-title">{t('Traduzir para outro idioma')}</div>
        <p className="muted small set-note">
          {t('O arquivo de tradução traz todos os textos do app e os nomes do jogo, em português e em inglês, com um campo para a tradução de cada um. Traduza, carregue aqui e o idioma novo entra na lista.')}
        </p>
        <div className="set-versions">
          <button type="button" className="set-version-add" onClick={() => void baixar()}>
            <Icon name="download" size={15} stroke={2.2} />
            <span className="grow" style={{ gap: 2 }}>
              <b>{t('Baixar arquivo de tradução')}</b>
              <span className="muted small">{t('{n} textos da interface e {g} nomes do jogo (JSON).', { n: KEYS.length, g: Object.keys(allGameNames()).length })}</span>
            </span>
          </button>
          <button type="button" className="set-version-add" disabled={busy} onClick={() => void carregar()}>
            <Icon name="upload" size={15} stroke={2.2} />
            <span className="grow" style={{ gap: 2 }}>
              <b>{t('Carregar arquivo traduzido')}</b>
              <span className="muted small">{t('Um arquivo de tradução preenchido: o idioma dele passa a aparecer na lista acima.')}</span>
            </span>
          </button>
        </div>
      </section>
    </>
  )
}
