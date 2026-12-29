// ConfiguraÃ§Ã£o do servidor a partir das variÃ¡veis de ambiente (documentadas em server/README.md).
import { existsSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverObservedClaudeDirs } from './accounts/detect';
import { parseAllowedHosts } from './http/guard';
import { parseRemoteConfig, type RemoteConfig } from './http/remote';
import { parseGithubRepo } from './updates/checker';
import { tr } from '../shared/i18n';

export interface ServerConfig {
  port: number;
  host: string;
  /** `--dev`: Vite em middleware mode (HMR) no mesmo servidor. */
  dev: boolean;
  /** Liga o simulador de demonstraÃ§Ã£o ao iniciar. */
  demo: boolean;
  /** Rodando dentro de um container (PIDs do registro sÃ£o do host: nÃ£o dÃ¡ para checÃ¡-los). */
  inDocker: boolean;
  home: string;
  /** Config dirs do Claude Code observados (um por conta). */
  claudeDirs: string[];
  /** Observa sessÃµes do Claude Code; HABBLAUD_CLAUDE=0 desliga (modo sÃ³ OpenCode). */
  claude: boolean;
  /** Onde o Habblaud guarda o prÃ³prio estado (nomes persistidos). */
  dataDir: string;
  /**
   * Pasta com o uso capturado pelo statusline do Claude Code (scripts/statusline-tap.mjs):
   * HABBLAUD_USAGE_DIR ou ~/.habblaud/usage. No Docker, o docker-up monta essa pasta em /usage.
   */
  usageDir: string;
  /** Nomes extras aceitos no cabeÃ§alho Host/Origin (HABBLAUD_ALLOWED_HOSTS); localhost e IPs sempre valem. */
  allowedHosts: Set<string>;
  /**
   * Terminal (GET /api/agents/:id/terminal) ligado: sÃ³ com bind local, isto Ã©, com o Habblaud acessÃ­vel apenas
   * pelo prÃ³prio computador (ver terminalOffReason). Ã a trava de tudo o que mostra ou age sobre as sessÃµes.
   */
  terminal: boolean;
  /**
   * Mensagens pelo escritÃ³rio (POST /api/messages e a caixa de entrada do plugin habblaud-mensagens) ligadas: a
   * trava do terminal e HABBLAUD_MENSAGENS sem desligar (ver messagesOffReason).
   */
  messages: boolean;
  /** Grava a linha do tempo do escritÃ³rio para o timelapse (<dataDir>/timeline); HABBLAUD_TIMELINE=0 desliga. */
  timeline: boolean;
  /** Nomeia cada sala com o tÃ­tulo da sessÃ£o do agente principal, em vez do nome da pasta; HABBLAUD_ROOM_TITLES=1 liga. */
  roomTitles: boolean;
  /** Raiz do projeto (onde fica o package.json); serve dist/client a partir daqui. */
  rootDir: string;
  version: string;
  /** RepositÃ³rio no GitHub ("dono/nome", do campo `repository` do package.json) onde saem as versÃµes novas. */
  repo?: string;
  /** Consulta o GitHub atrÃ¡s de versÃ£o nova (server/updates/checker.ts); HABBLAUD_UPDATE_CHECK=0 desliga. */
  updateCheck: boolean;
  /** Observa as sessÃµes do Codex (sources/codex/); HABBLAUD_CODEX=0 desliga. */
  codex: boolean;
  /** Observa as sessÃµes da CLI do Grok Build (sources/grok/); HABBLAUD_GROK=0 desliga. */
  grok: boolean;
  /** Servidor do OpenCode observado (sources/opencode/); ausente = desligada (sem HABBLAUD_OPENCODE_URL). */
  opencode?: OpenCodeConfig;
  /** Por que a fonte do OpenCode ficou desligada com a configuraÃ§Ã£o errada (vai para o log ao iniciar). */
  opencodeWarning?: string;
  /** Aceita agentes externos (POST /api/external/events, sources/external/); HABBLAUD_EXTERNAL=0 desliga. */
  external: boolean;
  /** Minutos sem eventos atÃ© um agente externo sair sozinho (HABBLAUD_EXTERNAL_TTL; padrÃ£o 30). */
  externalTtlMin?: number;
  /**
   * Canal paralelo de aprovaÃ§Ã£o do Codex (sources/codex/appserver/service.ts: junta-se ao daemon do app-server que o
   * TUI jÃ¡ subiu): o Codex ligado, fora do Docker, a trava do terminal e HABBLAUD_CODEX_APPSERVER sem desligar (ver
   * codexAppServerOffReason).
   */
  codexAppServer: boolean;
  /** Segunda porta, com login, para o celular na rede local (http/remote.ts); ausente = desligada. */
  remote?: RemoteConfig;
  /** Por que o acesso remoto ficou desligado quando as variÃ¡veis estÃ£o incompletas. */
  remoteWarning?: string;
  /** Habblaud World (server/world/): conta, personagem e, nas prÃ³ximas fases, o prÃ©dio no mundo. */
  world: WorldConfig;
}

export interface WorldConfig {
  /** HABBLAUD_WORLD diferente de 0 (false, off, no): as rotas /api/world/* existem e a interface mostra a seÃ§Ã£o. */
  enabled: boolean;
  /**
   * Base HTTP(S) do servidor do mundo, sem barra no fim (de HABBLAUD_WORLD_URL ou, sem ela, DEFAULT_WORLD_URL;
   * `wss://` vira `https://`). Ausente = HABBLAUD_WORLD_URL recusada (`warning` diz por quÃª): o recurso fica desligado
   * e nada sai do computador. O WebSocket Ã© a mesma origem com /v1/socket.
   */
  url?: string;
  /** A URL veio do padrÃ£o (HABBLAUD_WORLD_URL ausente ou vazia). */
  defaultUrl?: true;
  /**
   * `--dev` ou HABBLAUD_WORLD_DEV=1: aceita tambÃ©m `http://` e `ws://` para 127.0.0.1 e host.docker.internal (servidor do
   * mundo local; do container do Habblaud, o host Ã© host.docker.internal).
   */
  dev: boolean;
  /** Por que HABBLAUD_WORLD_URL foi recusada (vai para o log ao iniciar). */
  warning?: string;
}

export interface OpenCodeConfig {
  /** Origem do servidor (HABBLAUD_OPENCODE_URL, sem barra no fim), ex.: http://127.0.0.1:4096. */
  url: string;
  /** Senha do basic auth (usuÃ¡rio `opencode`): do arquivo de HABBLAUD_OPENCODE_PASSWORD_FILE ou de HABBLAUD_OPENCODE_PASSWORD. */
  password?: string;
}

/**
 * A fonte do OpenCode sÃ³ liga com HABBLAUD_OPENCODE_URL (origem http(s), sem usuÃ¡rio, caminho nem parÃ¢metros). A senha
 * vem do arquivo HABBLAUD_OPENCODE_PASSWORD_FILE (preferido) ou da variÃ¡vel HABBLAUD_OPENCODE_PASSWORD. Arquivo ilegÃ­vel
 * desliga a fonte (nunca tenta sem a senha que o servidor pediu).
 */
export function parseOpenCodeConfig(env: NodeJS.ProcessEnv): { config?: OpenCodeConfig; warning?: string } {
  const raw = env.HABBLAUD_OPENCODE_URL?.trim();
  if (!raw) return {};
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { warning: tr('HABBLAUD_OPENCODE_URL recusada: nÃ£o Ã© uma URL. OpenCode desligado.') };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { warning: tr('HABBLAUD_OPENCODE_URL recusada: use http:// ou https://. OpenCode desligado.') };
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    return { warning: tr('HABBLAUD_OPENCODE_URL recusada: sÃ³ a origem (http://127.0.0.1:4096), sem usuÃ¡rio, caminho nem parÃ¢metros. OpenCode desligado.') };
  }
  const file = env.HABBLAUD_OPENCODE_PASSWORD_FILE?.trim();
  let password: string | undefined;
  if (file) {
    try {
      const path = file === '~' || file.startsWith('~/') ? join(env.HOME || homedir(), file.slice(1)) : resolve(file);
      password = readFileSync(path, 'utf8').trim() || undefined;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? tr('erro de leitura');
      return { warning: tr('HABBLAUD_OPENCODE_PASSWORD_FILE nÃ£o pÃ´de ser lido ({0}). OpenCode desligado.', [code]) };
    }
  } else {
    password = env.HABBLAUD_OPENCODE_PASSWORD?.trim() || undefined;
  }
  return { config: { url: url.origin, ...(password ? { password } : {}) } };
}

/** HABBLAUD_EXTERNAL_TTL: minutos (inteiro de 1 a 1440); invÃ¡lido ou ausente = o padrÃ£o da fonte. */
export function externalTtlOf(v: string | undefined): number | undefined {
  const n = Number.parseInt(v?.trim() ?? '', 10);
  return Number.isInteger(n) && n >= 1 && n <= 1440 ? n : undefined;
}

export function isTruthy(v: string | undefined): boolean {
  return !!v && /^(1|true|yes|sim|on)$/i.test(v.trim());
}

/** Sobe a partir de `from` atÃ© achar o package.json do projeto. */
export function findRoot(from: string): string {
  let dir = from;
  for (let i = 0; i < 6; i++) {
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg)) {
      try {
        const name = (JSON.parse(readFileSync(pkg, 'utf8')) as { name?: unknown }).name;
        if (name === 'habblaud') return dir;
      } catch {
        // package.json ilegÃ­vel: continua subindo
      }
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return resolve(from, '..');
}

/** VersÃ£o e repositÃ³rio do package.json. */
function readPackage(rootDir: string): { version: string; repo?: string } {
  try {
    const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8')) as { version?: unknown; repository?: unknown };
    return { version: typeof pkg.version === 'string' ? pkg.version : '0.0.0', repo: parseGithubRepo(pkg.repository) };
  } catch {
    return { version: '0.0.0' };
  }
}

export function detectDocker(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.HABBLAUD_IN_DOCKER !== undefined) return isTruthy(env.HABBLAUD_IN_DOCKER);
  return existsSync('/.dockerenv');
}

/**
 * EndereÃ§o de escuta que sÃ³ o prÃ³prio computador alcanÃ§a: 127.0.0.0/8, `::1` (com ou sem colchetes)
 * ou `localhost`. `0.0.0.0`, `::`, IPs de rede e nomes quaisquer nÃ£o contam.
 */
export function isLoopbackBind(value: string | undefined): boolean {
  let v = value?.trim().toLowerCase() ?? '';
  if (v.startsWith('[') && v.endsWith(']')) v = v.slice(1, -1);
  if (v === 'localhost') return true;
  const family = isIP(v);
  if (family === 4) return v.startsWith('127.');
  if (family !== 6) return false;
  try {
    // Forma canÃ´nica (0:0:0:0:0:0:0:1 -> [::1]).
    return new URL(`http://[${v}]/`).hostname === '[::1]';
  } catch {
    return false;
  }
}

/**
 * Por que o terminal fica desligado (undefined = ligado). Os transcripts tÃªm a conversa inteira, entÃ£o ele
 * sÃ³ liga quando o Habblaud nÃ£o fica exposto alÃ©m do prÃ³prio computador:
 * - Node: o HABBLAUD_HOST precisa ser loopback;
 * - Docker: o processo sempre escuta em 0.0.0.0 dentro do container e quem decide a exposiÃ§Ã£o Ã© a porta
 *   publicada no host, HABBLAUD_BIND (o docker-compose.yml repassa o mesmo valor ao container). Ausente
 *   ou vazia = desligado: sem ela nÃ£o dÃ¡ para saber se a porta estÃ¡ exposta.
 * HABBLAUD_TERMINAL com qualquer valor que nÃ£o seja "ligado" (0, false, off...) desliga; nÃ£o existe forma
 * de ligar com a porta exposta.
 */
export function terminalOffReason(env: NodeJS.ProcessEnv, host: string, inDocker: boolean): string | undefined {
  const flag = env.HABBLAUD_TERMINAL?.trim();
  if (flag && !isTruthy(flag)) return `HABBLAUD_TERMINAL=${flag}`;
  if (inDocker) {
    const bind = env.HABBLAUD_BIND?.trim();
    if (!bind) return tr('HABBLAUD_BIND nÃ£o chegou ao container, entÃ£o a porta pode estar exposta na rede');
    return isLoopbackBind(bind) ? undefined : tr('a porta estÃ¡ exposta na rede: HABBLAUD_BIND={0}', [bind]);
  }
  return isLoopbackBind(host) ? undefined : tr('a porta estÃ¡ exposta na rede: HABBLAUD_HOST={0}', [host]);
}

/**
 * Por que as mensagens pelo escritÃ³rio ficam desligadas (undefined = ligadas). Elas entram na sessÃ£o como se vocÃª
 * as tivesse digitado, entÃ£o seguem a trava do terminal; HABBLAUD_MENSAGENS com qualquer valor que nÃ£o seja
 * "ligado" (0, false, off, no...) desliga sÃ³ elas.
 */
export function messagesOffReason(env: NodeJS.ProcessEnv, host: string, inDocker: boolean): string | undefined {
  const flag = env.HABBLAUD_MENSAGENS?.trim();
  if (flag && !isTruthy(flag)) return `HABBLAUD_MENSAGENS=${flag}`;
  const terminal = terminalOffReason(env, host, inDocker);
  return terminal ? tr('mesma trava do terminal: {0}', [terminal]) : undefined;
}

/**
 * Por que o canal paralelo de aprovaÃ§Ã£o do Codex fica desligado (undefined = ligado). Ele responde pedidos do codex no
 * terminal, entÃ£o segue a trava do terminal; no Docker o daemon (socket AF_UNIX do host) nÃ£o Ã© alcanÃ§Ã¡vel; HABBLAUD_CODEX
 * ou HABBLAUD_CODEX_APPSERVER com qualquer valor que nÃ£o seja "ligado" (0, false, off...) desliga.
 */
export function codexAppServerOffReason(env: NodeJS.ProcessEnv, host: string, inDocker: boolean): string | undefined {
  const codex = env.HABBLAUD_CODEX?.trim();
  if (codex && !isTruthy(codex)) return `HABBLAUD_CODEX=${codex}`;
  const flag = env.HABBLAUD_CODEX_APPSERVER?.trim();
  if (flag && !isTruthy(flag)) return `HABBLAUD_CODEX_APPSERVER=${flag}`;
  if (inDocker) return tr('no Docker o daemon do Codex (no host) nÃ£o Ã© alcanÃ§Ã¡vel');
  const terminal = terminalOffReason(env, host, inDocker);
  return terminal ? tr('mesma trava do terminal: {0}', [terminal]) : undefined;
}

/**
 * O servidor do Habblaud World quando HABBLAUD_WORLD_URL estÃ¡ ausente ou vazia: o World vem ligado por padrÃ£o, mas nada
 * sai do computador antes de a pessoa criar a conta e entrar (server/world/service.ts). HABBLAUD_WORLD=0 desliga tudo.
 */
export const DEFAULT_WORLD_URL = 'https://server.habblaud.com';

/** Hosts aceitos sem TLS no modo de desenvolvimento: o prÃ³prio computador e, de dentro do Docker, o host. */
const LOCAL_WORLD_HOSTS: readonly string[] = ['127.0.0.1', 'host.docker.internal'];

/**
 * Habblaud World a partir do ambiente. Sem HABBLAUD_WORLD_URL, DEFAULT_WORLD_URL. A URL sÃ³ vale com `https://` ou
 * `wss://` (o token do dispositivo nunca anda sem TLS); `http://` e `ws://` sÃ³ no modo de desenvolvimento e sÃ³ para
 * 127.0.0.1 ou host.docker.internal (o servidor do mundo rodando no prÃ³prio computador, visto de fora ou de dentro do
 * Docker). Nada de caminho, usuÃ¡rio, senha ou parÃ¢metros: sÃ³ o endereÃ§o do servidor. Uma URL definida e recusada nÃ£o
 * cai no padrÃ£o: o recurso fica desligado, com o motivo em `warning`.
 */
export function parseWorldConfig(env: NodeJS.ProcessEnv, argv: string[]): WorldConfig {
  const flag = env.HABBLAUD_WORLD?.trim();
  const enabled = !flag || isTruthy(flag);
  const dev = argv.includes('--dev') || isTruthy(env.HABBLAUD_WORLD_DEV);
  if (!enabled) return { enabled, dev };
  const raw = env.HABBLAUD_WORLD_URL?.trim();
  if (!raw) return { enabled, dev, url: DEFAULT_WORLD_URL, defaultUrl: true };
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { enabled, dev, warning: tr('HABBLAUD_WORLD_URL nÃ£o Ã© um endereÃ§o vÃ¡lido') };
  }
  const secure = u.protocol === 'https:' || u.protocol === 'wss:';
  const local = (u.protocol === 'http:' || u.protocol === 'ws:') && LOCAL_WORLD_HOSTS.includes(u.hostname);
  if (!secure && !(local && dev)) {
    return {
      enabled,
      dev,
      warning: local
        ? tr('HABBLAUD_WORLD_URL com http:// (127.0.0.1 ou host.docker.internal) sÃ³ vale no modo de desenvolvimento (--dev ou HABBLAUD_WORLD_DEV=1)')
        : tr('HABBLAUD_WORLD_URL precisa comeÃ§ar com https:// ou wss://'),
    };
  }
  if (u.username || u.password || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) {
    return { enabled, dev, warning: tr('HABBLAUD_WORLD_URL deve ter sÃ³ o endereÃ§o do servidor (sem caminho, usuÃ¡rio, senha ou parÃ¢metros)') };
  }
  return { enabled, dev, url: `${secure ? 'https:' : 'http:'}//${u.host}` };
}

/** EndereÃ§o do WebSocket do mundo a partir da base HTTP(S) (ServerConfig.world.url). */
export function worldSocketUrl(base: string): string {
  return `${base.replace(/^http/, 'ws').replace(/\/+$/, '')}/v1/socket`;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, argv: string[] = process.argv): ServerConfig {
  const home = env.HOME || homedir();
  const inDocker = detectDocker(env);
  const port = Number.parseInt(env.HABBLAUD_PORT ?? '', 10);
  const rootDir = findRoot(dirname(fileURLToPath(import.meta.url)));
  const host = env.HABBLAUD_HOST?.trim() || '127.0.0.1';
  const pkg = readPackage(rootDir);
  const remote = parseRemoteConfig(env, inDocker);
  const opencode = parseOpenCodeConfig(env);
  const claude = !env.HABBLAUD_CLAUDE?.trim() || isTruthy(env.HABBLAUD_CLAUDE);
  return {
    port: Number.isFinite(port) && port > 0 && port < 65536 ? port : 4747,
    host,
    dev: argv.includes('--dev'),
    demo: isTruthy(env.HABBLAUD_DEMO) || argv.includes('--demo'),
    inDocker,
    home,
    claudeDirs: claude ? discoverObservedClaudeDirs(env, home) : [],
    claude,
    dataDir: resolve(env.HABBLAUD_DATA_DIR?.trim() || (inDocker ? '/data' : join(home, '.habblaud'))),
    usageDir: resolve(env.HABBLAUD_USAGE_DIR?.trim() || join(home, '.habblaud', 'usage')),
    allowedHosts: parseAllowedHosts(env.HABBLAUD_ALLOWED_HOSTS),
    terminal: terminalOffReason(env, host, inDocker) === undefined,
    messages: messagesOffReason(env, host, inDocker) === undefined,
    timeline: !env.HABBLAUD_TIMELINE?.trim() || isTruthy(env.HABBLAUD_TIMELINE),
    roomTitles: isTruthy(env.HABBLAUD_ROOM_TITLES),
    rootDir,
    version: pkg.version,
    repo: pkg.repo,
    updateCheck: !env.HABBLAUD_UPDATE_CHECK?.trim() || isTruthy(env.HABBLAUD_UPDATE_CHECK),
    codex: !env.HABBLAUD_CODEX?.trim() || isTruthy(env.HABBLAUD_CODEX),
    grok: !env.HABBLAUD_GROK?.trim() || isTruthy(env.HABBLAUD_GROK),
    opencode: opencode.config,
    opencodeWarning: opencode.warning,
    external: !env.HABBLAUD_EXTERNAL?.trim() || isTruthy(env.HABBLAUD_EXTERNAL),
    externalTtlMin: externalTtlOf(env.HABBLAUD_EXTERNAL_TTL),
    codexAppServer: codexAppServerOffReason(env, host, inDocker) === undefined,
    remote: remote.config,
    remoteWarning: remote.warning,
    world: parseWorldConfig(env, argv),
  };
}
