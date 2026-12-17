# FPixel v3 Launcher (`fpixel-launcher`)

Modulaire React 19 + TypeScript + Tailwind CSS v4 desktop launcher en in-game GUI/HUD prototype voor **FPixel v3** (Default Dark Mode).

## Architectuur & Mappenstructuur

```
public/fpixel/                 # Geoptimaliseerde WebP scene- en portal-artworks
src/
├── App.tsx                    # Hoofd-orchestrator, globale shortcuts & modals
├── index.css                  # Tailwind v4 @theme tokens, bevel/recess utilities & animaties
├── main.tsx                   # React 19 entrypoint
├── lib/
│   ├── config.ts              # Staging env-config (VITE_PLATFORM_API_URL / VITE_ENGINE_WS_URL) + Card 4.2 stubs
│   ├── data.ts                # Gedeelde launcher/inventory/game data & pure helpers
│   ├── styles.ts              # Gedeelde beveled UI class tokens
│   └── types.ts               # Gedeelde TypeScript domeintypes
└── components/
    ├── ui/                    # Icon, Avatar, SceneArt, Modal, Doll, Online, SectionTitle
    ├── launcher/              # Home, Studio, Worlds, Controls, MapMaker, Packages
    ├── ingame/                # TitleScreen, OverlayInventory, GameOverlay
    └── social/                # Friends, ProfileMenu
```

## Staging Veiligheidsregel

De launcher leest `VITE_PLATFORM_API_URL` en `VITE_ENGINE_WS_URL` via `src/lib/config.ts` en blokkeert in deze fase expliciet `fpixel.nl` productie-URL's zodat development en staging altijd veilig geïsoleerd blijven van de live FPixel v2-omgeving (tot na Sprint 10).

## Commando's

```bash
npm install
npm run dev        # Start lokale Vite dev-server
npm run typecheck  # Draai TypeScript type-check (tsc --noEmit)
npm run build      # Typecheck + productiebundle naar dist/
```
