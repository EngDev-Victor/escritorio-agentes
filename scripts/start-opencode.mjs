#!/usr/bin/env node
// Escritório Victor — liga o Habblaud com o OpenCode como única fonte.
// 1) Em outro terminal: opencode serve --port 4096
// 2) Aqui: npm run start:opencode
// 3) Abra: http://localhost:4747
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const port = process.env.HABBLAUD_OPENCODE_PORT || '4096';
const url = process.env.HABBLAUD_OPENCODE_URL || `http://127.0.0.1:${port}`;

const env = {
  ...process.env,
  HABBLAUD_OPENCODE_URL: url,
  HABBLAUD_CLAUDE: '0',
  HABBLAUD_CODEX: '0',
  HABBLAUD_GROK: '0',
  HABBLAUD_EXTERNAL: '0',
};

console.log('Escritório Victor: abrindo em http://localhost:4747');
console.log('Fonte: OpenCode em ' + url);

const localNpm = join(dirname(process.execPath), process.platform === 'win32' ? 'npm.cmd' : 'npm');
const cmd = existsSync(localNpm) ? localNpm : (process.platform === 'win32' ? 'npm.cmd' : 'npm');
const child = spawn(cmd, ['run', 'dev'], { env, stdio: 'inherit', shell: process.platform === 'win32' });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code) => process.exit(code ?? 0));
