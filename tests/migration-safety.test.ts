import { test, expect } from 'vitest';
import { validateDestination, authorizeLocalApply, sha256 } from '../scripts/migration-safety';
import { createPlan } from '../scripts/migration';
import { validatePlan, compareRow } from '../scripts/reconcile';
import { encryptBackup } from '../scripts/backup';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
test('remote destinations only validate in explicit simulation; execution and crossed project are rejected', () => {
  const target = {
    apiUrl: 'https://synthetic.supabase.co',
    dbUrl: 'postgresql://user@db.synthetic.supabase.co/postgres',
    environment: 'production',
    confirm: 'synthetic',
  };
  expect(() => validateDestination({ ...target, allowRemote: true })).toThrow('FORBIDDEN');
  expect(() => validateDestination({ ...target, allowRemote: true, simulate: true, dbUrl: 'postgresql://user@db.other.supabase.co/postgres' })).toThrow(
    'FORBIDDEN',
  );
  expect(validateDestination({ ...target, allowRemote: true, simulate: true }).mode).toBe('remote-simulation');
  expect(() =>
    validateDestination({
      apiUrl: 'http://127.0.0.1:54321',
      dbUrl: 'postgresql://user@127.0.0.1/postgres',
      environment: 'production',
      confirm: 'http://127.0.0.1:54321',
    }),
  ).toThrow('CONFIRMATION');
});
test('apply requires matching fresh restored encrypted DB and file checksums before any transport', async () => {
  const root = await mkdtemp(join(tmpdir(), 'needu-proof-test-'));
  try {
    const plan = createPlan({ database: 'needu_renewal', tables: {} });
    const bytes = encryptBackup(Buffer.from('synthetic backup'), 'synthetic-test-passphrase-long');
    const file = join(root, 'archive.enc');
    await writeFile(file, bytes, { mode: 0o600 });
    const filesPath = join(root, 'files.enc');
    const filesBytes = encryptBackup(Buffer.from('synthetic file archive'), 'synthetic-test-passphrase-long');
    await writeFile(filesPath, filesBytes, { mode: 0o600 });
    const proof = {
      environment: 'local-synthetic',
      destination: 'http://127.0.0.1:54321',
      sourceChecksum: plan.source_checksum,
      planSha256: sha256(JSON.stringify(plan)),
      restoredAt: new Date().toISOString(),
      database: { path: file, sha256: sha256(bytes), restored: true },
      files: { path: filesPath, sha256: sha256(filesBytes), restored: true },
    };
    const path = join(root, 'proof.json');
    await writeFile(path, JSON.stringify(proof));
    const input = { apiUrl: proof.destination, dbUrl: 'postgresql://user@127.0.0.1/postgres', confirm: proof.destination, proofPath: path, plan };
    await expect(authorizeLocalApply(input)).resolves.toBe(true);
    await expect(authorizeLocalApply({ ...input, confirm: 'http://localhost:54321' })).rejects.toThrow('CONFIRMATION');
    await writeFile(file, Buffer.from('tampered'));
    await expect(authorizeLocalApply(input)).rejects.toThrow('CHECKSUM');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('duplicates and data drift fail instead of silently skipping rows; timestamp zones compare consistently', () => {
  const plan = createPlan({
    database: 'needu_renewal',
    tables: {
      corp: [
        { id: 1, corp_name: '합성기관' },
        { id: 1, corp_name: '중복' },
      ],
    },
  });
  expect(() => validatePlan(plan)).toThrow('DUPLICATE');
  expect(compareRow({ created_at: '2026-12-25T09:00:00+09:00', title: '합성' }, { created_at: '2026-12-25T00:00:00Z', title: '합성' })).toBe(true);
  expect(compareRow({ title: '변경' }, { title: '원본' })).toBe(false);
});

test('edited plans cannot import privilege metadata, email verification or marketing consent', () => {
  const plan = createPlan({ database: 'needu_renewal', tables: { user: [{ id: 1, user_id: 'synthetic@example.invalid', nickname: '합성 회원' }] } });
  expect(() => validatePlan({ ...plan, auth: [{ ...plan.auth[0], email_confirm: true }] })).toThrow('VERIFICATION');
  expect(() => validatePlan({ ...plan, auth: [{ ...plan.auth[0], role: 'service_role' }] })).toThrow('PRIVILEGE');
  const changed = structuredClone(plan);
  changed.tables.member_private[0].marketing_email = true;
  expect(() => validatePlan(changed)).toThrow('MARKETING');
});
test('remote design simulation requires matching backup and validation, makes no transport available', async () => {
  const { simulateMigration } = await import('../scripts/simulate-migration');
  const root = await mkdtemp(join(tmpdir(), 'needu-remote-simulation-'));
  try {
    const plan = createPlan({ database: 'needu_renewal', tables: {} });
    const db = encryptBackup(Buffer.from('synthetic db'), 'synthetic-backup-passphrase'),
      files = encryptBackup(Buffer.from('synthetic files'), 'synthetic-backup-passphrase');
    const dbPath = join(root, 'db.enc'),
      filePath = join(root, 'files.enc');
    await writeFile(dbPath, db);
    await writeFile(filePath, files);
    const target = {
      apiUrl: 'https://synthetic.supabase.co',
      dbUrl: 'postgresql://placeholder@db.synthetic.supabase.co/postgres',
      environment: 'production',
      confirm: 'synthetic',
      allowRemote: true,
      simulate: true,
    };
    const digest = sha256(JSON.stringify(plan));
    const proof = join(root, 'proof.json');
    await writeFile(
      proof,
      JSON.stringify({
        environment: 'production',
        destination: target.apiUrl,
        sourceChecksum: plan.source_checksum,
        planSha256: digest,
        restoredAt: new Date().toISOString(),
        database: { path: dbPath, sha256: sha256(db), restored: true },
        files: { path: filePath, sha256: sha256(files), restored: true },
      }),
    );
    const validation = { simulated: true, planSha256: digest, schemaVersion: 6, unresolved: 0 };
    expect(await simulateMigration(plan, target, proof, validation)).toMatchObject({
      writesPerformed: 0,
      networkRequests: 0,
      productionReadinessVerified: false,
    });
    await expect(simulateMigration(plan, { ...target, apply: true }, proof, validation)).rejects.toThrow('SIMULATION_ONLY');
    await expect(simulateMigration(plan, target, proof, { ...validation, unresolved: 1 })).rejects.toThrow('VALIDATION');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
