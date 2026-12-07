import { useMemo } from 'react'
import { iconOf, recipeIn, recipeName, recipes, recipesByBuilding, versionsWith } from '../game'
import { IconSelect } from './IconSelect'
import { t } from '../i18n'

type Props = {
  buildingId: string
  value: string | null
  onChange: (recipeId: string | null) => void
  /** "node": dentro do card no board; "panel": painel do card. */
  size: 'node' | 'panel'
}

// Seletor de receita: ícone do produto principal (primeira saída) e marca "ALT" nas alternativas.
export function RecipeSelect({ buildingId, value, onChange, size }: Props) {
  const options = useMemo(() => {
    const list = (recipesByBuilding[buildingId] ?? []).map((r) => ({
      id: r.id,
      label: r.name,
      icon: iconOf(r.outs[0]?.item),
      badge: r.alternate ? 'ALT' : undefined
    }))
    // Receita escolhida que não existe na versão do jogo do workspace: continua visível, marcada.
    if (value && !recipes[value]) {
      const other = versionsWith(value)[0]
      const r = other ? recipeIn(other, value) : null
      list.unshift({ id: value, label: t('{receita} (fora desta versão)', { receita: recipeName(value) }), icon: iconOf(r?.outs[0]?.item), badge: undefined })
    }
    return list
  }, [buildingId, value])
  return (
    <IconSelect
      size={size}
      options={options}
      value={value}
      onChange={onChange}
      placeholder={t('Escolher receita…')}
      none={{ label: t('Sem receita') }}
      searchPlaceholder={t('Buscar receita')}
      ariaLabel={t('Receita')}
    />
  )
}
