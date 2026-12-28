/** Refresh unreleased definitions in the dedicated synthetic DB after a source change. Never remote. */
import { readFile } from 'node:fs/promises';
import { Client } from 'pg';
import { context } from './context';
const { env } = await context(true);
const db = new Client({ connectionString: env.DB_URL });
await db.connect();
try {
  const source = await readFile('supabase/migrations/202612250001_core.sql', 'utf8');
  for (const name of ['private.can_read_reviews()', 'public.read(', 'public.command(']) {
    const start = source.indexOf('create function ' + name);
    if (start < 0) throw Error('SOURCE_FUNCTION');
    const end = source.indexOf('$$;', start) + 3;
    await db.query(source.slice(start, end).replace('create function', 'create or replace function'));
  }
  console.log('Updated unreleased RPC definitions in synthetic local DB only.');
} finally {
  await db.end();
}
