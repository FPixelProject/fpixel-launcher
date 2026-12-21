import { useEffect, useRef } from 'react'
import { IdleAnimation, SkinViewer, WalkingAnimation } from 'skinview3d'

export function SkinViewer3D({
  skinUrl,
  capeUrl,
  slim,
  spin,
  walk,
  angle,
}: {
  skinUrl: string
  capeUrl?: string
  slim: boolean
  spin: boolean
  walk: boolean
  angle: number
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewerRef = useRef<SkinViewer | null>(null)

  useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas) return

    const width = Math.max(160, container.clientWidth)
    const height = Math.max(160, container.clientHeight)

    const viewer = new SkinViewer({
      canvas,
      width,
      height,
      fov: 50,
      zoom: 0.85,
      preserveDrawingBuffer: false,
    })

    viewer.controls.enableRotate = true
    viewer.controls.enableZoom = false
    viewer.controls.enablePan = false
    viewer.autoRotateSpeed = 0.85
    viewer.animation = new IdleAnimation()
    viewerRef.current = viewer

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      const nextW = Math.max(160, Math.floor(entry.contentRect.width))
      const nextH = Math.max(160, Math.floor(entry.contentRect.height))
      viewer.setSize(nextW, nextH)
    })
    ro.observe(container)

    return () => {
      ro.disconnect()
      viewerRef.current = null
      viewer.dispose()
    }
  }, [])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !skinUrl) return
    void Promise.resolve(viewer.loadSkin(skinUrl, { model: slim ? 'slim' : 'default' })).catch(() => {
      // Ignore transient texture load failures while switching/saving
    })
  }, [skinUrl, slim])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    if (!capeUrl) {
      viewer.loadCape(null)
      return
    }
    void Promise.resolve(viewer.loadCape(capeUrl)).catch(() => {
      // Ignore invalid/unreachable cape textures
    })
  }, [capeUrl])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    viewer.autoRotate = spin
  }, [spin])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    viewer.animation = walk ? new WalkingAnimation() : new IdleAnimation()
  }, [walk])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    viewer.playerObject.rotation.y = (angle * Math.PI) / 180
  }, [angle])

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full cursor-grab active:cursor-grabbing"
    >
      <canvas
        ref={canvasRef}
        aria-label="3D Minecraft skin preview"
        className="block h-full w-full"
      />
    </div>
  )
}
