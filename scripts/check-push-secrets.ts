/** Read tracked Git blobs only; never reads .env/private files or prints matched values. */
import { execFileSync } from 'node:child_process';
const git = (args: string[]) => execFileSync('git', args, { maxBuffer: 32 * 1024 * 1024 });
const patterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /AKIA[0-9A-Z]{16}/,
  /(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{15,}/,
  /Bearer [A-Za-z0-9_.-]{30,}/,
];
const commits = git(['rev-list', 'origin/main..HEAD']).toString().trim().split('\n').filter(Boolean);
const objects = new Set<string>();
let bad = false;
for (const commit of ['HEAD', ...commits])
  for (const row of git(['ls-tree', '-r', commit]).toString().trim().split('\n')) {
    const match = row.match(/^\d+ blob ([a-f0-9]+)\t(.+)$/);
    if (!match) continue;
    const [, sha, path] = match;
    if (/(^|\/)\.env(?:\.|$)/.test(path) && !path.endsWith('.env.example')) {
      console.error('Blocked tracked environment file: ' + path);
      bad = true;
    }
    if (objects.has(sha)) continue;
    objects.add(sha);
    const text = git(['cat-file', 'blob', sha]).toString();
    if (patterns.some(p => p.test(text))) {
      console.error('Blocked credential pattern in tracked path: ' + path);
      bad = true;
    }
  }
if (bad) process.exitCode = 1;
else
  console.log(
    `Known credential patterns absent across ${commits.length} new commits and ${objects.size} distinct tracked blobs. This is not proof that all secrets are absent.`,
  );
