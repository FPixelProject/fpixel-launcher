#!/usr/bin/env node
/**
 * Downloads and normalizes Eclipse Temurin JRE 25 (Adoptium GA) into
 * src-tauri/resources/jre25/ so Tauri bundles Java 25 directly in installers.
 *
 * Usage:
 *   node scripts/bundle-jre25.mjs [--target <rust-target-triple>]
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const jreDestDir = path.join(repoRoot, "src-tauri", "resources", "jre25");

function parseArgs(argv) {
  let target = "";
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === "--target" && argv[i + 1]) {
      target = argv[i + 1].trim();
      i += 1;
    } else if (argv[i].startsWith("--target=")) {
      target = argv[i].slice("--target=".length).trim();
    }
  }
  return { target };
}

function resolveAdoptiumTarget(rustTarget) {
  if (rustTarget) {
    switch (rustTarget) {
      case "aarch64-apple-darwin":
        return { os: "mac", arch: "aarch64", ext: "tar.gz", isWindows: false };
      case "x86_64-apple-darwin":
        return { os: "mac", arch: "x64", ext: "tar.gz", isWindows: false };
      case "x86_64-pc-windows-msvc":
      case "x86_64-pc-windows-gnu":
        return { os: "windows", arch: "x64", ext: "zip", isWindows: true };
      case "x86_64-unknown-linux-gnu":
        return { os: "linux", arch: "x64", ext: "tar.gz", isWindows: false };
      case "aarch64-unknown-linux-gnu":
        return { os: "linux", arch: "aarch64", ext: "tar.gz", isWindows: false };
      default:
        throw new Error(`Unsupported Rust target triple for JRE 25 bundling: ${rustTarget}`);
    }
  }

  const plat = process.platform;
  const arch = process.arch;
  if (plat === "darwin") {
    return {
      os: "mac",
      arch: arch === "arm64" ? "aarch64" : "x64",
      ext: "tar.gz",
      isWindows: false,
    };
  }
  if (plat === "win32") {
    return {
      os: "windows",
      arch: arch === "arm64" ? "aarch64" : "x64",
      ext: "zip",
      isWindows: true,
    };
  }
  return {
    os: "linux",
    arch: arch === "arm64" ? "aarch64" : "x64",
    ext: "tar.gz",
    isWindows: false,
  };
}

function hostMatchesTarget(spec) {
  const hostOs =
    process.platform === "darwin" ? "mac" : process.platform === "win32" ? "windows" : "linux";
  const hostArch = process.arch === "arm64" ? "aarch64" : "x64";
  return hostOs === spec.os && hostArch === spec.arch;
}

function findJreHome(dir, javaExe) {
  const direct = path.join(dir, "bin", javaExe);
  if (fs.existsSync(direct)) {
    return dir;
  }
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const child = path.join(dir, entry.name);
    const found = findJreHome(child, javaExe);
    if (found) return found;
  }
  return null;
}

function cleanDestDirKeepingKeepFile() {
  fs.mkdirSync(jreDestDir, { recursive: true });
  for (const entry of fs.readdirSync(jreDestDir)) {
    if (entry === ".keep") continue;
    fs.rmSync(path.join(jreDestDir, entry), { recursive: true, force: true });
  }
}

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isSymbolicLink()) {
      const target = fs.readlinkSync(srcPath);
      fs.symlinkSync(target, dstPath);
    } else if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
      const mode = fs.statSync(srcPath).mode;
      fs.chmodSync(dstPath, mode);
    }
  }
}

function computeDirSizeBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      total += computeDirSizeBytes(full);
    } else {
      total += fs.statSync(full).size;
    }
  }
  return total;
}

function ensureUnixExecutables(rootDir) {
  const binDir = path.join(rootDir, "bin");
  if (fs.existsSync(binDir)) {
    for (const entry of fs.readdirSync(binDir)) {
      const full = path.join(binDir, entry);
      if (fs.statSync(full).isFile()) {
        fs.chmodSync(full, 0o755);
      }
    }
  }
  const jspawnhelper = path.join(rootDir, "lib", "jspawnhelper");
  if (fs.existsSync(jspawnhelper) && fs.statSync(jspawnhelper).isFile()) {
    fs.chmodSync(jspawnhelper, 0o755);
  }
}

async function main() {
  const { target } = parseArgs(process.argv);
  const spec = resolveAdoptiumTarget(target);
  const javaExe = spec.isWindows ? "java.exe" : "java";
  const url = `https://api.adoptium.net/v3/binary/latest/25/ga/${spec.os}/${spec.arch}/jre/hotspot/normal/eclipse`;

  console.log(`[bundle-jre25] Downloading Eclipse Temurin JRE 25 for ${spec.os}/${spec.arch}...`);
  const resp = await fetch(url, {
    redirect: "follow",
    headers: { "User-Agent": "FPixel-v3-Launcher-Builder/1.0" },
  });
  if (!resp.ok) {
    throw new Error(`Adoptium download failed (${resp.status} ${resp.statusText}) for ${url}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fpixel-jre25-"));
  const archivePath = path.join(tmpDir, `temurin-jre25.${spec.ext}`);
  const extractDir = path.join(tmpDir, "extracted");
  fs.mkdirSync(extractDir, { recursive: true });

  try {
    const buffer = Buffer.from(await resp.arrayBuffer());
    fs.writeFileSync(archivePath, buffer);
    console.log(
      `[bundle-jre25] Downloaded ${(buffer.length / 1024 / 1024).toFixed(1)} MB archive.`,
    );

    if (spec.ext === "zip") {
      if (process.platform === "win32") {
        let extracted = false;
        try {
          execFileSync("tar", ["-xf", archivePath, "-C", extractDir], { stdio: "inherit" });
          extracted = Boolean(findJreHome(extractDir, javaExe));
        } catch {
          extracted = false;
        }
        if (!extracted) {
          const arc = archivePath.replace(/'/g, "''");
          const dst = extractDir.replace(/'/g, "''");
          execFileSync(
            "powershell",
            [
              "-NoProfile",
              "-Command",
              `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${arc}', '${dst}')`,
            ],
            { stdio: "inherit" },
          );
        }
      } else {
        execFileSync("unzip", ["-q", archivePath, "-d", extractDir], { stdio: "inherit" });
      }
    } else {
      execFileSync("tar", ["-xzf", archivePath, "-C", extractDir], { stdio: "inherit" });
    }

    const jreHome = findJreHome(extractDir, javaExe);
    if (!jreHome) {
      throw new Error(`Could not locate bin/${javaExe} inside extracted JRE 25 archive.`);
    }

    cleanDestDirKeepingKeepFile();
    copyDirRecursive(jreHome, jreDestDir);

    // Trim optional documentation/bloat while keeping bin/, conf/, lib/, release intact
    for (const bloat of ["legal", "man", "demo", "sample"]) {
      const targetPath = path.join(jreDestDir, bloat);
      if (fs.existsSync(targetPath)) {
        fs.rmSync(targetPath, { recursive: true, force: true });
      }
    }

    if (!spec.isWindows) {
      ensureUnixExecutables(jreDestDir);
    }

    const finalJava = path.join(jreDestDir, "bin", javaExe);
    if (!fs.existsSync(finalJava)) {
      throw new Error(`Expected normalized binary at ${finalJava}, but it is missing.`);
    }

    const totalMb = (computeDirSizeBytes(jreDestDir) / 1024 / 1024).toFixed(1);
    console.log(`[bundle-jre25] Bundled JRE 25 at ${jreDestDir} (${totalMb} MB uncompressed).`);

    if (hostMatchesTarget(spec)) {
      execFileSync(finalJava, ["-version"], { stdio: "inherit" });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("[bundle-jre25] ERROR:", err);
  process.exit(1);
});
