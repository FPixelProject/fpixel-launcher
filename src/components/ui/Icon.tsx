const paths: Record<string, string> = {
  cube: 'M12 2 22 7.5v9L12 22 2 16.5v-9L12 2ZM2 7.5l10 6 10-6M12 13.5V22M7 5l10 6v5',
  home: 'M3 10 12 3l9 7v10h-6v-6H9v6H3z',
  skin: 'M8 4h8l5 3-3 5-2-1v9H8v-9l-2 1-3-5zM9 4c0 4 6 4 6 0',
  cloud: 'M6 18a4 4 0 0 1 0-8h1a6 6 0 0 1 11 1 3.5 3.5 0 0 1 0 7z',
  pad: 'M7 7h10c3 0 5 8 4 10-1 2-4 1-6-2H9c-2 3-5 4-6 2-1-2 1-10 4-10zM8 9v5m-2.5-2.5h5m5.5-1h.1m2 2h.1',
  monitor: 'M3 4h18v13H3zM8 21h8m-4-4v4',
  grid: 'M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z',
  terminal: 'm4 6 6 6-6 6m9 0h7',
  chevron: 'm6 9 6 6 6-6',
  right: 'm9 5 7 7-7 7',
  upRight: 'M6 18 18 6M7 6h11v11',
  play: 'm7 4 14 8-14 8z',
  people: 'M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m19 0v-2a4 4 0 0 0-3-4M9 4a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zm8 0a3.5 3.5 0 0 1 0 7',
  bolt: 'm13 2-9 12h7l-1 8 10-12h-7z',
  keyboard: 'M2 6h20v12H2zM5 10h2m2 0h2m2 0h2m2 0h2M6 14h12',
  coin: 'M8 3h8l5 5v8l-5 5H8l-5-5V8zM12 7v10',
  plus: 'M12 5v14M5 12h14',
  signal: 'M4 20v-3m5 3v-7m5 7V9m5 11V4',
  close: 'm6 6 12 12M18 6 6 18',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6',
  box: 'M3 5h18v15H3zM3 10h18m-11 0v3h4v-3',
  search: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12 6 6',
  rotate: 'M3 9a9 9 0 1 1 1 9M3 3v6h6',
  trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  arrowUp: 'M12 20V4m-6 6 6-6 6 6',
}

export function Icon({ name, size = 19, className = '' }: { name: string; size?: number; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      strokeLinejoin="miter"
    >
      <path d={paths[name] || paths.cube} />
    </svg>
  )
}
