import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rawArg = process.argv[2]?.trim()
if (!rawArg) {
  console.error('Usage: node scripts/sync-version.mjs <version>')
  process.exit(1)
}

const version = rawArg.replace(/^v/, '')
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`Invalid SemVer version: "${rawArg}"`)
  process.exit(1)
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// 1. package.json
const packageJsonPath = path.join(rootDir, 'package.json')
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'))
packageJson.version = version
fs.writeFileSync(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`, 'utf8')

// 2. src-tauri/tauri.conf.json
const tauriConfPath = path.join(rootDir, 'src-tauri', 'tauri.conf.json')
const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'))
tauriConf.version = version
fs.writeFileSync(tauriConfPath, `${JSON.stringify(tauriConf, null, 2)}\n`, 'utf8')

// 3. src-tauri/Cargo.toml (only inside [package])
const cargoTomlPath = path.join(rootDir, 'src-tauri', 'Cargo.toml')
const cargoToml = fs.readFileSync(cargoTomlPath, 'utf8')
const lines = cargoToml.split(/\r?\n/)
let inPackage = false
let updatedCargo = false

for (let i = 0; i < lines.length; i++) {
  const trimmed = lines[i].trim()
  if (/^\[.+\]$/.test(trimmed)) {
    inPackage = trimmed === '[package]'
    continue
  }
  if (inPackage && /^version\s*=/.test(trimmed)) {
    lines[i] = `version = "${version}"`
    updatedCargo = true
    break
  }
}

if (!updatedCargo) {
  console.error('Could not find [package] version in src-tauri/Cargo.toml')
  process.exit(1)
}

const newline = cargoToml.includes('\r\n') ? '\r\n' : '\n'
fs.writeFileSync(cargoTomlPath, lines.join(newline), 'utf8')

console.log(`Synced version to ${version} in package.json, src-tauri/tauri.conf.json, and src-tauri/Cargo.toml`)
