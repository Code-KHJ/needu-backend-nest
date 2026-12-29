/** GitHub-only fenced staging deployment. Disabled/missing secrets => no network or CLI. */
import { readFile, writeFile, mkdtemp, mkdir, readdir, copyFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { deploymentGate, deploymentPhase, deploymentCommands, noSendSource, egressSource, stagingSql, type Target } from './guards';
async function main() {
  const target = JSON.parse(await readFile('deployment/staging-target.json', 'utf8')) as Target;
  const gate = deploymentGate(process.env, target);
  if (!gate.enabled) {
    console.log('Staging deploy skipped: disabled or secrets missing. CI validation only.');
    return;
  }
  const api = async (path: string) => {
    const r = await fetch(`https://api.supabase.com/v1/projects/${gate.ref}${path}`, {
      headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}` },
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw Error(`MANAGEMENT_PREFLIGHT_${r.status}`);
    return r.json();
  };
  // Metadata/auth configuration only. Never print the response (it can contain secrets).
  const phase = deploymentPhase(await api(''), await api('/config/auth'), target, gate.origin);
  // Resolve the entire allowed command plan before any mutation or CLI invocation.
  const commands = deploymentCommands(phase, gate.ref, process.argv.includes('--auth-bootstrap-only'));
  const root = await mkdtemp(join(tmpdir(), 'needu-staging-artifact-'));
  const copy = async (from: string, to: string) => {
    await mkdir(to, { recursive: true, mode: 0o700 });
    for (const e of await readdir(from, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const a = join(from, e.name),
        b = join(to, e.name);
      if (e.isDirectory()) await copy(a, b);
      else if (/\.(ts|sql|json|toml)$/.test(e.name)) await copyFile(a, b);
    }
  };
  try {
    await copy('supabase', join(root, 'supabase'));
    let core = await readFile(join(root, 'supabase/migrations/202612250001_core.sql'), 'utf8');
    await writeFile(
      join(root, 'supabase/migrations/202612280007_staging_lockdown.sql'),
      stagingSql(core, await readFile('deployment/staging-lockdown.sql', 'utf8')),
    );
    await writeFile(join(root, 'supabase/functions/_shared/staging-egress.ts'), egressSource(gate.ref));
    for (const name of ['automation', 'files', 'auth-email', 'auth-sms', 'subscription']) {
      const file = join(root, 'supabase/functions', name, 'index.ts');
      await writeFile(file, 'import "../_shared/staging-egress.ts";\n' + (await readFile(file, 'utf8')));
    }
    // Non-network feature endpoints fail closed even before credentials/body parsing.
    for (const name of ['automation', 'subscription', 'auth-email', 'auth-sms'])
      await writeFile(join(root, 'supabase/functions', name, 'index.ts'), noSendSource);
    const env = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      SUPABASE_ACCESS_TOKEN: process.env.SUPABASE_ACCESS_TOKEN,
      SUPABASE_DB_PASSWORD: process.env.SUPABASE_DB_PASSWORD,
      SUPABASE_TELEMETRY_DISABLED: '1',
      SUPABASE_NO_UPDATE_NOTIFIER: '1',
      SUPABASE_HOME: join(root, 'cli-home'),
      SUPABASE_YES: 'true',
    };
    const run = (args: string[]) => {
      const r = spawnSync('supabase', [...args, '--workdir', root], { env, encoding: 'utf8', timeout: 180000 });
      if (r.status !== 0) throw Error('CLI_STEP_FAILED_' + args.slice(0, 2).join('_'));
    };
    for (const args of commands) run(args);
    console.log(
      phase === 'auth-bootstrap'
        ? 'No-send auth-email bootstrap only. NO database changes, other functions, users or Cron. Configure the same-project Send Email Hook, then enable Email provider and run the guarded deployment again.'
        : 'Staging schema + locked functions deployed. No seed, cron or external providers enabled. Cloud journey tests remain pending.',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
main().catch(() => {
  console.error(
    'Staging deployment stopped by a guard or CLI failure. Check target/ref, scoped permissions, Auth no-send setup and database password. No secret/raw provider output is logged.',
  );
  process.exitCode = 1;
});
