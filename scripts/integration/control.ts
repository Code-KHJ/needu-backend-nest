import { spawn, spawnSync } from 'node:child_process';
import { open, readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { context, cli, runtimeEnv, runtimeRoot } from './context';
const action = process.argv[2] ?? 'status';
if (!['prepare', 'start', 'stop', 'status'].includes(action)) throw Error('LOCAL_ACTION_ONLY');
if (action === 'prepare') {
  let exists = false;
  try {
    await readFile(join(runtimeRoot, 'current.json'));
    exists = true;
  } catch {}
  if (exists) {
    const previous = await context(true);
    if (previous.status.lifecycle === 'running') throw Error('STOP_PREVIOUS_SYNTHETIC_STACK_FIRST');
  }
  const prepared = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/prepare-local.ts'], { env: runtimeEnv, encoding: 'utf8' });
  if (prepared.status !== 0) throw Error('LOCAL_PREPARE');
  const info = JSON.parse(prepared.stdout);
  await mkdir(runtimeRoot, { recursive: true, mode: 0o700 });
  await writeFile(join(info.workdir, '.needu-synthetic-only'), 'Synthetic local rehearsal; no production resources or member data.\n', { mode: 0o600 });
  await writeFile(join(runtimeRoot, 'current.json'), JSON.stringify({ workdir: info.workdir }), { mode: 0o600 });
  await writeFile(join(runtimeRoot, 'status.json'), JSON.stringify({ linked_project: null, env: {} }), { mode: 0o600 });
  console.log(JSON.stringify({ prepared: true, workdir: info.workdir, envFilesCopied: false }));
  process.exit(0);
}
const { workdir, root } = await context();
const output = await open(join(root, action + '.json'), 'w', 0o600),
  log = await open(join(root, action + '.log'), 'w', 0o600);
const args = [action, ...(action === 'start' ? ['--runtime', 'native'] : []), '--output-format', 'json', '--workdir', workdir];
const child = spawn(cli, args, { env: runtimeEnv, stdio: ['ignore', output.fd, log.fd] });
const code = await new Promise<number | null>(resolve => child.on('exit', resolve));
await output.close();
await log.close();
let data: any;
try {
  data = JSON.parse(await readFile(join(root, action + '.json'), 'utf8'));
} catch {}
if (code !== 0) {
  console.error(JSON.stringify({ action, exit: code, error: data?.error?.message ?? 'See private local runtime log' }));
  process.exitCode = 1;
} else {
  if (data?.env) await writeFile(join(root, 'status.json'), JSON.stringify(data), { mode: 0o600 });
  console.log(
    JSON.stringify({
      action,
      exit: code,
      runtime: data?.runtime,
      readiness: data?.readiness,
      services: data?.services?.map((s: any) => ({ service: s.service, state: s.state, health: s.health })),
    }),
  );
}
