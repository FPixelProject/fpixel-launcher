# FPixel v3 Desktop Launcher (`fpixel-launcher`)

Native **Tauri v2** + React 19 + TypeScript + Tailwind CSS v4 desktop launcher voor **FPixel v3** (Default Dark Mode).

## Architectuur & Mappenstructuur

```
public/fpixel/                 # Geoptimaliseerde WebP scene- en portal-artworks
src-tauri/                     # Tauri v2 native desktop shell (1280×800, #121215, nl.fpixel.launcher)
src/
├── App.tsx                    # Auth gate + desktop launcher shell & globale shortcuts
├── index.css                  # Tailwind v4 @theme tokens, bevel/recess utilities & animaties
├── main.tsx                   # React 19 entrypoint
├── lib/
│   ├── auth.ts                # Sessie-opslag, credential login & offline DEV preview
│   ├── config.ts              # Staging env-config + platformApi client + fpixel.nl guard
│   ├── data.ts                # Gedeelde launcher/inventory/game data & pure helpers
│   ├── styles.ts              # Gedeelde beveled UI class tokens
│   └── types.ts               # Gedeelde TypeScript domeintypes
└── components/
    ├── auth/                  # LoginScreen (username/e-mail + wachtwoord + DEV offline preview)
    ├── ui/                    # Icon, Avatar, SceneArt, Modal, Doll, Online, SectionTitle
    ├── launcher/              # Home, Studio, Worlds, Controls, MapMaker, Packages
    ├── ingame/                # Herbruikbare in-game overlays (geëxporteerd via index.ts, niet gerenderd in launcher)
    └── social/                # Friends, ProfileMenu (gekoppelde profielbadge & Log Out)
```

## Staging Veiligheidsregel

De launcher leest `VITE_PLATFORM_API_URL` en `VITE_ENGINE_WS_URL` via `src/lib/config.ts` en blokkeert in deze fase expliciet `fpixel.nl` productie-URL's zodat development en staging altijd geïsoleerd blijven van de live FPixel v2-omgeving (tot na Sprint 10).

## Commando's

```bash
npm install
npm run tauri:dev    # Start Tauri v2 native desktop venster (1280×800) met Vite HMR
npm run tauri:build  # Bouwt native desktop installer/app-bundle
npm run typecheck    # Draai TypeScript type-check (tsc --noEmit)
npm run build        # Typecheck + frontend bundle naar dist/
```
