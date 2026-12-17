import { useEffect, useState } from 'react'
import { keyboardDefaults } from '../../lib/data'
import { button, field, panel } from '../../lib/styles'
import type { Notify } from '../../lib/types'
import { Icon } from '../ui/Icon'
import { Modal } from '../ui/Modal'
import { SectionTitle } from '../ui/SectionTitle'

const actions = ['Jump', 'Attack', 'Use Item', 'Sprint', 'Sneak', 'Hotbar Next', 'Hotbar Prev', 'Radial Menu']
const padKeys = ['South', 'East', 'West', 'North', 'LT', 'RT', 'LB', 'RB', 'LS', 'RS', 'D-pad Up', 'D-pad Down']
const psKeys = ['Cross', 'Circle', 'Square', 'Triangle', 'L2', 'R2', 'L1', 'R1', 'L3', 'R3', 'D-pad Up', 'D-pad Down']
const xboxKeys = ['A', 'B', 'X', 'Y', ...padKeys.slice(4)]

function Controller({ notify }: { notify: Notify }) {
  const [platform, setPlatform] = useState('Xbox')
  const [curve, setCurve] = useState('Linear')
  const [assignment, setAssignment] = useState([0, 5, 4, 8, 9, 7, 6, 3])
  const [edit, setEdit] = useState(-1)
  const [values, setValues] = useState([0.15, 0.15, 0.65, 0.55])
  const keys = platform === 'Xbox' ? xboxKeys : psKeys

  function remap(key: number) {
    setAssignment((p) => p.map((k, i) => (i === edit ? key : k === key ? p[edit] : k)))
    notify(`${actions[edit]} mapped to ${keys[key]}`)
    setEdit(-1)
  }

  return (
    <div className="grid gap-3 md:grid-cols-[1.15fr_1fr]">
      <section className={`${panel} p-4 sm:p-5`}>
        <SectionTitle icon="pad" title="Controller Layout" />
        <div className="mb-4 flex gap-2">
          {['Xbox', 'PlayStation'].map((v) => (
            <button
              key={v}
              className={`${button} ${v === platform ? 'text-ice' : ''}`}
              aria-pressed={v === platform}
              onClick={() => setPlatform(v)}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="recess grid place-items-center bg-slot p-2">
          <svg
            aria-label={`${platform} controller layout`}
            role="img"
            viewBox="0 0 400 206"
            className="h-[clamp(96px,20dvh,190px)] w-full max-w-[420px]"
          >
            <path
              d="M103 38 130 25h140l27 13c47 0 63 42 74 104 9 60-32 62-56 27l-24-32H109l-24 32c-25 35-65 32-56-27C40 80 56 38 103 38Z"
              fill="#303642"
              stroke="#596578"
              strokeWidth="3"
            />
            <path d="M99 38h47m108 0h47" stroke="#38bdf8" strokeWidth="6" />
            <path d="M181 67h9m20 0h9" stroke="#a5bcc9" strokeWidth="4" />
            <circle cx="200" cy="48" r="10" fill="#19222c" stroke="#38bdf8" />
            {[
              [platform === 'Xbox' ? 110 : 160, platform === 'Xbox' ? 80 : 106],
              [238, 106],
            ].map(([x, y]) => (
              <g key={x}>
                <circle cx={x} cy={y} r="22" fill="#131820" stroke="#637189" strokeWidth="2" />
                <circle cx={x} cy={y} r="14" fill="#333c49" stroke="#49596f" />
              </g>
            ))}
            <path
              transform={platform === 'Xbox' ? 'translate(140 108)' : 'translate(110 80)'}
              d="M-6-17H6v11h11V6H6v11H-6V6h-11V-6h11Z"
              fill="#17202c"
              stroke="#8192a8"
            />
            {[
              [290, 105],
              [311, 84],
              [269, 84],
              [290, 63],
            ].map(([x, y], i) => (
              <g key={i}>
                <circle cx={x} cy={y} r="12" fill="#151e28" stroke={['#79e3b4', '#ff9684', '#76c7ff', '#faca70'][i]} />
                <text x={x} y={y + 4} textAnchor="middle" fill="#fff" fontSize="11">
                  {platform === 'Xbox' ? xboxKeys[i] : ['×', '○', '□', '△'][i]}
                </text>
              </g>
            ))}
          </svg>
        </div>
        <h3 className="my-3 font-bold">Action Mapping</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          {actions.map((a, i) => (
            <button key={a} className={`${button} justify-between!`} onClick={() => setEdit(i)}>
              {a}
              <kbd className="recess bg-slot px-2 py-0.5 font-mono text-xs text-ice">{keys[assignment[i]]}</kbd>
            </button>
          ))}
        </div>
      </section>

      <section className={`${panel} self-start p-4 sm:p-5`}>
        <SectionTitle icon="signal" title="Input Tuning" />
        <div className="grid gap-x-4 sm:grid-cols-2">
          {['Left Deadzone', 'Right Deadzone', 'X Sensitivity', 'Y Sensitivity'].map((v, i) => (
            <label key={v} className="grid">
              <span className="flex justify-between gap-3 text-sm font-bold">
                {v}
                <output className="font-mono text-ice">{values[i].toFixed(2)}</output>
              </span>
              <input
                type="range"
                min="0"
                max="1"
                step=".01"
                className="min-h-11 w-full accent-ice"
                value={values[i]}
                onChange={(e) => setValues((p) => p.map((x, j) => (i === j ? Number(e.target.value) : x)))}
              />
            </label>
          ))}
        </div>
        <label className="grid gap-2 text-sm font-bold">
          Aim Curve
          <select className={field} value={curve} onChange={(e) => setCurve(e.target.value)}>
            {['Linear', 'Exponential', 'Dynamic'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <svg aria-label={`${curve} input response`} role="img" viewBox="0 0 220 80" className="recess mt-3 h-20 w-full bg-slot">
          <path d="M10 10v60h200" fill="none" stroke="#565966" />
          <path
            d={
              curve === 'Linear'
                ? 'M10 69 210 10'
                : curve === 'Exponential'
                  ? 'M10 69Q170 69 210 10'
                  : 'M10 69C100 69 120 10 210 10'
            }
            fill="none"
            stroke="#38bdf8"
            strokeWidth="3"
          />
        </svg>
        <button
          className={`${button} mt-3 w-full`}
          onClick={() => {
            setValues([0.15, 0.15, 0.65, 0.55])
            setCurve('Linear')
            setAssignment([0, 5, 4, 8, 9, 7, 6, 3])
            notify('Default controller layout restored')
          }}
        >
          Reset to Defaults
        </button>
      </section>

      {edit >= 0 && (
        <Modal title={`Remap ${actions[edit]}`} close={() => setEdit(-1)}>
          <p className="mb-3 text-sm text-muted">
            Choose a controller button. If it’s already mapped, the two actions swap buttons.
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {keys.map((b, i) => (
              <button className={button} key={b} onClick={() => remap(i)}>
                {b}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}

export function Controls({
  notify,
  binds,
  setBinds,
  device,
  setDevice,
}: {
  notify: Notify
  binds: string[][]
  setBinds: (b: string[][]) => void
  device: string
  setDevice: (v: string) => void
}) {
  const [edit, setEdit] = useState<number | null>(null)
  const [sense, setSense] = useState(0.55)
  const [raw, setRaw] = useState(true)

  function bind(code: string, label: string) {
    if (edit === null) return
    setBinds(
      binds.map(([a, c, k], i) =>
        i === edit ? [a, code, label] : c === code ? [a, binds[edit][1], binds[edit][2]] : [a, c, k],
      ),
    )
    notify(`${binds[edit][0]} mapped to ${label}`)
    setEdit(null)
  }

  useEffect(() => {
    if (edit === null) return
    function capture(e: KeyboardEvent) {
      if (e.code === 'Escape' || e.code === 'Tab' || !e.code) return
      e.preventDefault()
      e.stopImmediatePropagation()
      const label =
        keyboardDefaults.find((k) => k[1] === e.code)?.[2] || (e.key.length === 1 ? e.key.toUpperCase() : e.key)
      bind(e.code, label)
    }
    window.addEventListener('keydown', capture, true)
    return () => window.removeEventListener('keydown', capture, true)
  }, [edit, binds])

  const row = (i: number) => (
    <button
      className={`${button} min-w-0 justify-between! gap-1! px-2! text-left`}
      key={binds[i][0]}
      onClick={() => setEdit(i)}
    >
      {binds[i][0]}{' '}
      <kbd className="recess shrink-0 bg-slot px-1.5 py-0.5 font-mono text-xs text-ice">{binds[i][2]}</kbd>
    </button>
  )

  return (
    <div className="grid gap-2.5">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Input device">
        {['Keyboard & Mouse', 'Controller (Xbox / PlayStation)'].map((v, i) => (
          <button
            key={v}
            className={`${button} ${device === v ? 'border-ice! bg-[#183346] text-ice' : ''}`}
            aria-pressed={device === v}
            onClick={() => setDevice(v)}
          >
            <Icon name={i ? 'pad' : 'keyboard'} size={16} />
            {v}
          </button>
        ))}
      </div>

      <div hidden={device !== 'Keyboard & Mouse'}>
        <div className="grid items-start gap-3 lg:grid-cols-[1.45fr_1fr]">
          <section className={`${panel} p-3`}>
            <SectionTitle icon="keyboard" title="Keybinds" />
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">{binds.slice(0, 12).map((_, i) => row(i))}</div>
            <h3 className="mt-3 mb-1 flex items-center gap-2 text-sm font-bold">
              Hotbar <span className="font-mono text-xs text-muted">1–9</span>
            </h3>
            <div className="grid grid-cols-5 gap-1 sm:grid-cols-9">
              {binds.slice(12).map(([a, , k], i) => (
                <button
                  key={a}
                  aria-label={`${a}, bound to ${k}`}
                  title={a}
                  className={`${button} min-w-0 px-1! font-mono text-ice`}
                  onClick={() => setEdit(i + 12)}
                >
                  {k}
                </button>
              ))}
            </div>
          </section>

          <section className={`${panel} p-3`}>
            <SectionTitle icon="signal" title="Mouse Input" />
            <label className="grid text-sm">
              <span className="flex justify-between gap-2">
                Mouse Sensitivity <output className="font-mono text-ice">{Math.round(sense * 100)}%</output>
              </span>
              <input
                type="range"
                min="0"
                max="1"
                step=".01"
                value={sense}
                onChange={(e) => setSense(Number(e.target.value))}
                className="min-h-11 w-full accent-ice"
              />
            </label>
            <label className="recess flex min-h-11 cursor-pointer items-center justify-between bg-slot px-2 text-sm">
              Raw Input{' '}
              <input
                type="checkbox"
                role="switch"
                checked={raw}
                onChange={(e) => setRaw(e.target.checked)}
                className="size-4 accent-ice"
              />
            </label>
            <button
              className={`${button} mt-3 w-full`}
              onClick={() => {
                setSense(0.55)
                setRaw(true)
                setBinds(keyboardDefaults)
                notify('Default keyboard and mouse settings restored')
              }}
            >
              Reset to Defaults
            </button>
          </section>
        </div>
      </div>

      <div hidden={device === 'Keyboard & Mouse'}>
        <Controller notify={notify} />
      </div>

      {edit !== null && (
        <Modal title={`Rebind ${binds[edit][0]}`} close={() => setEdit(null)}>
          <p className="mb-3 text-sm text-muted">Press a key or choose a mouse button. Existing bindings will swap.</p>
          <div className="grid grid-cols-3 gap-2">
            {['LMB', 'MMB', 'RMB'].map((v, i) => (
              <button key={v} className={button} onClick={() => bind(`Mouse${i}`, v)}>
                {v}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}
