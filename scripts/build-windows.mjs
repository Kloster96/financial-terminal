#!/usr/bin/env node
// Stage 12: FinancialTerminal.exe, a Node single executable (SEA) with the server and the frontend inside,
// plus the reset launcher and LEEME, zipped. Builds from any OS: `npm run build:windows`.
// `--host` builds the same executable for this machine instead, to try it before sending it (§8.13).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { extractNode, officialNodeArchive } from './lib/node-dist.mjs';

const version = process.version; // the Node the app is developed and tested with (>= 26, node:sqlite)
const host = process.argv.includes('--host');
const hostTarget = `${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`;
const target = host ? hostTarget : 'win-x64';
const archiveExt = (t) => (t.startsWith('win-') ? 'zip' : 'tar.gz');
const out = join('dist', host ? 'windows-host' : 'windows');
const build = join(out, 'build');
const app = join(out, 'FinancialTerminal');
const exe = join(app, target.startsWith('win-') ? 'FinancialTerminal.exe' : 'FinancialTerminal');
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
const crlf = (text) => `${text.trim().split('\n').join('\r\n')}\r\n`;

rmSync(out, { recursive: true, force: true });
mkdirSync(app, { recursive: true });

run('npx', ['vite', 'build']);
run('npx', ['esbuild', 'src/server/main.ts', '--bundle', '--platform=node', '--format=esm', `--target=node${version.slice(1).split('.')[0]}`, `--outfile=${join(build, 'server.mjs')}`]);

// The frontend travels inside the executable as SEA assets keyed web/<path> (see embeddedWebAssets).
const files = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
const webDir = join('dist', 'web');
const assets = Object.fromEntries(files(webDir).map((file) => [`web/${relative(webDir, file).split('\\').join('/')}`, file]));

// The executable is the official Node of the target with the app injected. The build itself needs an official
// Node of this machine: distro builds (Homebrew, for one) ship without SEA support. Code cache and snapshot
// are off because they only work on the platform that built them.
const targetNode = extractNode(await officialNodeArchive(version, target, archiveExt(target)), version, target, join(build, 'target'));
const builderNode = extractNode(await officialNodeArchive(version, hostTarget, archiveExt(hostTarget)), version, hostTarget, join(build, 'builder'));
const config = join(build, 'sea-config.json');
writeFileSync(
  config,
  JSON.stringify({
    main: join(build, 'server.mjs'),
    mainFormat: 'module',
    output: exe,
    executable: targetNode,
    assets,
    disableExperimentalSEAWarning: true,
    useCodeCache: false,
    useSnapshot: false,
  }),
);
run(builderNode, ['--build-sea', config]);
if (process.platform === 'darwin' && host) run('codesign', ['--sign', '-', '--force', exe]); // injection breaks the signature

if (host) {
  rmSync(build, { recursive: true, force: true });
  console.log(`\nListo para probar en esta PC: ${exe}`);
  process.exit(0);
}

writeFileSync(
  join(app, 'Restablecer clave.cmd'),
  crlf(`
@echo off
cd /d "%~dp0"
echo Esto borra la clave para crear una nueva. Tus datos financieros no se tocan.
echo Si Financial Terminal esta abierto, cerra su ventana antes de seguir.
echo.
set /p CONFIRM=Escribi SI para continuar:
if /i not "%CONFIRM%"=="SI" (
  echo No se hizo nada.
  pause
  exit /b
)
"%~dp0FinancialTerminal.exe" reset-password
pause
`),
);
writeFileSync(join(app, 'LEEME.txt'), crlf(readFileSync(join('scripts', 'windows-LEEME.txt'), 'utf8')));
const sha256 = createHash('sha256').update(readFileSync(exe)).digest('hex');
writeFileSync(join(app, 'SHA256.txt'), crlf(`${sha256}  FinancialTerminal.exe`));
rmSync(build, { recursive: true, force: true });

const archive = `FinancialTerminal-${new Date().toISOString().slice(0, 10)}.zip`;
execFileSync('zip', ['-q', '-r', archive, 'FinancialTerminal'], { cwd: out, stdio: 'inherit' });
console.log(`\nListo: ${join(out, archive)}\nSHA-256 de FinancialTerminal.exe: ${sha256}`);
