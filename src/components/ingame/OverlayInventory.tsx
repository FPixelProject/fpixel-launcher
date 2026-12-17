import { useState } from 'react'
import { item, itemData, recipes, sorted, stackMax } from '../../lib/data'
import { button, field, panel } from '../../lib/styles'
import type { Area, Inventory, Item, Kind, Notify, SlotRef } from '../../lib/types'
import { Doll } from '../ui/Doll'
import { Icon } from '../ui/Icon'
import { SectionTitle } from '../ui/SectionTitle'

function PixelItem({ id }: { id: Kind }) {
  const c = itemData[id][2]
  const design: Record<Kind, string> = {
    sword: 'M13 1h2v5l-7 7 2 2-2 2-2-2-3 3-2-2 3-3-2-2 2-2 2 2z',
    pick: 'M6 2h8v2h2v7h-3V7h-2L3 17l-3-3 9-9H6z',
    bow: 'M3 1h6v2h3v3h2v7h-2v3H9v2H3v-3h5l3-4V7L8 4H3zM2 4h1v11H2z',
    stone: 'M2 4 9 1l7 3v10l-7 4-7-4z',
    wood: 'M2 4 9 1l7 3v10l-7 4-7-4z',
    grass: 'M2 4 9 1l7 3v10l-7 4-7-4z',
    apple: 'M7 5V2h5v2H9v2h5v2h2v6h-2v3H4v-2H2V8h2V5z',
    red: 'M7 3h4v3h3v2h2v6h-4v3H5v-2H2v-5h3V6h2z',
    torch: 'M7 2h5v2h2v4h-3v9H7V8H5V4h2z',
    diamond: 'M6 2h6v2h3v3h2v4h-2v3h-3v2H6v-2H3v-3H1V7h2V4h3z',
    helmet: 'M4 3h10v2h2v10h-4V9H6v6H2V5h2z',
    chest: 'M2 3h5v3h4V3h5l2 6-3 2-2-2v8H5V9l-2 2-3-2z',
    legs: 'M3 2h12v15h-5V8H8v9H3z',
    boots: 'M3 3h5v9h1v5H1v-5h2zm7 0h5v9h2v5h-7z',
    shield: 'M2 2h14v10h-2v3h-3v2H7v-2H4v-3H2z',
    ingot: 'M6 5h8l3 5v3H2v-3z',
    stick: 'M14 1h3v3L4 17H1v-3z',
    bench: 'M2 4 9 1l7 3v10l-7 4-7-4z',
    repeater: 'M2 11h3V8h2V4h2v4h3V3h2v7h2v5H2z',
  }
  const block = ['wood', 'grass', 'stone', 'bench'].includes(id)
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 18 18"
      shapeRendering="crispEdges"
      className="h-[62%] max-h-10 w-[62%] drop-shadow-[1px_2px_0_#000a]"
    >
      <path d={design[id]} fill={c} stroke="#11151c" strokeWidth=".7" />
      {block ? (
        <>
          <path
            d="M2 4 9 7l7-3v10l-7 4-7-4z"
            fill={id === 'grass' ? '#946444' : '#000'}
            opacity={id === 'grass' ? '.85' : '.24'}
          />
          <path d="M9 7l7-3v10l-7 4z" fill="#000" opacity=".24" />
          <path d="m3 8 5 2m-5 2 5 2m2-4 5-2m-5 6 5-2" stroke="#fff" opacity=".23" />
        </>
      ) : (
        <path
          d={id === 'sword' ? 'm12 4-6 7 1 1 6-7z' : id === 'diamond' ? 'M5 6h7v2H5z' : 'M6 5h4v2H6z'}
          fill="#fff"
          opacity=".55"
        />
      )}
    </svg>
  )
}

function ItemSlot({
  value,
  label,
  selected,
  dim,
  onClick,
}: {
  value: Item | null
  label: string
  selected?: boolean
  dim?: boolean
  onClick: (quick: boolean) => void
}) {
  return (
    <div className="group relative min-w-0">
      <button
        aria-label={
          value
            ? `${label}: ${itemData[value.id][0]}, ${value.n}${
                value.durability === undefined ? '' : `, ${value.durability}% durability`
              }`
            : `${label}: empty`
        }
        aria-pressed={selected}
        onClick={(e) => onClick(e.shiftKey)}
        onKeyDown={(e) => {
          if (e.key.toLowerCase() === 'y') {
            e.preventDefault()
            onClick(true)
          }
        }}
        className={`recess relative flex h-[clamp(44px,6.2dvh,52px)] w-full items-center justify-center bg-slot hover:border-ice focus-visible:z-20 ${
          selected ? 'border-ice! bg-[#223b4c]' : ''
        } ${dim ? 'opacity-35' : ''}`}
      >
        {value && (
          <>
            <PixelItem id={value.id} />
            {value.n > 1 && (
              <span className="absolute right-0.5 bottom-0 font-mono text-xs font-bold text-white [text-shadow:1px_1px_#000,-1px_-1px_#000] sm:right-1 sm:bottom-0.5 sm:text-sm">
                {value.n}
              </span>
            )}
            {value.durability !== undefined && (
              <span className="absolute inset-x-1 bottom-1 h-0.5 bg-[#0c0e10]">
                <span className="block h-full bg-online" style={{ width: `${value.durability}%` }} />
              </span>
            )}
          </>
        )}
      </button>
      {value && !dim && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-full left-1/2 z-30 hidden w-max max-w-[min(165px,40vw)] -translate-x-1/2 border border-ice/50 bg-[#10141f] p-2 text-xs shadow-lg group-hover:block group-focus-within:block"
        >
          <strong className="block text-sm text-ice">{itemData[value.id][0]}</strong>
          {itemData[value.id][1]}
          {value.durability !== undefined && <span className="block text-online">Durability {value.durability}%</span>}
        </span>
      )}
    </div>
  )
}

export function OverlayInventory({
  storage,
  inv,
  setInv,
  notify,
}: {
  storage: boolean
  inv: Inventory
  setInv: (v: Inventory) => void
  notify: Notify
}) {
  const [selected, setSelected] = useState<SlotRef | null>(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All')
  const [recipe, setRecipe] = useState(recipes[0])
  const [recipeList, setRecipeList] = useState(true)

  const craftMatch = recipes.find(
    (r) =>
      inv.craft.every((it) => !it || r.requires.some(([id]) => id === it.id)) &&
      r.requires.every(([id, n]) => inv.craft.reduce((s, it) => s + (it?.id === id ? it.n : 0), 0) >= n),
  )

  const clone = (): Inventory => ({
    bag: [...inv.bag],
    chest: [...inv.chest],
    kit: [...inv.kit],
    craft: [...inv.craft],
  })

  function deposit(slots: (Item | null)[], entry: Item, indicesList: number[], vacant = true) {
    let n = entry.n
    for (const i of indicesList) {
      const slot = slots[i]
      if (slot?.id !== entry.id || !n) continue
      const add = Math.min(stackMax(slot) - slot.n, n)
      slots[i] = { ...slot, n: slot.n + add }
      n -= add
    }
    if (n && vacant) {
      const i = indicesList.find((idx) => !slots[idx])
      if (i !== undefined) {
        slots[i] = { ...entry, n }
        n = 0
      }
    }
    return n
  }

  const indices = (n: number, start = 0) => Array.from({ length: n }, (_, i) => i + start)
  const fits = (r: SlotRef, it: Item | null) =>
    !it || r.area !== 'kit' || r.i === 4 || it.id === (['helmet', 'chest', 'legs', 'boots'] as Kind[])[r.i]

  function click(area: Area, i: number, quick: boolean) {
    const target = inv[area][i]
    if (quick && target) {
      const next = clone()
      const dest = storage && area === 'bag' ? 'chest' : 'bag'
      const range =
        dest === 'chest' ? indices(54) : storage || area !== 'bag' ? indices(36) : i < 27 ? indices(9, 27) : indices(27)
      const remaining = deposit(next[dest], target, range)
      next[area][i] = remaining ? { ...target, n: remaining } : null
      setSelected(null)
      setInv(next)
      if (remaining === target.n) notify('No room in the destination')
      return
    }
    if (!selected) {
      if (target) setSelected({ area, i })
      return
    }
    if (selected.area === area && selected.i === i) {
      setSelected(null)
      return
    }
    const picked = inv[selected.area][selected.i]
    if (!picked) {
      setSelected(null)
      return
    }
    if (!fits({ area, i }, picked) || !fits(selected, target)) {
      notify('That item doesn’t fit this equipment slot')
      return
    }
    const next = clone()
    if (target?.id === picked.id && stackMax(target) > 1) {
      const add = Math.min(stackMax(target) - target.n, picked.n)
      next[area][i] = { ...target, n: target.n + add }
      next[selected.area][selected.i] = picked.n > add ? { ...picked, n: picked.n - add } : null
    } else {
      next[area][i] = picked
      next[selected.area][selected.i] = target
    }
    setSelected(null)
    setInv(next)
  }

  function bulk(restock: boolean) {
    const next = clone()
    let moved = 0
    const source = restock ? 'chest' : 'bag'
    const dest = restock ? 'bag' : 'chest'
    for (const i of indices(restock ? 54 : 27)) {
      const entry = next[source][i]
      if (!entry || stackMax(entry) === 1) continue
      const remain = deposit(next[dest], entry, dest === 'chest' ? indices(54) : indices(36), false)
      moved += entry.n - remain
      next[source][i] = remain ? { ...entry, n: remain } : null
    }
    setSelected(null)
    setInv(next)
    notify(moved ? `${moved} items ${restock ? 'restocked' : 'stacked in chest'}` : 'No matching stacks with space')
  }

  function craft(r: typeof recipe, fromGrid: boolean) {
    const next = clone()
    const source = fromGrid ? 'craft' : 'bag'
    if (!r.requires.every(([id, n]) => next[source].reduce((sum, s) => sum + (s?.id === id ? s.n : 0), 0) >= n)) {
      notify('Not enough crafting ingredients')
      return
    }
    r.requires.forEach(([id, n]) => {
      let remain = n
      next[source].forEach((s, i) => {
        if (s?.id !== id || !remain) return
        const take = Math.min(remain, s.n)
        remain -= take
        next[source][i] = s.n > take ? { ...s, n: s.n - take } : null
      })
    })
    const output = item(r.out, r.count, ['sword', 'shield', 'pick', 'bow'].includes(r.out) ? 100 : undefined)
    if (deposit(next.bag, output, indices(36))) {
      notify('Inventory is full')
      return
    }
    setSelected(null)
    setInv(next)
    notify(`Crafted ${r.count} × ${itemData[r.out][0]}`)
  }

  const slot = (area: Area, i: number, label: string, dim = false) => (
    <ItemSlot
      key={`${area}${i}`}
      value={inv[area][i]}
      label={label}
      dim={dim}
      selected={selected?.area === area && selected.i === i}
      onClick={(quick) => click(area, i, quick)}
    />
  )

  const grid =
    'grid grid-cols-[repeat(9,minmax(0,1fr))] gap-0.5 sm:gap-1 [&>div:nth-child(9n+1)>span]:left-0! [&>div:nth-child(9n+1)>span]:translate-x-0! [&>div:nth-child(9n)>span]:right-0! [&>div:nth-child(9n)>span]:left-auto! [&>div:nth-child(9n)>span]:translate-x-0!'

  const searched = (kind: Kind) => itemData[kind][0].toLowerCase().includes(query.trim().toLowerCase())

  return (
    <div
      className={`mx-auto grid max-w-[1130px] items-start gap-3 ${
        storage ? 'lg:grid-cols-2' : 'md:grid-cols-[minmax(220px,.7fr)_1.3fr]'
      }`}
    >
      {!storage && (
        <section className={`${panel} w-full p-3`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <Icon name="box" className="text-ice" /> Recipe Book
            </h2>
            <button
              className={button}
              aria-label={recipeList ? 'Collapse recipe book' : 'Expand recipe book'}
              aria-expanded={recipeList}
              onClick={() => setRecipeList(!recipeList)}
            >
              <Icon name="chevron" size={15} className={recipeList ? '' : '-rotate-90'} />
            </button>
          </div>
          {recipeList && (
            <>
              <input
                className={`${field} mt-3 w-full`}
                aria-label="Search recipes"
                placeholder="Search recipes…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="my-3 flex flex-wrap gap-1">
                {['All', 'Combat', 'Tools', 'Building', 'Redstone'].map((c) => (
                  <button
                    key={c}
                    className={`${button} px-2! ${c === category ? 'text-ice' : 'text-muted'}`}
                    aria-pressed={c === category}
                    onClick={() => setCategory(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <div className="grid gap-1.5 min-[365px]:grid-cols-2 md:max-lg:grid-cols-1">
                {recipes
                  .filter((r) => searched(r.out) && (category === 'All' || itemData[r.out][3] === category))
                  .map((r) => (
                    <button
                      key={r.out}
                      onClick={() => setRecipe(r)}
                      aria-pressed={recipe.out === r.out}
                      className={`${button} justify-start! px-1.5! text-left ${recipe.out === r.out ? 'text-ice' : ''}`}
                    >
                      <span className="grid size-7 shrink-0 place-items-center">
                        <PixelItem id={r.out} />
                      </span>
                      {itemData[r.out][0]}
                    </button>
                  ))}
              </div>
              {!recipes.some((r) => searched(r.out) && (category === 'All' || itemData[r.out][3] === category)) && (
                <p className="text-sm text-muted">No recipes found.</p>
              )}
              <div className="recess mt-3 bg-slot p-2 text-sm">
                <strong>{itemData[recipe.out][0]}</strong>
                <p className="my-2 text-muted">
                  {recipe.requires.map(([id, n]) => `${n} ${itemData[id][0]}`).join(' + ')}
                </p>
                <button className={`${button} w-full`} onClick={() => craft(recipe, false)}>
                  Craft from Inventory
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {storage && (
        <section className={`${panel} min-w-0 p-2 sm:p-3`}>
          <SectionTitle
            icon="box"
            title="Double Chest"
            detail={
              query.trim()
                ? `${inv.chest.filter((it) => it && searched(it.id)).length} matches`
                : `${inv.chest.filter(Boolean).length}/54 slots`
            }
          />
          <div className="mb-2 flex flex-wrap gap-1.5">
            <label className="relative min-w-[125px] flex-1">
              <Icon name="search" size={15} className="pointer-events-none absolute top-3.5 left-3 text-muted" />
              <input
                className={`${field} w-full pl-9!`}
                aria-label="Search chest items"
                placeholder="Search items..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <button
              className={`${button} px-2!`}
              onClick={() => {
                setSelected(null)
                setInv({ ...inv, chest: sorted(inv.chest, false) })
                notify('Chest sorted A–Z')
              }}
            >
              Sort A–Z
            </button>
            <button className={`${button} px-2!`} onClick={() => bulk(false)}>
              Quick Stack
            </button>
            <button className={`${button} px-2!`} onClick={() => bulk(true)}>
              Restock
            </button>
          </div>
          <div className={grid}>
            {indices(54).map((i) =>
              slot('chest', i, `Chest slot ${i + 1}`, Boolean(query.trim() && (!inv.chest[i] || !searched(inv.chest[i]!.id)))),
            )}
          </div>
        </section>
      )}

      <section className={`${panel} min-w-0 p-2 sm:p-3`}>
        {!storage && (
          <>
            <SectionTitle icon="grid" title="Player Inventory & Crafting" />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-[224px] flex-1 items-center gap-1.5">
                <div className="grid w-[92px] shrink-0 grid-cols-2 gap-1">
                  {['Helmet', 'Chestplate', 'Leggings', 'Boots'].map((l, i) => slot('kit', i, l))}
                </div>
                <div className="recess grid h-24 min-w-[64px] flex-1 place-items-center bg-[#17202b] [&_svg]:h-[84px] [&_svg]:w-16">
                  <Doll angle={-10} />
                </div>
                <div className="w-12 shrink-0 self-end text-center">
                  <span className="text-xs text-muted">Offhand</span>
                  {slot('kit', 4, 'Offhand')}
                </div>
              </div>
              <div className="recess bg-slot p-2 sm:p-3">
                <h3 className="mb-2 text-sm font-bold">2×2 Crafting</h3>
                <div className="flex items-center gap-2">
                  <div className="grid w-24 grid-cols-2 gap-1">
                    {indices(4).map((i) => slot('craft', i, `Crafting slot ${i + 1}`))}
                  </div>
                  <Icon name="right" size={15} className="text-muted" />
                  <div className="w-12">
                    <ItemSlot
                      label="Crafting output"
                      value={craftMatch ? item(craftMatch.out, craftMatch.count) : null}
                      onClick={() =>
                        craftMatch ? craft(craftMatch, true) : notify('Add ingredients or choose a recipe')
                      }
                    />
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
        <div className="mt-1 mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">{storage ? 'Player Inventory' : 'Inventory'}</h3>
          <button
            className={button}
            onClick={() => {
              setSelected(null)
              setInv({ ...inv, bag: [...sorted(inv.bag.slice(0, 27), true), ...inv.bag.slice(27)] })
              notify('Inventory sorted and stacked')
            }}
          >
            Sort &amp; Stack
          </button>
        </div>
        <div className={grid}>{indices(27).map((i) => slot('bag', i, `Inventory slot ${i + 1}`))}</div>
        <div className="mt-3 mb-1 text-sm font-bold text-muted">Hotbar</div>
        <div className={grid}>{indices(9, 27).map((i) => slot('bag', i, `Hotbar slot ${i - 26}`))}</div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          <span>
            <kbd className="text-ice">A / Enter</kbd> Select
          </span>
          <span>
            <kbd className="text-ice">Y / Shift+Click</kbd> Quick Move
          </span>
        </div>
      </section>
    </div>
  )
}
