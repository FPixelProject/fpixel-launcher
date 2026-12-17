import { useState } from 'react'
import { games } from '../../lib/data'
import { button, field, panel, primary } from '../../lib/styles'
import type { Notify, StagedArena } from '../../lib/types'
import { Icon } from '../ui/Icon'
import { Modal } from '../ui/Modal'
import { SectionTitle } from '../ui/SectionTitle'

const mapTools = [
  { name: 'Spawn Points', icon: 'home', color: '#6df2c6', mark: 'S' },
  { name: 'Team Beds', icon: 'box', color: '#ff9691', mark: 'B' },
  { name: 'Item Generators', icon: 'bolt', color: '#ffd378', mark: 'G' },
  { name: 'Void/Zone Bounds', icon: 'grid', color: '#c5a4ff', mark: 'Z' },
  { name: 'Prop Markers', icon: 'cube', color: '#84d7ff', mark: 'P' },
]

const mapSize = 9
const mapCells = Array.from({ length: mapSize * mapSize }, (_, i) => ({
  x: i % mapSize,
  y: Math.floor(i / mapSize),
})).sort((a, b) => a.x + a.y - b.x - b.y)

const tilePos = (x: number, y: number) => [340 + (x - y) * 32, 53 + (x + y) * 15]
const seededMarkers: Record<string, number> = { '1,4': 0, '7,4': 0, '1,3': 1, '7,5': 1, '4,4': 2 }

export function MapMaker({
  notify,
  publishArena,
}: {
  notify: Notify
  publishArena: (arena: StagedArena) => void
}) {
  const [tool, setTool] = useState(0)
  const [marks, setMarks] = useState<Record<string, number>>(seededMarkers)
  const [cell, setCell] = useState([4, 4])
  const [name, setName] = useState('Gateway Arena')
  const [game, setGame] = useState('Bedwars')
  const [min, setMin] = useState('2')
  const [max, setMax] = useState('8')
  const [published, setPublished] = useState('')
  const [test, setTest] = useState(false)

  const version = JSON.stringify([name.trim(), game, min, max, marks])
  const valid = Boolean(
    name.trim() && Number.isInteger(+min) && Number.isInteger(+max) && +min >= 1 && +max <= 64 && +max >= +min,
  )

  function place(x: number, y: number) {
    setCell([x, y])
    setMarks((p) => {
      const next = { ...p }
      const key = `${x},${y}`
      if (next[key] === tool) delete next[key]
      else next[key] = tool
      return next
    })
  }

  function run(publish: boolean) {
    if (!valid) {
      notify('Enter a name and a valid player range (1–64).')
      return
    }
    if (!Object.values(marks).includes(0)) {
      notify('Place at least one spawn point first.')
      return
    }
    if (publish) {
      publishArena({ name: name.trim(), game, min: +min, max: +max, markers: { ...marks } })
      setPublished(version)
      notify(`${name.trim()} published to the local staging lobbies`)
    } else {
      setTest(true)
    }
  }

  const draw = (testing = false) => (
    <svg
      role="img"
      aria-label={testing ? 'Read-only map test preview' : 'Voxel arena map. Click a tile to place or remove the selected marker.'}
      viewBox="0 0 680 350"
      className="max-h-full w-full"
    >
      <defs>
        <pattern id={testing ? 'test-grid' : 'arena-grid'} width="26" height="26" patternUnits="userSpaceOnUse">
          <path d="M26 0H0v26" fill="none" stroke="#374452" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width="680" height="350" fill={`url(#${testing ? 'test-grid' : 'arena-grid'})`} />
      {mapCells.map(({ x, y }) => {
        const [a, b] = tilePos(x, y)
        const key = `${x},${y}`
        const p = marks[key]
        const t = mapTools[p]
        const focus = cell[0] === x && cell[1] === y
        const edge = !x || !y || x === 8 || y === 8
        const fill = edge ? '#354658' : (x + y) % 2 ? '#273d40' : '#304c4a'
        return (
          <g key={key}>
            {(x === 8 || y === 8) && (
              <path
                d={`M${a - 32} ${b}L${a} ${b + 15} ${a + 32} ${b} v12 L${a} ${b + 27} ${a - 32} ${b + 12}Z`}
                fill="#182631"
                stroke="#18232d"
              />
            )}
            <path
              d={`M${a} ${b - 15}l32 15-32 15-32-15Z`}
              fill={fill}
              stroke={focus ? '#38bdf8' : '#17252f'}
              strokeWidth={focus ? 2 : 1}
              className={testing ? '' : 'cursor-crosshair hover:fill-[#557d89]'}
              onClick={testing ? undefined : () => place(x, y)}
            />
            {t && (
              <g className="pointer-events-none">
                <path d={`M${a - 9} ${b - 5}h18v13h-18z`} fill="#101824" stroke={t.color} strokeWidth="2" />
                <text x={a} y={b + 5} textAnchor="middle" fill={t.color} fontFamily="monospace" fontSize="11" fontWeight="bold">
                  {t.mark}
                </text>
              </g>
            )}
          </g>
        )
      })}
    </svg>
  )

  return (
    <div className="grid items-start gap-3 lg:grid-cols-[192px_minmax(0,1fr)_238px]">
      <section className={`${panel} p-3`}>
        <SectionTitle icon="grid" title="Tools" />
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-1">
          {mapTools.map((t, i) => (
            <button
              key={t.name}
              className={`${button} justify-start! px-2! text-left ${tool === i ? 'border-ice! bg-[#183346]' : ''}`}
              aria-pressed={tool === i}
              onClick={() => setTool(i)}
            >
              <Icon name={t.icon} size={16} className={tool === i ? 'text-ice' : 'text-muted'} />
              {t.name}
            </button>
          ))}
        </div>
        <p className="mt-3 text-sm text-muted">
          Select a tool, then click a tile. Click the same marker again to remove it.
        </p>
      </section>

      <section className={`${panel} min-w-0 p-3`}>
        <SectionTitle icon="cube" title="Arena Viewport" detail={`${Object.keys(marks).length} markers`} />
        <div className="recess grid h-[clamp(190px,42dvh,420px)] place-items-center overflow-hidden bg-[#141c27]">
          {draw()}
        </div>
        <form
          className="mt-2 flex flex-wrap items-center gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault()
            place(...(cell as [number, number]))
          }}
        >
          <span className="mr-auto text-muted">TILE COORDINATES</span>
          {['X', 'Z'].map((v, i) => (
            <label key={v} className="flex items-center gap-1">
              {v}
              <input
                className={`${field} w-14 px-1!`}
                type="number"
                min="0"
                max="8"
                required
                value={cell[i]}
                onChange={(e) => setCell((c) => c.map((n, j) => (i === j ? Number(e.target.value) : n)))}
              />
            </label>
          ))}
          <button className={button}>Toggle Marker</button>
        </form>
      </section>

      <section className={`${panel} grid gap-2 p-3`}>
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <Icon name="terminal" className="text-ice" /> Inspector
        </h2>
        <label className="grid gap-1 text-sm">
          Arena Name
          <input className={field} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="grid gap-1 text-sm">
          Gamemode
          <select className={field} value={game} onChange={(e) => setGame(e.target.value)}>
            {games.map((g) => (
              <option key={g.name}>{g.name}</option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="grid gap-1 text-sm">
            Min Players
            <input className={field} type="number" min="1" max="64" value={min} onChange={(e) => setMin(e.target.value)} />
          </label>
          <label className="grid gap-1 text-sm">
            Max Players
            <input className={field} type="number" min="1" max="64" value={max} onChange={(e) => setMax(e.target.value)} />
          </label>
        </div>
        <button className={button} onClick={() => run(false)}>
          <Icon name="play" size={15} /> Test Map
        </button>
        <button className={primary} onClick={() => run(true)}>
          Publish to Staging
        </button>
        <p className="text-sm text-muted">
          {published === version
            ? 'Published to local staging'
            : published
              ? 'Unpublished changes · Session only'
              : 'Draft · Session only'}
        </p>
      </section>

      {test && (
        <Modal title={`Testing ${name.trim()}`} close={() => setTest(false)} wide>
          <p className="mb-2 text-sm text-muted">
            {game} · {min}–{max} players · Read-only layout preview
          </p>
          <div className="recess grid max-h-[55dvh] place-items-center bg-slot">{draw(true)}</div>
        </Modal>
      )}
    </div>
  )
}
