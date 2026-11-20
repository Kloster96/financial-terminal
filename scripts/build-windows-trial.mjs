#!/usr/bin/env node
// Fallback build for Windows if the single executable fails (§8.13): bundled server + built frontend + the official
// portable node.exe + two .bat launchers, zipped. Run on any OS: `npm run build:windows-trial`.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { extractNode, officialNodeArchive } from './lib/node-dist.mjs';

const version = process.version; // the Node the app is developed and tested with (>= 26, node:sqlite)
const out = join('dist', 'windows-trial');
const app = join(out, 'FinancialTerminal');
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
const crlf = (text) => `${text.trim().split('\n').join('\r\n')}\r\n`;

rmSync(out, { recursive: true, force: true });
mkdirSync(join(app, 'app'), { recursive: true });

run('npx', ['vite', 'build']);
run('npx', ['esbuild', 'src/server/main.ts', '--bundle', '--platform=node', '--format=esm', `--target=node${version.slice(1).split('.')[0]}`, `--outfile=${join(app, 'app', 'server.mjs')}`]);
cpSync(join('dist', 'web'), join(app, 'app', 'web'), { recursive: true });

// Official Windows build of the same Node version, checked against the published SHA-256.
extractNode(await officialNodeArchive(version, 'win-x64', 'zip'), version, 'win-x64', join(app, 'app'));

writeFileSync(
  join(app, 'Iniciar Financial Terminal.bat'),
  crlf(`
@echo off
title Financial Terminal
cd /d "%~dp0"
set FT_WEB_DIR=%~dp0app\\web
echo Abriendo Financial Terminal. No cierres esta ventana mientras uses la app.
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:4280"
"%~dp0app\\node.exe" "%~dp0app\\server.mjs"
pause
`),
);
writeFileSync(
  join(app, 'Restablecer clave.bat'),
  crlf(`
@echo off
cd /d "%~dp0"
echo Esto borra la clave para crear una nueva. Tus datos financieros no se tocan.
pause
"%~dp0app\\node.exe" "%~dp0app\\server.mjs" reset-password
pause
`),
);
writeFileSync(join(app, 'LEEME.txt'), crlf(readFileSync(join('scripts', 'windows-trial-LEEME.txt'), 'utf8')));

const archive = `FinancialTerminal-prueba-${new Date().toISOString().slice(0, 10)}.zip`;
execFileSync('zip', ['-q', '-r', archive, 'FinancialTerminal'], { cwd: out, stdio: 'inherit' });
console.log(`\nListo: ${join(out, archive)}`);
