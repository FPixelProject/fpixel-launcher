export function Online({ online = true }: { online?: boolean }) {
  if (online) {
    return null
  }
  return (
    <span className="inline-flex items-center gap-2 border border-[#5e3a3e] bg-[#2a191b] px-2.5 py-1.5 font-mono text-xs font-medium whitespace-nowrap text-[#ff9fa5]">
      <span className="size-2 bg-[#ff6f78]" />
      Platform Core <span className="text-[#c98b90]">•</span> Offline
    </span>
  )
}
