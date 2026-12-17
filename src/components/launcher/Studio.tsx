import { useRef, useState } from 'react'
import { button, panel, primary } from '../../lib/styles'
import type { Look, Notify } from '../../lib/types'
import { Avatar } from '../ui/Avatar'
import { Doll } from '../ui/Doll'
import { Icon } from '../ui/Icon'
import { SectionTitle } from '../ui/SectionTitle'

function Upload({ title, file, onFile }: { title: string; file: string; onFile: (f?: File) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <div>
      <input
        ref={ref}
        type="file"
        accept=".png,image/png"
        aria-label={title}
        className="hidden"
        onChange={(e) => {
          onFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <button
        className={`flex min-h-24 w-full flex-col items-center justify-center gap-1 border-2 border-dashed bg-slot p-3 text-center text-sm hover:border-ice ${
          over ? 'border-ice' : 'border-[#525260]'
        }`}
        onClick={() => ref.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          onFile(e.dataTransfer.files[0])
        }}
      >
        <Icon name="upload" className="text-ice" />
        <strong>{title}</strong>
        <span className="max-w-full truncate text-muted">{file || 'Drop here or browse files'}</span>
      </button>
    </div>
  )
}

export function Studio({ notify, save }: { notify: Notify; save: (look: Look) => void }) {
  const [slim, setSlim] = useState(false)
  const [spin, setSpin] = useState(false)
  const [walk, setWalk] = useState(false)
  const [angle, setAngle] = useState(-12)
  const [preset, setPreset] = useState(0)
  const [skin, setSkin] = useState({ name: '', url: '' })
  const [cape, setCape] = useState({ name: '', url: '' })
  const [vault, setVault] = useState(false)

  function readFile(f: File | undefined, isSkin: boolean) {
    if (!f) return
    if (!f.name.toLowerCase().endsWith('.png') || f.size > 4_000_000) {
      notify('Choose a PNG file smaller than 4 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        if (isSkin && (img.width !== 64 || img.height !== 64)) {
          notify('Skin PNG must be exactly 64 × 64 pixels.')
          return
        }
        ;(isSkin ? setSkin : setCape)({ url: String(reader.result), name: f.name })
        notify(`${f.name} loaded into preview`)
      }
      img.onerror = () => notify('Could not read this PNG.')
      img.src = String(reader.result)
    }
    reader.readAsDataURL(f)
  }

  return (
    <div className="grid gap-3 md:grid-cols-[1.1fr_1fr]">
      <section className={`${panel} p-4 sm:p-5`}>
        <SectionTitle icon="skin" title="Character Preview" detail={slim ? 'SLIM MODEL' : 'CLASSIC MODEL'} />
        <div className="recess grid h-[clamp(166px,34dvh,310px)] place-items-center overflow-hidden bg-[#171f2a] bg-[radial-gradient(ellipse_at_center,#31485a,transparent_64%),linear-gradient(#31425255_1px,transparent_1px),linear-gradient(90deg,#31425255_1px,transparent_1px)] bg-size-[auto,24px_24px,24px_24px] [&_svg[role=img]]:h-[clamp(145px,30dvh,222px)]">
          <Doll preset={preset} slim={slim} spin={spin} walk={walk} angle={angle} skin={skin.url} cape={cape.url} />
        </div>
        <label className="mt-4 flex flex-wrap items-center gap-3 text-sm">
          Rotation{' '}
          <input
            className="min-w-24 flex-1 accent-ice"
            type="range"
            min={-180}
            max={180}
            value={angle}
            onChange={(e) => {
              setSpin(false)
              setAngle(Number(e.target.value))
            }}
          />
          <output className="font-mono">{angle}°</output>
        </label>
        <div className="mt-4 flex flex-wrap gap-2">
          {(
            [
              [spin, setSpin, 'Auto Rotate', 'rotate'],
              [walk, setWalk, 'Walk', 'play'],
            ] as const
          ).map(([on, set, label, ico]) => (
            <button key={label} className={`${button} ${on ? 'text-ice' : ''}`} aria-pressed={on} onClick={() => set(!on)}>
              <Icon name={ico} size={15} />
              {label}
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {['Classic (4px)', 'Slim (3px)'].map((name, i) => (
            <button
              key={name}
              className={`${button} ${slim === Boolean(i) ? 'text-ice' : 'text-muted'}`}
              aria-pressed={slim === Boolean(i)}
              onClick={() => setSlim(Boolean(i))}
            >
              {name}
            </button>
          ))}
        </div>
      </section>

      <section className={`${panel} p-4 sm:p-5`}>
        <SectionTitle icon="upload" title="Skin & Cape Assets" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Upload title="Upload 64×64 Skin PNG" file={skin.name} onFile={(f) => readFile(f, true)} />
          <Upload title="Upload Cape PNG" file={cape.name} onFile={(f) => readFile(f, false)} />
        </div>
        <h3 className="mt-5 mb-2 font-bold">Skin Presets</h3>
        <div className="grid grid-cols-3 gap-2">
          {['Gateway', 'Void Walker', 'Moss Scout'].map((n, i) => (
            <button
              key={n}
              onClick={() => {
                setPreset(i)
                setSkin({ name: '', url: '' })
              }}
              aria-pressed={preset === i && !skin.url}
              className={`${button} flex-col py-3 ${preset === i && !skin.url ? 'text-ice' : ''}`}
            >
              <Avatar index={i} size={40} />
              {n}
            </button>
          ))}
        </div>
        <button
          className={`${primary} mt-5 w-full`}
          onClick={() => {
            save({ preset, slim, skin: skin.url, cape: cape.url })
            notify('Look saved to the title screen for this session')
          }}
        >
          Save to FPixel Account
        </button>
        <button
          aria-expanded={vault}
          onClick={() => setVault(!vault)}
          className="mt-5 flex min-h-14 w-full items-center gap-3 border border-[#70532b] bg-[#352819] p-3 text-left text-gold"
        >
          <Icon name="box" />
          <span className="flex-1 font-bold">
            Migration Claim Vault <span className="block text-sm font-normal text-[#efd7a5]">2 claimed v2 items</span>
          </span>
          <Icon name="chevron" />
        </button>
        {vault && (
          <div className="recess grid gap-1 bg-slot p-3 text-sm">
            Founder&apos;s Cape · Claimed
            <br />
            Legacy Explorer Skin · Claimed
          </div>
        )}
      </section>
    </div>
  )
}
