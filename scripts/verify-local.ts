import { Client } from 'pg';
import { readFile } from 'node:fs/promises';
import { assertLocal } from './import-local';
import { verifyPlan } from './reconcile';
const args = process.argv.slice(2);
if (!args.includes('--input') || !process.env.LOCAL_DATABASE_URL) throw Error('LOCAL_CONFIG');
assertLocal(process.env.LOCAL_DATABASE_URL);
const db = new Client({ connectionString: process.env.LOCAL_DATABASE_URL });
await db.connect();
try {
  await db.query('begin read only');
  const result = await verifyPlan(db, JSON.parse(await readFile(args[args.indexOf('--input') + 1], 'utf8')));
  await db.query('rollback');
  console.log(JSON.stringify(result));
  if (result.missing || result.mismatched) process.exitCode = 1;
} finally {
  await db.end();
}
