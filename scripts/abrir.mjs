#!/usr/bin/env node
// Escritório Victor — um clique só.
// Liga o OpenCode, lê a senha que ele mostra, liga o escritório e abre o navegador.
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.HABBLAUD_OPENCODE_PORT || '4096';
const opencodeUrl = process.env.HABBLAUD_OPENCODE_URL || `http://127.0.0.1:${port}`;
const officeUrl = 'http://localhost:4747';

// Leva os 15 cargos ao OpenCode global, para funcionarem em qualquer pasta de projeto.
spawnSync(process.execPath, [join(root, 'scripts', 'instalar-time.mjs')], { cwd: root, stdio: 'inherit' });

let office = null;
let shuttingDown = false;
let officeStarted = false;

function stopAll(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (office && !office.killed) office.kill();
  process.exit(code);
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => stopAll(0));

function portInUse() {
  return new Promise((ok) => {
    const s = net.connect({ host: '127.0.0.1', port: Number(port) });
    s.once('connect', () => { s.destroy(); ok(true); });
    s.once('error', () => ok(false));
  });
}

/** Se ficou um OpenCode de outra sessão na porta, encerra só ele para evitar "port in use". */
function freePort() {
  if (process.platform !== 'win32') {
    spawnSync('sh', ['-c', `lsof -ti tcp:${port} | xargs -r kill`], { stdio: 'ignore' });
    return;
  }
  const out = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' });
  const pids = new Set();
  for (const line of (out.stdout || '').split('\n')) {
    if (!/LISTENING/i.test(line)) continue;
    if (!line.includes(':' + port + ' ')) continue;
    const m = line.trim().match(/(\d+)\s*$/);
    if (m && Number(m[1]) !== process.pid) pids.add(m[1]);
  }
  for (const pid of pids) {
    console.log(`Liberando a porta ${port} (processo ${pid})...`);
    spawnSync('taskkill', ['/PID', pid, '/F'], { stdio: 'ignore' });
  }
}

console.log('Escritório Victor: ligando o OpenCode...');
if (await portInUse()) {
  console.log('A porta ' + port + ' já está em uso (OpenCode de outra aba). Liberando...');
  freePort();
  await new Promise((r) => setTimeout(r, 600));
}
const ocCmd = process.platform === 'win32' ? 'opencode.cmd' : 'opencode';
const oc = spawn(ocCmd, ['serve', '--port', port], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'pipe'],
  shell: process.platform === 'win32',
});

let buffer = '';
let fallback = null;
function onOutput(chunk) {
  const text = chunk.toString();
  process.stdout.write(text);
  buffer = (buffer + text).slice(-1000);
  const m = buffer.match(/server password\s+(\S+)/i);
  if (m) startOffice(m[1]);
}
oc.stdout.on('data', onOutput);
oc.stderr.on('data', onOutput);
oc.on('exit', (code) => {
  if (shuttingDown) return;
  console.log('\nO OpenCode parou. Fechando o escritório...');
  stopAll(code ?? 0);
});

function startOffice(password) {
  if (officeStarted) return;
  officeStarted = true;
  if (fallback) clearTimeout(fallback);
  console.log('Senha recebida automaticamente. Ligando o escritório...');
  const env = {
    ...process.env,
    HABBLAUD_OPENCODE_URL: opencodeUrl,
    HABBLAUD_OPENCODE_PASSWORD: password || process.env.HABBLAUD_OPENCODE_PASSWORD || '',
    HABBLAUD_CLAUDE: '0',
    HABBLAUD_CODEX: '0',
    HABBLAUD_GROK: '0',
    HABBLAUD_EXTERNAL: '0',
  };
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  office = spawn(npmCmd, ['run', 'dev'], {
    cwd: root,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  office.on('exit', (code) => stopAll(code ?? 0));
  openBrowserWhenReady();
}

// Se o OpenCode não mostrar senha (ex.: senha já definida), segue mesmo assim.
fallback = setTimeout(() => startOffice(''), 4000);

async function openBrowserWhenReady() {
  for (let i = 0; i < 60 && !shuttingDown; i++) {
    try {
      const r = await fetch(officeUrl + '/api/health');
      if (r.ok) {
        console.log('Escritório pronto: ' + officeUrl);
        if (process.platform === 'win32') {
          spawn('cmd.exe', ['/c', 'start', '', officeUrl], { stdio: 'ignore', shell: false });
        }
        return;
      }
    } catch { /* ainda subindo */ }
    await new Promise(r => setTimeout(r, 500));
  }
}
