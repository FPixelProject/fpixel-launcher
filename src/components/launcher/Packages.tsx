import { appConfig } from '../../lib/config'
import { panel } from '../../lib/styles'
import type { Notify } from '../../lib/types'
import { Icon } from '../ui/Icon'

export function Packages(_props: { notify: Notify }) {
  const registryUrl = appConfig.packagesRegistryUrl

  return (
    <section aria-label="Package manager" className="flex h-full min-h-0 flex-col gap-2.5 overflow-hidden">
      <div className={`${panel} flex flex-1 flex-col items-center justify-center p-8 text-center`}>
        <div className="recess mb-3 grid size-12 place-items-center bg-slot text-ice">
          <Icon name="box" size={24} />
        </div>
        <h2 className="text-xl font-bold text-white">No packages installed</h2>
        <p className="mt-1.5 max-w-md text-sm text-muted">
          {registryUrl
            ? `Remote package repository configured, but no packages are synced yet.`
            : 'No remote package repository is connected yet. Configure VITE_PACKAGES_REGISTRY_URL to connect the FPixel packages registry.'}
        </p>
        {registryUrl && (
          <div className="recess mt-4 max-w-full truncate bg-slot px-3 py-2 font-mono text-xs text-ice" title={registryUrl}>
            {registryUrl}
          </div>
        )}
      </div>
    </section>
  )
}
