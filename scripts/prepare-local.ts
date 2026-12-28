import { mkdtemp, mkdir, copyFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Copy only source/config files, never an existing .env, local status, exports or credentials.
const root = await mkdtemp(join(tmpdir(), 'needu-rehearsal-'));
const allowed = ['.sql', '.ts', '.toml', '.json'];
async function copy(from: string, to: string) {
  await mkdir(to, { recursive: true, mode: 0o700 });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const source = join(from, entry.name),
      destination = join(to, entry.name);
    if (entry.isDirectory()) await copy(source, destination);
    else if (allowed.some(ext => entry.name.endsWith(ext))) await copyFile(source, destination);
  }
}
await copy('supabase', join(root, 'supabase'));
console.log(
  JSON.stringify({
    workdir: root,
    configOnly: true,
    command: `supabase start --workdir ${root}`,
    note: 'Docker와 Supabase CLI가 준비된 뒤 직접 실행합니다. 이 도구는 서비스·메일·SMS를 실행하지 않습니다.',
  }),
);
