import { readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { assertLocal } from '../import-local';
export const runtimeRoot = process.env.NEEDU_RUNTIME_ROOT ?? join(homedir(), '.local/share/needu-integration');
export const cli = process.env.NEEDU_SUPABASE_CLI ?? join(homedir(), '.local/share/needu-tools/supabase-3.8.0/supabase');
export const runtimeEnv = {
  PATH: process.env.PATH,
  HOME: homedir(),
  USER: process.env.USER,
  TMPDIR: process.env.TMPDIR,
  SUPABASE_HOME: join(runtimeRoot, 'supabase-home'),
  SUPABASE_TELEMETRY_DISABLED: '1',
  SUPABASE_NO_UPDATE_NOTIFIER: '1',
  SUPABASE_EXPERIMENTAL_STACK_ENABLED: '1',
};
export async function context(refresh = false) {
  const { workdir } = JSON.parse(await readFile(join(runtimeRoot, 'current.json'), 'utf8'));
  if (!String(workdir).includes('/needu-rehearsal-') || !(await readFile(join(workdir, '.needu-synthetic-only'), 'utf8')).startsWith('Synthetic local'))
    throw Error('SYNTHETIC_MARKER_REQUIRED');
  let status: any;
  if (refresh) {
    const r = spawnSync(cli, ['status', '--output-format', 'json', '--workdir', workdir], { env: runtimeEnv, encoding: 'utf8', timeout: 20000 });
    if (r.status !== 0) throw Error('LOCAL_STATUS');
    status = JSON.parse(r.stdout);
    await writeFile(join(runtimeRoot, 'status.json'), r.stdout, { mode: 0o600 });
  } else status = JSON.parse(await readFile(join(runtimeRoot, 'status.json'), 'utf8'));
  if (status.linked_project) throw Error('LINKED_PROJECT_FORBIDDEN');
  const env = status.env;
  if (env?.API_URL) {
    assertLocal(env.API_URL);
    assertLocal(env.DB_URL);
  }
  return { workdir, status, env, root: runtimeRoot };
}
