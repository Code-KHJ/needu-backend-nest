/** User-only pinned official CLI installation; no sudo, account, shell profile or service registration. */
import { mkdir, readFile, writeFile, chmod, access } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { sha256 } from '../migration-safety';
if (process.platform !== 'darwin' || process.arch !== 'arm64') throw Error('THIS_INSTALLER_REQUIRES_APPLE_SILICON');
const version = '3.8.0',
  root = join(homedir(), '.local/share/needu-tools/supabase-' + version),
  name = `supabase_${version}_darwin_arm64.tar.gz`,
  base = `https://github.com/supabase/cli/releases/download/v${version}/`;
await mkdir(root, { recursive: true, mode: 0o700 });
const sums = await (await fetch(base + 'checksums.txt', { signal: AbortSignal.timeout(30000) })).text();
const expected = sums
  .split('\n')
  .find(x => x.trim().split(/\s+/).at(-1) === name)
  ?.split(/\s+/)[0];
if (!expected) throw Error('OFFICIAL_CHECKSUM_REQUIRED');
const archive = join(root, name);
try {
  await access(archive);
} catch {
  const r = await fetch(base + name, { signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw Error('DOWNLOAD');
  await writeFile(archive, new Uint8Array(await r.arrayBuffer()), { mode: 0o600 });
}
if (sha256(await readFile(archive)) !== expected) throw Error('CLI_CHECKSUM_MISMATCH');
const unpack = spawnSync('/usr/bin/tar', ['-xzf', archive, '-C', root, 'supabase'], { stdio: 'ignore' });
if (unpack.status !== 0) throw Error('CLI_EXTRACT');
await chmod(join(root, 'supabase'), 0o700);
console.log(JSON.stringify({ version, checksumVerified: true, userOnly: true, systemSettingsChanged: false }));
