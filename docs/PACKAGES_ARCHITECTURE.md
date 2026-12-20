# FPixel v3 Packages — 2-Repository Architectuur

De **Packages**-functionaliteit in `fpixel-launcher` is bewust opgesplitst in **2 aparte GitHub-repositories** onder `github.com/FPixelProject`:

## 1. Code Repository — `fpixel-packages-cli`
Beheer- en build-tooling waarmee packages worden aangemaakt, gevalideerd, verpakt en gepubliceerd.

Verantwoordelijkheden:
- Scaffolding van nieuwe packages (`core`, `gameplay`, `mod`).
- Validatie van package-manifests tegen `@fpixel/contracts`.
- Bouwen van versie-artefacten (`.zip` / `.tar.gz`) inclusief SHA-256 checksum.
- Automatisch genereren en bijwerken van `registry.json` en pushen/openen van PR's richting de remote registry-repository.

## 2. Remote Package Repository — `fpixel-packages-registry`
De daadwerkelijke remote GitHub-repository die door de launcher (en later `fpixel-platform-core`) als bron van waarheid wordt gelezen.

Voorbeeldstructuur:
```text
fpixel-packages-registry/
├── registry.json              # Index van alle gepubliceerde packages & versies
└── packages/
    └── <package-id>/
        ├── metadata.json
        └── releases/
            └── <version>.json # Download-URL (GitHub Release asset) + SHA-256
```

### Voorbeeld `registry.json`
```json
{
  "schema_version": "1.0.0",
  "updated_at": "2026-12-20T00:00:00Z",
  "packages": [
    {
      "id": "example-package",
      "kind": "mod",
      "latest": "0.1.0",
      "description": "Korte omschrijving",
      "author": "FPixelProject",
      "sha256": "...",
      "download_url": "https://github.com/FPixelProject/fpixel-packages-registry/releases/download/example-package@0.1.0/example-package-0.1.0.zip"
    }
  ]
}
```

## Koppeling met `fpixel-launcher`
1. Maak de twee lege GitHub-repositories aan onder `FPixelProject`:
   - `git@github.com:FPixelProject/fpixel-packages-cli.git`
   - `git@github.com:FPixelProject/fpixel-packages-registry.git`
2. Configureer in `fpixel-launcher/.env.local` (of `.env`):
   ```env
   VITE_PACKAGES_REGISTRY_URL=https://raw.githubusercontent.com/FPixelProject/fpixel-packages-registry/main/registry.json
   ```
3. Zolang `VITE_PACKAGES_REGISTRY_URL` leeg is, toont het tabblad **Packages** een nette lege state zonder dummy data.
4. In de volgende stap kan `Packages.tsx` (of een backend-proxy endpoint in `fpixel-platform-core`) direct `registry.json` ophalen, checksums verifiëren en installaties/updates uitvoeren.
