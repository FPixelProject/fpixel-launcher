import { useId } from 'react'
import { avatarPalettes } from '../../lib/data'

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
            {skin && (
              <svg x="31" y="18" width="36" height="32" viewBox="8 8 8 8">
                <image href={skin} width="64" height="64" style={{ imageRendering: 'pixelated' }} />
              </svg>
            )}
            <path fill="#f6e8bc" d="M47 67h7v4h-7v7h-4V67z" />
          </svg>
        </div>
      </div>
    </div>
  )
}
