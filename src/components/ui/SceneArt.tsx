import { Icon } from './Icon'

export function SceneArt({ index, className = '' }: { index: number; className?: string }) {
  return (
    <div className={`relative overflow-hidden bg-[#202e40] ${className}`}>
      <Icon name="cube" size={36} className="absolute top-1/2 left-1/2 -translate-1/2 text-muted" />
      <img
        alt=""
        src={`/fpixel/mode-${index}.webp`}
        className="relative h-full w-full object-cover"
        onError={(e) => {
          e.currentTarget.hidden = true
        }}
      />
    </div>
  )
}
