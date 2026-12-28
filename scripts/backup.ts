import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
export function encryptBackup(input: Uint8Array, password: string) {
  if (password.length < 16) throw new Error('PASSPHRASE_LENGTH');
  const salt = randomBytes(16),
    iv = randomBytes(12),
    key = scryptSync(password, salt, 32);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from('NEEDU-BACKUP-v1'));
  const encrypted = Buffer.concat([cipher.update(input), cipher.final()]);
  return Buffer.from(
    JSON.stringify({
      format: 'NEEDU-BACKUP-v1',
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: encrypted.toString('base64'),
    }),
  );
}
export function decryptBackup(input: Uint8Array, password: string) {
  const value = JSON.parse(Buffer.from(input).toString('utf8'));
  if (value.format !== 'NEEDU-BACKUP-v1') throw new Error('FORMAT');
  const key = scryptSync(password, Buffer.from(value.salt, 'base64'), 32);
  const cipher = createDecipheriv('aes-256-gcm', key, Buffer.from(value.iv, 'base64'));
  cipher.setAAD(Buffer.from(value.format));
  cipher.setAuthTag(Buffer.from(value.tag, 'base64'));
  return Buffer.concat([cipher.update(Buffer.from(value.data, 'base64')), cipher.final()]);
}
async function main() {
  const args = process.argv.slice(2),
    mode = args[0],
    input = args[args.indexOf('--input') + 1],
    output = args[args.indexOf('--out') + 1],
    password = process.env.NEEDU_BACKUP_PASSPHRASE;
  if (!['encrypt', 'decrypt'].includes(mode) || !args.includes('--input') || !args.includes('--out') || !password) throw new Error('ARGUMENTS');
  const raw = await readFile(input);
  const result = mode === 'encrypt' ? encryptBackup(raw, password) : decryptBackup(raw, password);
  await mkdir(dirname(resolve(output)), { recursive: true, mode: 0o700 });
  await writeFile(output, result, { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ mode, bytes: result.length, completed: true }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch(() => {
    console.error('백업 처리 실패: 원본·비밀번호·출력 경로를 확인해 주세요. 기존 파일은 덮어쓰지 않습니다.');
    process.exitCode = 1;
  });
