import { useTranslation } from 'react-i18next'
import type { GraphicsStyle } from './graphics'

export function StylePicker({ value, options, onChange }: {
  value: GraphicsStyle
  options: GraphicsStyle[]
  onChange: (style: GraphicsStyle) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="segments" role="group" aria-label={t('world.graphics')}>
      {options.map((s) => (
        <button key={s} aria-pressed={s === value} onClick={() => onChange(s)}>{t(`world.style.${s}`)}</button>
      ))}
    </div>
  )
}
