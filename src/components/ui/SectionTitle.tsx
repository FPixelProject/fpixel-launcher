import { meta } from '../../lib/styles'
import { Icon } from './Icon'

export function SectionTitle({ icon, title, detail }: { icon: string; title: string; detail?: string }) {
  return (
    <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2.5 text-xl font-bold tracking-tight">
        <Icon name={icon} className="text-ice" />
        {title}
      </h2>
      {detail && <span className={meta}>{detail}</span>}
    </div>
  )
}
