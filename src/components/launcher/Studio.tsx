import { useEffect, useMemo, useRef, useState } from 'react'
import { appConfig, platformApi } from '../../lib/config'
import { avatarPalettes } from '../../lib/data'
import { button, panel, primary } from '../../lib/styles'
import type { Look, Notify } from '../../lib/types'
import { Avatar } from '../ui/Avatar'
import { Icon } from '../ui/Icon'
import { SectionTitle } from '../ui/SectionTitle'
import { SkinViewer3D } from '../ui/SkinViewer3D'

const MAX_PNG_BYTES = 64 * 1024

function resolveTextureUrl(url: string | null | undefined): string {
  if (!url) return ''
  if (url.startsWith('data:')) return url
  const apiBase = appConfig.platformApiUrl.replace(/\/+$/, '')
  const match = url.match(/\/textures\/(skin|cape)\/[^?#]+/)
  if (match) {
    try {
      const parsed = new URL(url)
      const apiOrigin = new URL(apiBase).origin
      if (parsed.origin !== apiOrigin) {
        return `${apiBase}${parsed.pathname}`
      }
    } catch {
      return `${apiBase}${match[0]}`
    }
  }
  return url
}

function stripDataUrlPrefix(value: string): string {
  const idx = value.indexOf(',')
  return idx >= 0 && value.startsWith('data:') ? value.slice(idx + 1) : value
}

async function urlToRawBase64(url: string): Promise<string> {
  if (url.startsWith('data:')) {
    return stripDataUrlPrefix(url)
  }
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Could not load existing texture (HTTP ${response.status}).`)
  }
  const blob = await response.blob()
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(stripDataUrlPrefix(String(reader.result)))
    reader.onerror = () => reject(new Error('Failed to encode texture as PNG base64.'))
    reader.readAsDataURL(blob)
  })
}

/**
 * Generates a valid 64x64 Minecraft skin PNG (base64, without data URL prefix)
 * matching the selected built-in preset palette.
 */
function renderPresetTo64x64PngBase64(presetIndex: number, slim: boolean): string {
  const p = avatarPalettes[presetIndex % avatarPalettes.length]
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas 2D context is not available.')
  }
  ctx.clearRect(0, 0, 64, 64)

  const rect = (x: number, y: number, w: number, h: number, fill: string) => {
    ctx.fillStyle = fill
    ctx.fillRect(x, y, w, h)
  }

  // Head (base layer 0..32, 0..16)
  rect(8, 0, 8, 8, p.color) // top
  rect(16, 0, 8, 8, p.skin) // bottom
  rect(0, 8, 8, 8, p.skin) // right
  rect(8, 8, 8, 8, p.skin) // front
  rect(16, 8, 8, 8, p.skin) // left
  rect(24, 8, 8, 8, p.color) // back

  // Hair cap & sides
  rect(0, 8, 8, 3, p.color)
  rect(0, 11, 2, 3, p.color)
  rect(16, 8, 8, 3, p.color)
  rect(22, 11, 2, 3, p.color)
  rect(8, 8, 8, 2, p.color)
  rect(8, 10, 1, 1, p.color)
  rect(15, 10, 1, 1, p.color)

  // Eyes & subtle mouth
  rect(9, 12, 2, 1, '#201a27')
  rect(9, 12, 1, 1, '#eef9ff')
  rect(13, 12, 2, 1, '#201a27')
  rect(14, 12, 1, 1, '#eef9ff')
  rect(11, 14, 2, 1, '#7a4b49')

  // Body (16..40, 16..32)
  rect(16, 16, 24, 16, p.tone)
  rect(20, 20, 8, 12, p.tone)
  rect(23, 22, 2, 3, '#f6e8bc') // chest emblem accent
  rect(22, 23, 4, 1, '#f6e8bc')

  // Pants & boots shared colors
  const pants = '#354157'
  const boots = '#78849a'

  // Right Leg (0..16, 16..32)
  rect(0, 16, 16, 16, pants)
  rect(0, 29, 16, 3, boots)

  // Left Leg (16..32, 48..64)
  rect(16, 48, 16, 16, pants)
  rect(16, 61, 16, 3, boots)

  const armW = slim ? 3 : 4
  const rightArmTexW = 4 + armW + 4 + armW
  // Right Arm (40.., 16..32)
  rect(40, 16, rightArmTexW, 10, p.tone)
  rect(40, 26, rightArmTexW, 6, p.skin)
  rect(44, 16, armW, 4, p.tone) // top
  rect(44 + armW, 16, armW, 4, p.skin) // bottom

  // Left Arm (32.., 48..64)
  rect(32, 48, rightArmTexW, 10, p.tone)
  rect(32, 58, rightArmTexW, 6, p.skin)
  rect(36, 48, armW, 4, p.tone) // top
  rect(36 + armW, 48, armW, 4, p.skin) // bottom

  return stripDataUrlPrefix(canvas.toDataURL('image/png'))
}

function convertLegacySkinTo64x64(img: HTMLImageElement): string {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas 2D context is not available.')
  }
  ctx.imageSmoothingEnabled = false
  ctx.clearRect(0, 0, 64, 64)
  ctx.drawImage(img, 0, 0, 64, 32)

  const copyFlipped = (sx: number, sy: number, sw: number, sh: number, dx: number, dy: number) => {
    ctx.save()
    ctx.translate(dx + sw, dy)
    ctx.scale(-1, 1)
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)
    ctx.restore()
  }

  // Right leg (0,16) -> Left leg (16,48)
  copyFlipped(4, 16, 4, 4, 20, 48) // top
  copyFlipped(8, 16, 4, 4, 24, 48) // bottom
  copyFlipped(0, 20, 4, 12, 24, 52) // outer -> inner
  copyFlipped(4, 20, 4, 12, 20, 52) // front
  copyFlipped(8, 20, 4, 12, 16, 52) // inner -> outer
  copyFlipped(12, 20, 4, 12, 28, 52) // back

  // Right arm (40,16) -> Left arm (32,48)
  copyFlipped(44, 16, 4, 4, 36, 48) // top
  copyFlipped(48, 16, 4, 4, 40, 48) // bottom
  copyFlipped(40, 20, 4, 12, 40, 52) // outer -> inner
  copyFlipped(44, 20, 4, 12, 36, 52) // front
  copyFlipped(48, 20, 4, 12, 32, 52) // inner -> outer
  copyFlipped(52, 20, 4, 12, 44, 52) // back

  return canvas.toDataURL('image/png')
}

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
        type="button"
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
        <span className="max-w-full truncate text-muted">{file || 'Drop here or browse files (max 64 KB)'}</span>
      </button>
    </div>
  )
}

async function resolveTextureAsDataUrl(url: string): Promise<string> {
  if (!url) return ''
  if (url.startsWith('data:')) return url
  try {
    const rawBase64 = await urlToRawBase64(url)
    return `data:image/png;base64,${rawBase64}`
  } catch {
    return url
  }
}

export function Studio({
  accessToken,
  cachedSkin,
  ensureToken,
  onSkinSaved,
  notify,
  save,
}: {
  accessToken?: string
  cachedSkin?: { skinUrl: string; capeUrl: string; slim: boolean }
  ensureToken?: () => Promise<string>
  onSkinSaved?: (skin: { skinUrl: string; capeUrl: string; slim: boolean }) => void
  notify: Notify
  save: (look: Look) => void
}) {
  const [slim, setSlim] = useState(Boolean(cachedSkin?.slim))
  const [spin, setSpin] = useState(false)
  const [walk, setWalk] = useState(false)
  const [angle, setAngle] = useState(-12)
  const [preset, setPreset] = useState(0)
  const [skin, setSkin] = useState({ name: '', url: '' })
  const [cape, setCape] = useState({ name: '', url: '' })
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(false)

  const presetSkinDataUrl = useMemo(() => {
    try {
      return `data:image/png;base64,${renderPresetTo64x64PngBase64(preset, slim)}`
    } catch {
      return ''
    }
  }, [preset, slim])

  const activeSkinUrl = skin.url || presetSkinDataUrl

  useEffect(() => {
    if (!accessToken || accessToken === 'dev-offline-preview-token') return
    let active = true
    setLoading(true)

    const preloadCached = async () => {
      if (cachedSkin?.skinUrl) {
        const resolved = resolveTextureUrl(cachedSkin.skinUrl)
        const preview = await resolveTextureAsDataUrl(resolved)
        if (active && preview) {
          setSlim(cachedSkin.slim)
          setSkin((prev) => (prev.url ? prev : { name: 'Saved FPixel skin', url: preview }))
        }
      }
      if (cachedSkin?.capeUrl) {
        const resolved = resolveTextureUrl(cachedSkin.capeUrl)
        const preview = await resolveTextureAsDataUrl(resolved)
        if (active && preview) {
          setCape((prev) => (prev.url ? prev : { name: 'Saved FPixel cape', url: preview }))
        }
      }
    }

    void (async () => {
      await preloadCached()
      try {
        const token = ensureToken ? await ensureToken() : accessToken
        if (!token || !active) return
        const res = await platformApi.getMySkin(token)
        if (!active) return
        setSlim(res.skin_model === 'slim')
        const resolvedSkin = resolveTextureUrl(res.skin_url)
        const resolvedCape = resolveTextureUrl(res.cape_url)
        if (resolvedSkin) {
          const skinPreview = await resolveTextureAsDataUrl(resolvedSkin)
          if (active) setSkin({ name: 'Saved FPixel skin', url: skinPreview })
        }
        if (resolvedCape) {
          const capePreview = await resolveTextureAsDataUrl(resolvedCape)
          if (active) setCape({ name: 'Saved FPixel cape', url: capePreview })
        }
        if (resolvedSkin || resolvedCape) {
          onSkinSaved?.({
            skinUrl: resolvedSkin,
            capeUrl: resolvedCape,
            slim: res.skin_model === 'slim',
          })
        }
      } catch {
        // Keep cached preview if API is temporarily unreachable
      } finally {
        if (active) setLoading(false)
      }
    })()

    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken])

  function readFile(f: File | undefined, isSkin: boolean) {
    if (!f) return
    const isPng = f.type === 'image/png' || f.name.toLowerCase().endsWith('.png')
    if (!isPng) {
      notify('Choose a valid .png image file.')
      return
    }
    if (f.size > MAX_PNG_BYTES) {
      notify('PNG file must be 64 KB or smaller.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result)
      const img = new Image()
      img.onload = () => {
        if (isSkin) {
          if (img.width === 64 && img.height === 64) {
            setSkin({ url: dataUrl, name: f.name })
            notify(`${f.name} loaded into preview`)
            return
          }
          if (img.width === 64 && img.height === 32) {
            try {
              const converted = convertLegacySkinTo64x64(img)
              setSkin({ url: converted, name: f.name })
              notify(`${f.name} (64×32 legacy) converted to 64×64 preview`)
            } catch {
              notify('Could not convert legacy 64×32 skin.')
            }
            return
          }
          notify('Skin PNG must be 64 × 64 (or legacy 64 × 32) pixels.')
          return
        }
        if (!(img.width === 64 && (img.height === 32 || img.height === 64))) {
          notify('Cape PNG must be 64 × 32 or 64 × 64 pixels.')
          return
        }
        setCape({ url: dataUrl, name: f.name })
        notify(`${f.name} loaded into preview`)
      }
      img.onerror = () => notify('Could not read this PNG.')
      img.src = dataUrl
    }
    reader.readAsDataURL(f)
  }

  async function handleSave() {
    save({ preset, slim, skin: skin.url, cape: cape.url })
    if (!accessToken || accessToken === 'dev-offline-preview-token') {
      notify('Look saved locally for offline preview.')
      return
    }

    setSaving(true)
    try {
      const skinBase64 = skin.url
        ? await urlToRawBase64(skin.url)
        : renderPresetTo64x64PngBase64(preset, slim)
      const capeBase64 = cape.url ? await urlToRawBase64(cape.url) : null

      const token = ensureToken ? await ensureToken() : accessToken
      const res = await platformApi.uploadMySkin(token, {
        skin_png_base64: skinBase64,
        skin_model: slim ? 'slim' : 'classic',
        cape_png_base64: capeBase64,
      })

      const resolvedSkin = resolveTextureUrl(res.skin_url)
      const resolvedCape = resolveTextureUrl(res.cape_url)
      if (resolvedSkin) {
        const skinPreview = await resolveTextureAsDataUrl(resolvedSkin)
        setSkin({ name: skin.name || 'Saved FPixel skin', url: skinPreview })
      }
      if (resolvedCape) {
        const capePreview = await resolveTextureAsDataUrl(resolvedCape)
        setCape({ name: cape.name || 'Saved FPixel cape', url: capePreview })
      } else {
        setCape({ name: '', url: '' })
      }
      onSkinSaved?.({
        skinUrl: resolvedSkin,
        capeUrl: resolvedCape,
        slim: res.skin_model === 'slim',
      })
      save({
        preset,
        slim: res.skin_model === 'slim',
        skin: resolvedSkin,
        cape: resolvedCape,
      })
      notify('Skin saved to your FPixel account!')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save skin to your FPixel account.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid gap-3 md:grid-cols-[1.1fr_1fr]">
      <section className={`${panel} p-4 sm:p-5`}>
        <SectionTitle
          icon="skin"
          title="Character Preview"
          detail={loading ? 'LOADING...' : slim ? 'SLIM MODEL' : 'CLASSIC MODEL'}
        />
        <div className="recess grid h-[clamp(220px,38dvh,340px)] place-items-center overflow-hidden bg-[#171f2a] bg-[radial-gradient(ellipse_at_center,#31485a,transparent_64%),linear-gradient(#31425255_1px,transparent_1px),linear-gradient(90deg,#31425255_1px,transparent_1px)] bg-size-[auto,24px_24px,24px_24px]">
          <SkinViewer3D
            skinUrl={activeSkinUrl}
            capeUrl={cape.url}
            slim={slim}
            spin={spin}
            walk={walk}
            angle={angle}
          />
        </div>
        <p className="mt-2 font-mono text-xs text-muted">
          Drag to orbit 3D · saved to FPixel account
        </p>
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
          <Upload title="Upload 64×32 Cape PNG" file={cape.name} onFile={(f) => readFile(f, false)} />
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
          disabled={saving || loading}
          onClick={() => {
            void handleSave()
          }}
        >
          {saving ? 'Saving to FPixel Account...' : 'Save to FPixel Account'}
        </button>
      </section>
    </div>
  )
}
