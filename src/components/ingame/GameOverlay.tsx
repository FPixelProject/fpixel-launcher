import { useEffect, useState } from 'react'
import { games } from '../../lib/data'
import { button, panel, primary } from '../../lib/styles'
import type { Recent } from '../../lib/types'
import { Icon } from '../ui/Icon'
import { Modal } from '../ui/Modal'
import { SceneArt } from '../ui/SceneArt'
import { SectionTitle } from '../ui/SectionTitle'

const wheelActions = [
  { name: 'Inventory', icon: 'grid' },
  { name: 'Party', icon: 'people' },
  { name: 'Cloud Worlds', icon: 'cloud' },
  { name: 'Settings', icon: 'pad' },
  { name: 'Storage', icon: 'box' },
  { name: 'Spawn', icon: 'home' },
]

export function GameOverlay({
  navigate,
  play,
  radial,
}: {
  navigate: (target: string) => void
  play: (entry: Recent) => void
  radial: string
}) {
  const [active, setActive] = useState('')
  const [wheel, setWheel] = useState(true)
  const menu = [...games.map((g) => g.name), 'Cloud Worlds']

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.repeat ||
        document.querySelector('dialog[open]') ||
        (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName))
      ) {
        return
      }
      if (e.code === radial) setWheel((v) => !v)
      else if (/^[1-6]$/.test(e.key)) setActive([...games.map((g) => g.name), 'Cloud Worlds'][Number(e.key) - 1])
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [radial])

  return (
    <div className="mx-auto grid max-w-[1100px] items-start gap-4 lg:grid-cols-[1.2fr_1fr]">
      <section className={`${panel} p-3`}>
        <SectionTitle icon="grid" title="FPixel Game & Cloud World Menu" />
        <p className="mb-2 text-sm text-muted">Choose a destination or press number keys 1–6.</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {menu.map((n, i) => (
            <button className={`${panel} text-left hover:border-ice`} key={n} onClick={() => setActive(n)}>
              <div className="relative">
                <SceneArt index={i} className="h-[clamp(46px,12dvh,115px)]" />
                <kbd className="absolute top-1 left-1 bg-void px-1.5 py-0.5 text-xs text-ice">[{i + 1}]</kbd>
              </div>
              <span className="block p-2 text-sm font-bold break-words">{n}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-3">
        <aside aria-label="Scoreboard" className={`${panel} ml-auto w-full max-w-56 bg-[#17171deb] p-3`}>
          <h3 className="border-b border-edge pb-2 font-bold text-ice">FPixel v3 • Staging</h3>
          <p className="mt-2 text-sm">
            Rank: <strong className="text-gold">OWNER</strong>
          </p>
          <p className="text-sm">
            Coins: <strong className="text-gold">9,730</strong>
          </p>
        </aside>

        <section className={`${panel} bg-[#17171df0] p-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">Radial Quick Actions</h3>
            <button className={button} aria-expanded={wheel} onClick={() => setWheel(!wheel)}>
              {wheel ? 'Hide' : 'Show'} wheel
            </button>
          </div>
          {wheel && (
            <div className="relative mx-auto my-2 aspect-square w-full max-w-[clamp(220px,36dvh,290px)]">
              <div className="absolute inset-[18%] rounded-full border-2 border-dashed border-[#436479] bg-[#141b28]" />
              <div aria-hidden="true" className="absolute inset-1/2 -translate-1/2">
                <div className="absolute left-1/2 h-px w-5 -translate-x-1/2 bg-ice" />
                <div className="absolute top-1/2 h-5 w-px -translate-y-1/2 bg-ice" />
              </div>
              {wheelActions.map((a, i) => {
                const theta = (i * Math.PI) / 3 - Math.PI / 2
                return (
                  <button
                    className="bevel absolute flex min-h-11 w-[80px] -translate-1/2 flex-col items-center justify-center gap-0.5 bg-panel px-1 py-1 text-center text-sm leading-tight hover:border-ice hover:text-ice"
                    style={{ left: `${50 + Math.cos(theta) * 33}%`, top: `${50 + Math.sin(theta) * 36}%` }}
                    key={a.name}
                    onClick={() => (a.name === 'Spawn' ? setActive('Staging Spawn') : navigate(a.name))}
                  >
                    <Icon name={a.icon} size={15} className="text-ice" />
                    {a.name}
                  </button>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {active && (
        <Modal title={active} close={() => setActive('')}>
          <p className="mb-4 text-muted">
            {active === 'Cloud Worlds'
              ? 'Open your private cloud world list in the launcher.'
              : 'Preview this destination. No live game server will be contacted.'}
          </p>
          <button
            className={`${primary} w-full`}
            onClick={() => {
              if (active === 'Cloud Worlds') navigate(active)
              else {
                play({
                  name: active,
                  mode: 'Minigames',
                  art: Math.max(
                    0,
                    games.findIndex((g) => g.name === active),
                  ),
                  time: Date.now(),
                })
              }
              setActive('')
            }}
          >
            Confirm Destination
          </button>
        </Modal>
      )}
    </div>
  )
}
