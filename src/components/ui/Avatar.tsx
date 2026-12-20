import { avatarPalettes } from '../../lib/data'

export function Avatar({ index = 0, size = 36 }: { index?: number; size?: number }) {
  const p = avatarPalettes[index % avatarPalettes.length]
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      className="shrink-0 border border-white/15"
      style={{ background: p.color }}
    >
      <path fill={p.tone} d="M2 16v-3h3v-2h6v2h3v3z" />
      <path fill={p.skin} d="M3 4h10v7H9v2H6v-2H3z" />
      <path fill={p.color} d="M2 3h2V2h8v1h2v5h-2V5h-2v1H7v1H4v2H2z" />
      <path fill="#161b27" d="M5 8h2v1H5zm4 0h2v1H9z" />
      <path fill="#fff" d="M5 8h1v1H5zm5 0h1v1h-1z" />
      <path fill="#7a4b49" d="M7 10h3v1H7z" />
    </svg>
  )
}
