import { useEffect, useId, useRef } from 'react'
import { avatarPalettes } from '../../lib/data'

function SkinCanvas({
  skin,
  cape,
  slim,
  angle,
}: {
  skin: string
  cape?: string
  slim: boolean
  angle: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const isBack = Math.abs((((angle % 360) + 540) % 360) - 180) < 90

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let cancelled = false
    let skinImg: HTMLImageElement | null = null
    let capeImg: HTMLImageElement | null = null

    const draw = () => {
      if (cancelled || !skinImg) return
      const s = 7
      const w = canvas.width
      const h = canvas.height
      ctx.clearRect(0, 0, w, h)
      ctx.imageSmoothingEnabled = false

      const armW = slim ? 3 : 4
      const cx = Math.floor((w - 16 * s) / 2)
      const headX = cx + 4 * s
      const torsoX = cx + 4 * s
      const leftSideArmX = cx + (4 - armW) * s
      const rightSideArmX = cx + 12 * s
      const leftSideLegX = cx + 4 * s
      const rightSideLegX = cx + 8 * s

      const part = (
        img: HTMLImageElement,
        sx: number,
        sy: number,
        sw: number,
        sh: number,
        dx: number,
        dy: number,
        dw: number,
        dh: number,
        pad = 0,
      ) => {
        ctx.drawImage(img, sx, sy, sw, sh, dx - pad, dy - pad, dw + pad * 2, dh + pad * 2)
      }

      // Draw subtle cape sliver behind body in front view
      if (!isBack && capeImg) {
        part(capeImg, 12, 1, 10, 16, torsoX - s, 8 * s + 4, 10 * s, 16 * s)
      }

      if (!isBack) {
        // Front view
        // Right Leg (viewer's left)
        part(skinImg, 4, 20, 4, 12, leftSideLegX, 20 * s, 4 * s, 12 * s)
        part(skinImg, 4, 36, 4, 12, leftSideLegX, 20 * s, 4 * s, 12 * s, 1)
        // Left Leg (viewer's right)
        part(skinImg, 20, 52, 4, 12, rightSideLegX, 20 * s, 4 * s, 12 * s)
        part(skinImg, 4, 52, 4, 12, rightSideLegX, 20 * s, 4 * s, 12 * s, 1)
        // Torso
        part(skinImg, 20, 20, 8, 12, torsoX, 8 * s, 8 * s, 12 * s)
        part(skinImg, 20, 36, 8, 12, torsoX, 8 * s, 8 * s, 12 * s, 1)
        // Right Arm (viewer's left)
        part(skinImg, 44, 20, armW, 12, leftSideArmX, 8 * s, armW * s, 12 * s)
        part(skinImg, 44, 36, armW, 12, leftSideArmX, 8 * s, armW * s, 12 * s, 1)
        // Left Arm (viewer's right)
        part(skinImg, 36, 52, armW, 12, rightSideArmX, 8 * s, armW * s, 12 * s)
        part(skinImg, 52, 52, armW, 12, rightSideArmX, 8 * s, armW * s, 12 * s, 1)
        // Head
        part(skinImg, 8, 8, 8, 8, headX, 0, 8 * s, 8 * s)
        part(skinImg, 40, 8, 8, 8, headX, 0, 8 * s, 8 * s, 2)
      } else {
        // Back view
        // Left Leg (viewer's left)
        part(skinImg, 28, 52, 4, 12, leftSideLegX, 20 * s, 4 * s, 12 * s)
        part(skinImg, 12, 52, 4, 12, leftSideLegX, 20 * s, 4 * s, 12 * s, 1)
        // Right Leg (viewer's right)
        part(skinImg, 12, 20, 4, 12, rightSideLegX, 20 * s, 4 * s, 12 * s)
        part(skinImg, 12, 36, 4, 12, rightSideLegX, 20 * s, 4 * s, 12 * s, 1)
        // Torso back
        part(skinImg, 32, 20, 8, 12, torsoX, 8 * s, 8 * s, 12 * s)
        part(skinImg, 32, 36, 8, 12, torsoX, 8 * s, 8 * s, 12 * s, 1)
        // Left Arm back (viewer's left)
        part(skinImg, 36 + armW + 4, 52, armW, 12, leftSideArmX, 8 * s, armW * s, 12 * s)
        part(skinImg, 52 + armW + 4, 52, armW, 12, leftSideArmX, 8 * s, armW * s, 12 * s, 1)
        // Right Arm back (viewer's right)
        part(skinImg, 44 + armW + 4, 20, armW, 12, rightSideArmX, 8 * s, armW * s, 12 * s)
        part(skinImg, 44 + armW + 4, 36, armW, 12, rightSideArmX, 8 * s, armW * s, 12 * s, 1)
        // Cape covers the back torso/legs
        if (capeImg) {
          part(capeImg, 1, 1, 10, 16, torsoX - s, 8 * s, 10 * s, 16 * s)
        }
        // Head back
        part(skinImg, 24, 8, 8, 8, headX, 0, 8 * s, 8 * s)
        part(skinImg, 56, 8, 8, 8, headX, 0, 8 * s, 8 * s, 2)
      }
    }

    const loadImage = (src: string, onLoad: (img: HTMLImageElement) => void) => {
      const img = new Image()
      if (!src.startsWith('data:')) {
        img.crossOrigin = 'anonymous'
      }
      img.onload = () => {
        if (!cancelled) onLoad(img)
      }
      img.src = src
    }

    loadImage(skin, (img) => {
      skinImg = img
      draw()
    })

    if (cape) {
      loadImage(cape, (img) => {
        capeImg = img
        draw()
      })
    }

    return () => {
      cancelled = true
    }
  }, [skin, cape, slim, isBack])

  return (
    <canvas
      ref={canvasRef}
      width={160}
      height={224}
      aria-label="Voxel player preview"
      role="img"
      className="h-[clamp(145px,30dvh,222px)] w-auto max-w-full drop-shadow-[0_12px_13px_#0009]"
      style={{
        imageRendering: 'pixelated',
        transform: isBack ? 'scaleX(-1)' : undefined,
      }}
    />
  )
}

export function Doll({
  preset = 0,
  slim = false,
  walk = false,
  spin = false,
  angle = 0,
  skin,
  cape,
  showcase = false,
}: {
  preset?: number
  slim?: boolean
  walk?: boolean
  spin?: boolean
  angle?: number
  skin?: string
  cape?: string
  showcase?: boolean
}) {
  const p = avatarPalettes[preset % avatarPalettes.length]
  const arm = slim ? 12 : 16
  const texture = useId()

  return (
    <div className="[perspective:490px]">
      <div className={walk ? 'motion-safe:animate-[voxel-walk_.3s_ease-in-out_infinite_alternate]' : ''}>
        <div
          className={spin ? 'motion-safe:animate-[spin_5s_linear_infinite] [animation-name:voxel-spin]' : ''}
          style={{ transform: `rotateY(${angle}deg)` }}
        >
          {skin ? (
            <SkinCanvas skin={skin} cape={cape} slim={slim} angle={angle} />
          ) : (
            <svg
              aria-label="Voxel player preview"
              role="img"
              viewBox="0 0 110 146"
              width="168"
              height="222"
              shapeRendering="crispEdges"
              className="max-w-full drop-shadow-[0_12px_13px_#0009]"
            >
              <defs>
                <pattern id={texture} patternUnits="objectBoundingBox" width="1" height="1">
                  <image href={cape} width="38" height="77" preserveAspectRatio="none" />
                </pattern>
              </defs>
              {cape ? (
                <path fill={`url(#${texture})`} d="M43 51h38l10 77H52z" />
              ) : (
                showcase && (
                  <>
                    <path fill="#132a42" stroke="#368ab7" strokeWidth="2" d="M45 48h37l13 80H51z" />
                    <path fill="#28658a" d="m78 51 8 2 11 73-8-4z" />
                    <path fill="#f2b446" d="M78 93h5v6h4v4h-4v7h-5v-7h-4v-4h4z" />
                  </>
                )
              )}
              <path fill="#0c111a" d="M20 55 33 47h44l13 8v47H73v32l-7 7H34l-7-7v-32H12V61z" />
              <path fill={p.tone} d={`M32 54h36v42H32zM${31 - arm} 57h${arm}v40H${31 - arm}zM69 57h${arm}v40H69z`} />
              <path fill={p.skin} d={`M${31 - arm} 72h${arm}v22H${31 - arm}zM69 72h${arm}v22H69zM31 18h36v32H31z`} />
              <path fill="#354157" d="M32 96h17v35H32zm19 0h17v35H51z" />
              <path fill="#78849a" d="M32 126h17v9H32zm19 0h17v9H51z" />
              <path fill={p.color} d="M29 16 39 9h36v31l-8 10V27H53v5H41v5H29z" />
              <path fill="#201a27" d="M36 37h8v5h-8zm19 0h8v5h-8z" />
              <path fill="#eef9ff" d="M36 37h3v3h-3zm21 0h3v3h-3z" />
              <path fill="white" opacity=".18" d="M29 16 39 9h36l-8 7zM32 54h36v4H36v34h-4z" />
              <path fill="black" opacity=".24" d="m67 16 8-7v31l-8 10zm1 38h5v42h-5z" />
              <path fill="#f6e8bc" d="M47 67h7v4h-7v7h-4V67z" />
            </svg>
          )}
        </div>
      </div>
    </div>
  )
}
