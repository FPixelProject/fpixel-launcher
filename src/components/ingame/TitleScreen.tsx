import { useState } from 'react'
import { playModes } from '../../lib/data'
import { button, panel, primary } from '../../lib/styles'
import type { Look, PlayMode } from '../../lib/types'
import { Doll } from '../ui/Doll'
import { Icon } from '../ui/Icon'
import { Modal } from '../ui/Modal'

export function TitleScreen({
  look,
  openFriends,
  choose,
  options,
}: {
  look: Look
  openFriends: () => void
  choose: (v: PlayMode) => void
  options: () => void
}) {
  const [cape, setCape] = useState(true)
  const [angle, setAngle] = useState(-18)
  const [quit, setQuit] = useState(false)
  const [closed, setClosed] = useState(false)

  return (
    <section
      className={`${panel} relative isolate grid min-h-full content-center overflow-hidden bg-[#142330] p-3 sm:p-5 lg:grid-cols-[1.28fr_1fr] lg:items-center lg:px-10`}
    >
      <img
        alt=""
        src="/fpixel/portal.webp"
        onError={(e) => {
          e.currentTarget.hidden = true
        }}
        className="absolute inset-0 -z-30 h-full w-full scale-110 object-cover motion-safe:animate-[panorama_34s_ease-in-out_infinite_alternate]"
      />
      <div className="absolute inset-0 -z-20 bg-[linear-gradient(90deg,#101a26e8,#0d1825a3_53%,#101b269e),linear-gradient(0deg,#08101be8,transparent_80%)]" />
      <div className="pointer-events-none absolute inset-2 -z-10 border border-[#9fd9ec44]" />
      <button onClick={openFriends} className={`${button} absolute top-3 right-3 z-10 bg-[#17242f] sm:top-5 sm:right-5`}>
        <Icon name="people" size={17} className="text-ice" /> Friends List <span className="size-2 bg-online" />
      </button>

      <div className="mx-auto mt-12 w-full max-w-[340px]">
        <div className="mb-2 text-center">
          <span className="inline-flex items-center gap-2 font-mono text-xs font-bold tracking-[.18em] text-ice">
            <Icon name="cube" size={17} /> STAGING EDITION
          </span>
          <h2 className="text-[clamp(2.8rem,7vw,6.1rem)] leading-none font-bold tracking-[-.08em] [text-shadow:0_5px_0_#0a111a]">
            FPixel <span className="text-ice">v3</span>
          </h2>
          <p className="mt-1 text-sm text-[#dce6ef]">Java + Bedrock Hybrid</p>
        </div>

        {closed ? (
          <div className="recess grid gap-3 bg-void p-4 text-center">
            <p>Game preview closed.</p>
            <button className={primary} onClick={() => setClosed(false)}>
              Return to Title
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {playModes.map((p) => (
              <button key={p.name} className={`${button} col-span-2 bg-[#252833]`} onClick={() => choose(p.name)}>
                <Icon name={p.icon} size={16} className="text-ice" />
                {p.name === 'Realms' ? 'Realms / Shared Worlds' : p.name}
              </button>
            ))}
            <button className={`${button} bg-[#252833]`} onClick={options}>
              Options
            </button>
            <button className={`${button} bg-[#252833]`} onClick={() => setQuit(true)}>
              Quit Game
            </button>
          </div>
        )}
      </div>

      {!closed && (
        <aside className={`${panel} mx-auto mt-3 w-full max-w-[318px] bg-[#151d29ea] p-3 lg:mt-10`}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="font-mono text-xs tracking-wide text-ice">PLAYER SHOWCASE</p>
              <strong>Jay_V0</strong>
            </div>
            <span className="border border-[#68512f] bg-[#33271b] px-1.5 py-0.5 font-mono text-xs font-bold text-gold">
              OWNER
            </span>
          </div>
          <div className="recess relative mt-2 grid h-[clamp(144px,34dvh,330px)] place-items-center overflow-hidden bg-[radial-gradient(ellipse_at_center,#34566d,#131c2b_76%)] [&_svg[role=img]]:h-[clamp(130px,30dvh,255px)]">
            <span
              className="absolute right-1 left-1 bottom-4 h-5 -skew-x-12 border-y border-[#39627e] bg-[#244054]"
              aria-hidden="true"
            />
            <Doll {...look} angle={angle} cape={cape ? look.cape : undefined} showcase={cape} />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button className={button} onClick={() => setAngle((a) => (a <= -65 ? 35 : a - 25))}>
              <Icon name="rotate" size={14} /> Rotate
            </button>
            <button className={`${button} ${cape ? 'text-ice' : ''}`} aria-pressed={cape} onClick={() => setCape(!cape)}>
              Cape {cape ? 'On' : 'Off'}
            </button>
          </div>
        </aside>
      )}

      {quit && (
        <Modal title="Quit Game?" close={() => setQuit(false)}>
          <p className="mb-3 text-sm text-muted">
            Close the current game preview. Your launcher session stays open.
          </p>
          <button
            className={`${button} w-full border-[#ac5258]! bg-[#3d2127] text-[#ffb6b6]`}
            onClick={() => {
              setClosed(true)
              setQuit(false)
            }}
          >
            Quit Preview
          </button>
        </Modal>
      )}
    </section>
  )
}
