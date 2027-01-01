import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Overrides, Spin, World } from './physics'

const SPINS: Spin[] = ['locked', 'resonant', 'free']
// Pressure and starlight span many powers of ten, so their sliders are logarithmic.
const toPressure = (x: number) => (x <= -4 ? 0 : 10 ** x)

/** Change what nobody knows (or what you wish were different) and see what the planet becomes. */
export function LabPanel({ world: w, overrides: o, onChange }: {
  world: World
  overrides: Overrides
  /** Merges a change; null resets everything. */
  onChange: (change: Overrides | null) => void
}) {
  const { t, i18n } = useTranslation()
  const number = (x: number) => x.toLocaleString(i18n.language, { maximumSignificantDigits: 2 })

  const slider = (label: string, text: string, value: number, [min, max, step]: [number, number, number], change: (x: number) => void): ReactNode => (
    <label>
      <span>{label} <output>{text}</output></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => change(Number(e.target.value))} />
    </label>
  )

  return (
    <section className="world__lab" aria-label={t('world.lab')}>
      <h2>🧪 {t('world.lab')}</h2>
      <label>
        <span>{t('world.rotation')}</span>
        <select value={w.spin} onChange={(e) => onChange({ spin: e.target.value as Spin })}>
          {SPINS.map((s) => <option key={s} value={s}>{t(`world.spin.${s}`)}</option>)}
        </select>
      </label>
      {slider(t('world.starlight'), `${number(w.flux)} × ${t('world.earth')}`, Math.log10(o.flux ?? 1), [-2, 2, 0.02], (x) => onChange({ flux: 10 ** x }))}
      {w.solid && slider(t('world.pressure'), `${number(w.pressure)} bar`, Math.max(-4, Math.log10(w.pressure || 1e-4)), [-4, 2, 0.05], (x) => onChange({ pressure: toPressure(x) }))}
      {w.solid && slider(t('world.water'), `${Math.round(w.water * 100)} %`, w.water, [0, 1, 0.01], (x) => onChange({ water: x }))}
      {w.solid && slider(t('world.clouds'), `${Math.round(w.clouds * 100)} %`, w.clouds, [0, 1, 0.01], (x) => onChange({ clouds: x }))}
      <label className="world__check">
        <input type="checkbox" checked={w.rings} onChange={(e) => onChange({ rings: e.target.checked })} /> {t('world.rings')}
      </label>
      {w.solid && (
        <label className="world__check">
          <input type="checkbox" checked={w.life} onChange={(e) => onChange({ life: e.target.checked })} /> {t('world.life')}
        </label>
      )}
      <div className="world__row">
        <button onClick={() => onChange({ seed: Math.floor(Math.random() * 1e4) })}>🎲 {t('world.shuffle')}</button>
        <button onClick={() => onChange(null)} disabled={Object.keys(o).length === 0}>{t('world.reset')}</button>
      </div>
    </section>
  )
}
