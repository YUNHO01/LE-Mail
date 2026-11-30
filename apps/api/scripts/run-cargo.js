#!/usr/bin/env node
/**
 * Cross-platform (Windows / Linux) helper to build, test, and run apps/api (Rust).
 * Usage: node apps/api/scripts/run-cargo.js <build|test|dev|start> [extra cargo args...]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const serviceDir = path.resolve(__dirname, '..');
const mode = process.argv[2] || 'build';
const extraArgs = process.argv.slice(3);

function buildEnv() {
  const env = { ...process.env };
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  const currentPath = env[pathKey] || '';
  const prepend = [];

  // ~/.cargo/bin
  const cargoBin = path.join(os.homedir(), '.cargo', 'bin');
  if (fs.existsSync(cargoBin)) {
    prepend.push(cargoBin);
  }

  // Windows: WinLibs MinGW-w64 (for x86_64-pc-windows-gnu toolchain)
  if (process.platform === 'win32' && env.LOCALAPPDATA) {
    const wingetPkgs = path.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
    if (fs.existsSync(wingetPkgs)) {
      try {
        const dirs = fs.readdirSync(wingetPkgs).filter((d) => d.startsWith('BrechtSanders.WinLibs'));
        for (const d of dirs) {
          const mingwBin = path.join(wingetPkgs, d, 'mingw64', 'bin');
          if (fs.existsSync(mingwBin)) {
            prepend.push(mingwBin);
            break;
          }
        }
      } catch {
        // ignore
      }
    }
  }

  if (prepend.length > 0) {
    env[pathKey] = [...prepend, currentPath].filter(Boolean).join(path.delimiter);
  }
  return env;
}

function getBinaryPath() {
  const binName = process.platform === 'win32' ? 'lemail-api.exe' : 'lemail-api';
  return path.join(serviceDir, 'target', 'release', binName);
}

const env = buildEnv();

if (mode === 'start') {
  const binPath = getBinaryPath();
  if (!fs.existsSync(binPath)) {
    console.error(`[api] Release binary not found: ${binPath}`);
    console.error('[api] Run "yarn api:build" first.');
    process.exit(1);
  }
  const res = spawnSync(binPath, extraArgs, { cwd: serviceDir, env, stdio: 'inherit' });
  process.exit(res.status ?? 1);
}

let cargoArgs;
switch (mode) {
  case 'build':
    cargoArgs = ['build', '--release', ...extraArgs];
    break;
  case 'test':
    cargoArgs = ['test', ...extraArgs];
    break;
  case 'dev':
    cargoArgs = ['run', ...extraArgs];
    break;
  default:
    cargoArgs = [mode, ...extraArgs];
    break;
}

const res = spawnSync('cargo', cargoArgs, { cwd: serviceDir, env, stdio: 'inherit' });
if (res.error) {
  console.error(`[api] Failed to execute cargo: ${res.error.message}`);
  console.error('[api] Ensure Rust (cargo/rustc) is installed and on PATH.');
  process.exit(1);
}
process.exit(res.status ?? 1);
