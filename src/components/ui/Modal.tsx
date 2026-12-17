import { useEffect, useRef, type ReactNode } from 'react'
import { button, panel } from '../../lib/styles'
import { Icon } from './Icon'

export function Modal({
  title,
  children,
  close,
  wide = false,
  drawer = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
  drawer?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) {
      dialog.showModal()
    }
    return () => {
      if (dialog?.open) {
        dialog.close()
      }
    }
  }, [])

  return (
    <dialog
      ref={ref}
      onCancel={close}
      aria-label={title}
      className={`${panel} fixed overflow-y-auto p-4 text-white backdrop:bg-black/65 ${
        drawer
          ? 'inset-y-0 right-0 left-auto m-0 ml-auto h-dvh max-h-dvh w-[min(100vw,420px)]'
          : `inset-0 m-auto max-h-[calc(100dvh-24px)] ${wide ? 'w-[min(94vw,780px)]' : 'w-[min(94vw,480px)]'}`
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-xl font-bold">{title}</h2>
        <button className={button} aria-label="Close dialog" onClick={close}>
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  )
}
