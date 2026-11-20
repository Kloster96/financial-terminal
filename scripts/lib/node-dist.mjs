// Official Node.js builds from nodejs.org, checked against the published SHA-256 and cached in dist/node-cache.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const cache = join('dist', 'node-cache');

/** Downloads `node-<version>-<target>.<ext>` (for example win-x64.zip) once and returns its local path. */
export async function officialNodeArchive(version, target, ext) {
  const name = `node-${version}-${target}.${ext}`;
  const path = join(cache, name);
  const base = `https://nodejs.org/dist/${version}`;
  const sums = await fetch(`${base}/SHASUMS256.txt`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`SHASUMS256 download failed: ${r.status}`))));
  const expected = sums.split('\n').find((line) => line.endsWith(`  ${name}`))?.split(' ')[0];
  if (!expected) throw new Error(`No published checksum for ${name}`);
  const sha256 = (data) => createHash('sha256').update(data).digest('hex');
  if (existsSync(path) && sha256(readFileSync(path)) === expected) return path;

  const archive = await fetch(`${base}/${name}`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${name} download failed: ${r.status}`))));
  if (sha256(Buffer.from(archive)) !== expected) throw new Error(`Checksum mismatch for ${name}`);
  mkdirSync(cache, { recursive: true });
  writeFileSync(path, Buffer.from(archive));
  return path;
}

/** Extracts the node binary of an official archive into `dir` and returns its path. */
export function extractNode(archive, version, target, dir) {
  mkdirSync(dir, { recursive: true });
  if (target.startsWith('win-')) {
    execFileSync('unzip', ['-q', '-o', '-j', archive, `node-${version}-${target}/node.exe`, '-d', dir]);
    return join(dir, 'node.exe');
  }
  execFileSync('tar', ['-xzf', archive, '-C', dir, '--strip-components=2', `node-${version}-${target}/bin/node`]);
  return join(dir, 'node');
}
