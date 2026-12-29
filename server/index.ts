// Servidor do Habblaud: observa as sessÃµes abertas do Claude Code (todas as contas),
// mantÃ©m o modelo do escritÃ³rio e transmite via SSE. Sem dependÃªncias de runtime.
//   npm run dev    -> tsx server/index.ts --dev (Vite em middleware mode, HMR no mesmo servidor)
//   npm run demo   -> idem, com --demo (simulador ligado, como HABBLAUD_DEMO=1)
//   npm start      -> node dist/server/index.js (serve dist/client)
import http from 'node:http';
import { basename, dirname, join } from 'node:path';
import { codexDirsRefused, isDefaultDir } from './accounts/detect';
import { ContextWindowReader } from './accounts/context-window';
import { AccountsService } from './accounts/service';
import { codexAppServerOffReason, isTruthy, loadConfig, messagesOffReason, terminalOffReason, worldSocketUrl } from './config';
import { createApiHandler, sendJson } from './http/app';
import { createRequestGuard, isLoopbackHost } from './http/guard';
import { createRemoteGate, isRemoteRequest, loadSecret, RemoteSessions, startRemoteListener, type RemoteListener } from './http/remote';
import { Hub } from './http/sse';
import { createBrandHandler } from './http/brand';
import { createStaticHandler } from './http/static';
import { TerminalStreams } from './http/terminal';
import { createTimelineHandler } from './http/timeline';
import { TIMELINE_DIR, TimelineRecorder } from './history/timeline';
import { DayStatsService } from './history/daystats';
import { describeStateMigration, legacyEnvWarning, migrateLegacyStateDir } from './legacy';
import { errMsg, log } from './log';
import { NameStore } from './model/names';
import { Office } from './model/office';
import { RoomAliases } from './model/room-aliases';
import { createPtyRoutes } from './http/pty';
import { claudeBinFrom, isExecutableFile, loadPty, PtyManager, type ScreenFactory, type SpawnPty } from './pty/manager';
import { loadHeadlessScreen } from './pty/screen';
import { openMainAgent, SessionHistory } from './sources/history';
import { HistorySet, SourceSet } from './sources/source';
import { createPermissionRoutes } from './permissions/http';
import { NEEDS_YOU, noticePush } from './push/notices';
import { createPushRoutes } from './push/routes';
import { createPushService } from './push/service';
import { PermissionRegistry } from './permissions/registry';
import { codexAccountOf } from './codex/http';
import { HOOK_KEY_FILE, loadHookKey } from './codex/key';
import { createCodexQueueRunner, findCodexBin } from './messages/codex';
import { createMessageRoutes } from './messages/http';
import { MessageRegistry } from './messages/registry';
import { CodexAppServerService } from './sources/codex/appserver/service';
import type { CodexLive } from './sources/codex/live';
import { ClaudeWatcher } from './sources/watcher';
import { discoverCodexDirs } from './sources/codex/accounts';
import { CodexHistory } from './sources/codex/history';
import { CodexSource } from './sources/codex/source';
import { discoverGrokDirs } from './sources/grok/accounts';
import { GrokSource } from './sources/grok/source';
import { OpenCodeSource } from './sources/opencode/source';
import { ExternalSource } from './sources/external/source';
import { createBuildReader, readBuildInfo } from './build';
import { UpdateChecker } from './updates/checker';
import { getLocale, tr } from '../shared/i18n';
import type { PermissionRequestInfo, PlainExplanation } from '../shared/types';
import type { WorldLocale } from '../shared/world/protocol';
import { createCliRunner, createOpener, SpawnService } from './spawn/spawn';
import { runnableClaudeBin } from './claude-bin';
import { createClaudeRefiner } from './permissions/explain-claude';
import { AttachmentStore, attachmentsRoot, pruneAttachments, writeAttachments } from './spawn/attachments';
import { recentFolders } from './spawn/folders';
import { isDemoId } from '../shared/timeline';
import { DictationService } from './dictation/dictation';
import { createWhisperTranscriber, findWhisper } from './dictation/whisper';
import { DeliveryIndex } from './deliveries/deliveries';
import { FileFetcher } from './deliveries/fetcher';
import type { AgentInfo } from '../shared/types';
import { WorldClient } from './world/client';
import { createWorldRoutes } from './world/http';
import { WorldService } from './world/service';
import { WorldSettingsStore } from './world/settings';
import { OwnerSocial } from './world/social';
import { BuildingTokens } from './world/tokens';
import { BuildingUplink } from './world/uplink';
import { WorldViewer } from './world/viewer';
import { createProjectSizes } from './projects/sizes';
import { groupProjects } from '../shared/projects';

const config = loadConfig();
const startedAt = Date.now();

// Nome antigo (CodeTown, atÃ© a 0.3.2): leva ~/.codetown para ~/.habblaud antes de ler qualquer estado e avisa
// das variÃ¡veis CODETOWN_* que nÃ£o valem mais. No Docker, quem migra Ã© o docker:up.
if (!config.inDocker) {
  const r = migrateLegacyStateDir(config.home);
  const msg = describeStateMigration(r);
  if (msg) (r.error ? log.warn : log.info)(msg);
}
const legacyEnv = legacyEnvWarning(Object.keys(process.env));
if (legacyEnv) log.warn(legacyEnv);

const names = new NameStore(join(config.dataDir, 'names.json'));
names.load();
// Nomes de sala escolhidos pelo usuÃ¡rio (botÃ£o direito > Renomear).
const roomAliases = new RoomAliases(join(config.dataDir, 'rooms.json'));
roomAliases.load();

// Office, contas e fontes de agentes se referenciam (avisos de mudanÃ§a / fontes): ligaÃ§Ã£o tardia.
const late: { office?: Office; agents?: SourceSet; permissions?: PermissionRegistry; messages?: MessageRegistry; codexAppServer?: CodexAppServerService; ptys?: PtyManager; ptyOff?: string } = {};
// VersÃ£o nova: consulta a release mais recente no GitHub a cada 6 h (HABBLAUD_UPDATE_CHECK=0 desliga).
const updates = new UpdateChecker({
  current: config.version,
  repo: config.repo,
  enabled: config.updateCheck,
  file: join(config.dataDir, 'updates.json'),
  onChange: () => late.office?.markDirty(),
});
updates.load();
// Habblaud World (server/world/): a conta e o personagem neste computador. Ligado por padrÃ£o (server.habblaud.com, ou
// HABBLAUD_WORLD_URL); nada sai do computador antes de a pessoa criar a conta e entrar. HABBLAUD_WORLD=0 esconde tudo
// (rotas 404 e nada na interface); uma HABBLAUD_WORLD_URL recusada deixa o recurso desligado.
const worldStore = new WorldSettingsStore(join(config.dataDir, 'world.json'));
if (config.world.enabled && config.world.url) worldStore.load();
// O social leve do dono (world/social.ts): likes do dia, "enquanto vocÃª estava fora", batidas na porta e bloqueados.
const worldSocial = config.world.enabled ? new OwnerSocial({ session: () => worldStore.get()?.deviceId, onChange: () => late.office?.markDirty() }) : undefined;
const world = config.world.enabled
  ? new WorldService({
      config: config.world,
      terminal: config.terminal,
      store: worldStore,
      client: config.world.url ? new WorldClient({ baseUrl: config.world.url, version: config.version }) : undefined,
      onChange: () => late.office?.markDirty(),
      social: worldSocial,
    })
  : undefined;
const accounts = new AccountsService({
  dirs: config.claudeDirs,
  home: config.home,
  env: process.env,
  usageDir: config.usageDir,
  onChange: () => late.office?.markDirty(),
});
const office = new Office({
  names,
  roomAlias: (path) => roomAliases.get(path),
  roomTitles: config.roomTitles,
  version: config.version,
  // No modo dev o Vite serve o cliente direto do cÃ³digo-fonte: nÃ£o hÃ¡ build para comparar.
  build: config.dev ? undefined : createBuildReader(config.rootDir),
  startedAt,
  accounts: (sessions) => accounts.list(sessions),
  sources: () => late.agents?.sources() ?? [],
  accountName: (id) => accounts.find(id)?.detected.name,
  terminal: config.terminal,
  permissions: () => late.permissions?.snapshot() ?? new Map(),
  messages: config.messages ? () => late.messages?.reachable() ?? new Set() : undefined,
  ptys: () => (late.ptys ? { status: late.ptys.status(), list: late.ptys.list() } : { status: { enabled: false, reason: late.ptyOff ?? tr('desligado') }, list: [] }),
  updates: () => updates.status(),
  world: () => world?.meta() ?? { enabled: false, configured: false, state: 'off' },
});
// Fontes de agentes, uma por ferramenta (sources/source.ts): a do Claude Code e, depois dela, a do Codex (quando hÃ¡
// pastas do Codex; HABBLAUD_CODEX=0 desliga), com o histÃ³rico dela no HistorySet abaixo e as contas registradas por
// ela mesma (accounts.setProviderAccounts). `codex` tambÃ©m recebe os eventos dos hooks do Codex (CodexLive).
// A janela de contexto de cada sessÃ£o vem do tap de statusline (<usageDir>/context/); sem ela, sÃ³ os tokens.
const claude = config.claude ? new ClaudeWatcher({ accounts, office, inDocker: config.inDocker, contextWindows: new ContextWindowReader(config.usageDir) }) : undefined;
const agents = new SourceSet();
if (claude) agents.add(claude);
const codexDirs = config.codex ? discoverCodexDirs(process.env, config.home) : [];
// O turno de cada thread vai ao canal paralelo (criado mais abaixo, sÃ³ com ele ligado), que solta a thread de um TUI
// fechado: lido na hora de cada aviso, pela ligaÃ§Ã£o tardia.
const codex = codexDirs.length
  ? new CodexSource({ accounts, office, dirs: codexDirs, env: process.env, home: config.home, onTurn: (a, t, open) => late.codexAppServer?.setTurnOpen(a, t, open) })
  : undefined;
if (codex) agents.add(codex);
// Fonte do Grok Build (CLI `grok`, sources/grok/): pastas ~/.grok* / GROK_HOME; HABBLAUD_GROK=0 desliga. Sem pasta, nÃ£o entra.
const grokDirs = config.grok ? discoverGrokDirs(process.env, config.home) : [];
const grok = grokDirs.length ? new GrokSource({ accounts, office, dirs: grokDirs, env: process.env, home: config.home }) : undefined;
if (grok) agents.add(grok);
// Fonte do OpenCode (sources/opencode/): desligada por padrÃ£o; liga com HABBLAUD_OPENCODE_URL (ver config.ts).
const opencode = config.opencode ? new OpenCodeSource({ accounts, office, config: config.opencode }) : undefined;
if (opencode) agents.add(opencode);
// Eventos dos hooks do Codex (POST /api/codex/events, mod/habblaud-codex/hook.mjs): vÃ£o para a fonte do Codex ao vivo
// (CodexLive); sem ela (nenhuma pasta do Codex ou HABBLAUD_CODEX=0) a rota responde {ok: false}.
const codexLive: CodexLive | undefined = codex;
// Agentes externos (ferramentas sem suporte prÃ³prio): entram por POST /api/external/events;
// HABBLAUD_EXTERNAL=0 desliga (a rota responde 404).
const external = config.external ? new ExternalSource({ accounts, office, ttlMin: config.externalTtlMin }) : undefined;
if (external) agents.add(external);
// Chave local do hook do Codex (codex/key.ts), sÃ³ com o Codex no escritÃ³rio: a prova das chamadas do hook que nÃ£o vÃªm
// pelo loopback (no Docker, todas). Fora do Docker, ~/.habblaud/codex-hook.key (a pasta do codex-hook.json que o hook lÃª),
// criada se faltar, depois da migraÃ§Ã£o do ~/.codetown lÃ¡ em cima; no Docker, sÃ³ lida do arquivo que o docker:up monta
// (HABBLAUD_CODEX_HOOK_KEY, terminado em codex-hook.key).
function loadCodexHookKey(): Buffer | undefined {
  if (!config.inDocker) return loadHookKey(join(config.home, '.habblaud'), { create: true });
  const file = process.env.HABBLAUD_CODEX_HOOK_KEY?.trim();
  return file && basename(file) === HOOK_KEY_FILE ? loadHookKey(dirname(file)) : undefined;
}
const codexHookKey = codex ? loadCodexHookKey() : undefined;
if (codex && !codexHookKey) {
  log.warn(
    config.inDocker
      ? tr('Codex: sem a chave do hook (HABBLAUD_CODEX_HOOK_KEY); os eventos do hook do Codex vÃ£o ser recusados no container. Rode o npm run docker:up de novo.')
      : tr('Codex: nÃ£o consegui ler nem criar {0} (precisa ter 32 bytes; apague para recriar); as chamadas do hook do Codex sÃ³ valem pelo loopback.', [join(config.home, '.habblaud', HOOK_KEY_FILE)]),
  );
}
late.office = office;
late.agents = agents;
// PÃ¡gina que pode responder pelo escritÃ³rio: Host local na porta local; na remota, sÃ³ com permissions liberado.
const hub = new Hub(office, {
  canAnswer: (req) => (isRemoteRequest(req) ? !!config.remote?.allow.has('permissions') : isLoopbackHost(req.headers.host)),
});
// "Meu dia": amostra o escritÃ³rio a cada segundo e persiste em <dataDir>/stats/ (ver history/daystats.ts).
const stats = new DayStatsService({ dir: join(config.dataDir, 'stats'), snapshot: () => hub.current() });
stats.load();
// O prÃ©dio no Habblaud World (world/uplink.ts): sÃ³ com o servidor do mundo aceito. Conecta sozinho com a conta aprovada, o
// personagem criado, a trava do terminal e sem pausa; o pacote sai sÃ³ da projeÃ§Ã£o (shared/world/projection.ts).
const worldTokens = new BuildingTokens({ stats });
const worldUplink =
  world && config.world.url
    ? new BuildingUplink({
        url: worldSocketUrl(config.world.url),
        version: config.version,
        build: () => {
          const b = readBuildInfo(config.rootDir);
          return { commit: b.commit, dirty: b.dirty };
        },
        locale: () => getLocale() as WorldLocale,
        store: worldStore,
        canAct: () => config.terminal,
        agents: () => office.list(),
        subscribe: (cb) => office.onChange(cb),
        booting: () => office.isBooting(),
        tokens: () => worldTokens.read(),
        lastFile: join(config.dataDir, 'world-last-uplink.json'),
        onGoodbye: (reason) => world.goodbye(reason),
        onLeft: () => world.leftElsewhere(),
        onChange: () => office.markDirty(),
      })
    : undefined;
if (world && worldUplink) world.attachUplink(worldUplink);
// A cena Mundo (world/viewer.ts): a cidade pela mesma conexÃ£o do prÃ©dio, sÃ³ com a cena aberta no navegador.
const worldViewer = worldUplink ? new WorldViewer() : undefined;
if (worldUplink && worldViewer) {
  worldViewer.attach(worldUplink);
  worldUplink.attachCity(worldViewer);
}
if (worldUplink && worldSocial) {
  worldSocial.attach(worldUplink);
  worldUplink.attachOwner(worldSocial);
}
// Terminal: sÃ³ existe com bind local (ver terminalOffReason em config.ts).
// Cada agente com o parser da ferramenta dele (o do Claude Code por padrÃ£o).
const terminals = config.terminal
  ? new TerminalStreams({ office, transcriptPathOf: (id) => agents.transcriptPathOf(id), parserFor: (id) => agents.parserFor(id) })
  : undefined;
// HistÃ³rico do terminal (sessÃµes recentes, abertas ou encerradas, de todas as ferramentas): mesma trava.
const history = config.terminal
  ? new HistorySet([new SessionHistory({ accounts: () => accounts.entries(), openAgentOf: (acc, sid) => openMainAgent(office.list(), acc, sid) })])
  : undefined;
if (history && codex) history.add(new CodexHistory({ accounts: () => accounts.entriesOf('codex'), openAgentOf: (acc, sid) => openMainAgent(office.list(), acc, sid) }));
// Ãltimo estado do agente de cada sessÃ£o: entregas de quem jÃ¡ saiu do escritÃ³rio (sem agentId) mantÃªm nome e avatar.
// shortcut: sÃ³ em memÃ³ria, some ao reiniciar o servidor; persistir se isso incomodar.
const seenAgents = new Map<string, AgentInfo>();
office.onChange(() => {
  for (const a of office.list()) if (a.kind === 'main') seenAgents.set(`${a.account}:${a.sessionId}`, a);
});
// Entregas: o fim de cada pedido, lido dos transcripts do histÃ³rico (mesma trava do terminal). Os arquivos entregues
// sÃ£o lidos aqui (Node, ou pasta de conta montada no Docker) ou pelo auxiliar do host.
const deliveries = history
  ? new DeliveryIndex({
      sessions: () => history.list(),
      resolve: (account, sessionId) => {
        const r = history.resolve(account, sessionId);
        return 'path' in r ? r : undefined;
      },
      isBusy: (id) => {
        const st = office.list().find((a) => a.id === id)?.status;
        return st === 'working' || st === 'waiting' || st === 'shell';
      },
      agentName: (id) => office.list().find((a) => a.id === id)?.name,
      lastSeen: (account, sessionId) => {
        const a = seenAgents.get(`${account}:${sessionId}`);
        return a && { name: a.name, appearance: { seed: a.seed, look: a.look, kind: a.kind, ...(a.parts ? { parts: a.parts } : {}) } };
      },
    })
  : undefined;
const deliveryFiles = deliveries
  ? new FileFetcher({
      direct: !config.inDocker,
      mapHostPath: (p) => {
        for (const e of accounts.entries()) {
          const host = e.detected.configDir.replace(/\/+$/, '');
          if (host && p.startsWith(`${host}/`)) return `${e.dir.replace(/\/+$/, '')}${p.slice(host.length)}`;
        }
        return undefined;
      },
    })
  : undefined;
// Linha do tempo do timelapse: grava cada snapshot novo (com throttle) em <dataDir>/timeline.
const timelineDir = join(config.dataDir, TIMELINE_DIR);
const timeline = config.timeline ? new TimelineRecorder({ dir: timelineDir }) : undefined;
if (timeline) hub.onSnapshot((snap) => timeline.ingest(snap));
// ExplicaÃ§Ã£o em linguagem de leigo dos pedidos (shared/explain.ts) refinada pelo Claude Code local: opt-in com
// HABBLAUD_EXPLICAR=claude (usa o plano de quem roda o Habblaud; sem o `claude`, fica sÃ³ a explicaÃ§Ã£o automÃ¡tica).
const explicar = process.env.HABBLAUD_EXPLICAR?.trim().toLowerCase();
let explainRefiner: ((info: PermissionRequestInfo, plain: PlainExplanation) => Promise<string | undefined>) | undefined;
if (explicar === 'claude') {
  const bin = runnableClaudeBin();
  if (bin) {
    explainRefiner = createClaudeRefiner({ claudeBin: bin });
    log.info(tr('ExplicaÃ§Ã£o dos pedidos refinada pelo Claude Code local (HABBLAUD_EXPLICAR=claude): usa o seu plano, uma chamada curta por pedido.'));
  } else log.warn(tr('HABBLAUD_EXPLICAR=claude, mas o executÃ¡vel "claude" nÃ£o foi encontrado: fica sÃ³ a explicaÃ§Ã£o automÃ¡tica.'));
} else if (explicar && explicar !== '0' && explicar !== 'off' && explicar !== 'false' && explicar !== 'no') {
  log.warn(tr('HABBLAUD_EXPLICAR={0} nÃ£o Ã© reconhecido (sÃ³ "claude"): fica sÃ³ a explicaÃ§Ã£o automÃ¡tica.', [explicar]));
}

// Responder pelo escritÃ³rio (hook PermissionRequest): age sobre as sessÃµes, entÃ£o segue a mesma trava.
const permissions = config.terminal
  ? new PermissionRegistry({
      office,
      viewers: () => hub.localSize,
      answerLater: () => !!config.remote?.allow.has('permissions'),
      // SÃ³ o Claude Code: a busca da resposta dada no terminal lÃª o formato do transcript dele.
      transcriptPathOf: (id) => claude?.transcriptPathOf(id),
      // Pedidos do hook do Codex: a conta pela pasta CODEX_HOME que ele manda.
      codexAccount: (account, codexHome) => codexAccountOf(accounts.entriesOf('codex'), account, codexHome),
      demoDecide: (id, d) => office.decideDemoPermission(id, d),
      demoDetail: (id) => office.demoPermission(id),
      home: () => config.home,
      refine: explainRefiner,
    })
  : undefined;
late.permissions = permissions;
// AprovaÃ§Ã£o do codex no terminal pelo escritÃ³rio (canal paralelo, sources/codex/appserver/service.ts): junta-se ao daemon
// do app-server que o TUI jÃ¡ subiu em cada conta Codex (nunca o inicia). Mesma trava do terminal, fora do Docker e
// HABBLAUD_CODEX_APPSERVER=0 desliga (config.codexAppServer). O binÃ¡rio Ã© procurado aqui, Ã  parte do das mensagens (que sÃ³
// Ã© procurado com elas ligadas).
const codexAppServerBin = codex && config.codexAppServer ? findCodexBin(process.env) : undefined;
const codexAppServer =
  permissions && codex && config.codexAppServer
    ? new CodexAppServerService({
        accounts: () => accounts.entriesOf('codex').map((e) => ({ id: e.id, home: e.detected.configDir })),
        registry: permissions,
        codexBin: codexAppServerBin,
        version: config.version,
      })
    : undefined;
late.codexAppServer = codexAppServer;
permissions?.setParallelSink(codexAppServer);
// Mensagens pelo escritÃ³rio (plugin habblaud-mensagens): entram na sessÃ£o como se vocÃª as tivesse digitado, entÃ£o
// seguem a mesma trava (e HABBLAUD_MENSAGENS=0 desliga sÃ³ elas). Ao Codex vÃ£o por `codex queue` (messages/codex.ts):
// fora do Docker o prÃ³prio servidor roda o comando (HABBLAUD_CODEX_BIN ou `codex` do PATH); no Docker, o auxiliar do
// host (npm run codex:bridge).
const codexBin = config.messages && !config.inDocker ? findCodexBin(process.env) : undefined;
// Terminal interativo e Novo agente: os dois rodam o Claude Code neste computador, entÃ£o pedem a mesma liberaÃ§Ã£o,
// HABBLAUD_PTY=1 (aceita os mesmos valores do HABBLAUD_TERMINAL).
const ptyFlag = process.env.HABBLAUD_PTY?.trim();
const ptyOptIn = isTruthy(ptyFlag);
// Novo agente pelo escritÃ³rio (sessÃ£o do Claude Code em segundo plano, ou a tela do app do Claude preenchida): a
// liberaÃ§Ã£o acima mais a trava das mensagens. No Docker, quem roda Ã© o auxiliar do host (npm run codex:bridge).
const spawnOn = config.messages && ptyOptIn;
const attachments = spawnOn ? new AttachmentStore() : undefined;
const spawnBin = config.inDocker ? undefined : runnableClaudeBin(process.env);
const spawn = spawnOn
  ? new SpawnService(config.inDocker ? { attachments } : { opener: createOpener(), cli: spawnBin ? createCliRunner(spawnBin) : undefined, attachments })
  : undefined;
// Ditado: no Docker quem transcreve Ã© o auxiliar do host; no Node, o servidor, se achar o Whisper local.
const whisper = config.messages && !config.inDocker ? findWhisper() : undefined;
const dictation = config.messages
  ? new DictationService(whisper && !('missing' in whisper) ? { transcriber: createWhisperTranscriber(whisper) } : {})
  : undefined;
// Anexos das mensagens (imagens e arquivos colados ou arrastados na caixa): gravados no computador da sessÃ£o, em
// ~/.habblaud/attachments/, e a mensagem leva os caminhos. No Node o servidor grava; no Docker, o auxiliar do host.
const messageFiles = config.messages && (!config.inDocker || deliveryFiles) ? new AttachmentStore() : undefined;
const messages = config.messages
  ? new MessageRegistry({
      office,
      attachments: messageFiles
        ? {
            store: messageFiles,
            write: config.inDocker
              ? (id, files) => deliveryFiles!.write(id, files)
              : async (id, files) => {
                  const root = attachmentsRoot();
                  pruneAttachments(root);
                  return writeAttachments(root, id, files);
                },
          }
        : undefined,
      demoAgent: (id) => office.demoAgent(id),
      demoDeliver: (id, text) => office.deliverDemoMessage(id, text),
      codex: {
        run: codexBin ? createCodexQueueRunner(codexBin) : undefined,
        homeOf: (account) => accounts.entriesOf('codex').find((e) => e.id === account)?.detected.configDir,
      },
    })
  : undefined;
late.messages = messages;

// Terminal interativo (abrir/assumir sessÃµes e encerrar agentes): opt-in com HABBLAUD_PTY=1, sÃ³ com bind local, fora
// do Docker, com node-pty e o executÃ¡vel do claude no PATH.
const claudeBinSetting = process.env.HABBLAUD_CLAUDE_BIN?.trim();
const claudeBin = claudeBinFrom();
let spawnPty: SpawnPty | null = null;
let ptyScreen: ScreenFactory | undefined;
let ptyOff: string | undefined;
if (!ptyOptIn) ptyOff = ptyFlag ? tr('desligado por HABBLAUD_PTY={0}', [ptyFlag]) : tr('desligado (ligue com HABBLAUD_PTY=1)');
else if (config.inDocker) ptyOff = tr('indisponÃ­vel no Docker (rode com npm start)');
else if (!config.terminal) ptyOff = tr('mesma trava do terminal ({0})', [terminalOffReason(process.env, config.host, config.inDocker)]);
else if (!claudeBin) ptyOff = claudeBinSetting ? tr('HABBLAUD_CLAUDE_BIN nÃ£o encontrado no PATH ({0})', [claudeBinSetting]) : tr('executÃ¡vel "claude" nÃ£o encontrado no PATH (defina HABBLAUD_CLAUDE_BIN)');
else if (!isExecutableFile(claudeBin)) ptyOff = tr('o executÃ¡vel do Claude Code nÃ£o roda: {0} (confira o HABBLAUD_CLAUDE_BIN)', [claudeBin]);
else {
  const loaded = await loadPty();
  spawnPty = loaded.spawn;
  ptyOff = loaded.reason;
  if (spawnPty) {
    const screen = await loadHeadlessScreen();
    ptyScreen = screen.create ?? undefined;
    if (screen.reason) log.warn(tr('Terminal interativo sem a tela completa ({0}): ao reconectar, modos como a colagem entre colchetes podem se perder.', [screen.reason]));
  }
}
const ptys = spawnPty
  ? new PtyManager({
      spawn: spawnPty,
      claudeBin: claudeBin ?? 'claude',
      accounts: () => accounts.entries().map((a) => ({ id: a.id, dir: a.dir, isDefault: isDefaultDir(a.dir, config.home) })),
      agent: (id) => {
        const a = office.get(id);
        return a && { id: a.id, kind: a.kind, account: a.account, sessionId: a.sessionId, cwd: office.roomPath(a.roomId) };
      },
      onChange: () => office.markDirty(),
      createScreen: ptyScreen,
    })
  : undefined;
late.ptys = ptys;
late.ptyOff = ptyOff;

if (config.demo) office.setDemo(true);
// As fontes sÃ­ncronas (a do Claude Code) terminam o boot aqui, antes de o hub comeÃ§ar a transmitir.
void agents.start();
accounts.start();
hub.start();
if (timeline) {
  timeline.start();
  timeline.ingest(hub.current());
}
permissions?.start();
codexAppServer?.start();
messages?.start();
stats.start();
updates.start();
worldUplink?.start();
const ticker = setInterval(() => {
  try {
    office.tick();
  } catch (err) {
    log.warnOnce(`tick:${errMsg(err)}`, tr('Falha no relÃ³gio do escritÃ³rio: {0}', [errMsg(err)]));
  }
}, 250);

const projectSizes = createProjectSizes();
// NotificaÃ§Ãµes push (server/push/): a identidade VAPID vem de HABBLAUD_PUSH_VAPID_PRIVATE ou de
// <dataDir>/push-vapid.json, gerado na primeira vez a 600. HABBLAUD_PUSH=0 devolve undefined: nenhuma rota
// /api/push/* existe e a pÃ¡gina nÃ£o mostra a seÃ§Ã£o.
const push = createPushService({ dataDir: config.dataDir, env: process.env, log: (msg) => log.info(msg) });
if (push) {
  // Ãnico tipo do Habblaud: alguÃ©m precisa de vocÃª. ExtensÃµes registram os seus com push.registerType.
  push.registerType({ id: NEEDS_YOU, label: tr('AlguÃ©m precisa de vocÃª'), enabled: true, ttlS: 600, urgency: 'high' });
  // Os avisos sÃ³ saem do escritÃ³rio pelo commit() que o Hub drena, entÃ£o Ã© no Hub que se escuta (http/sse.ts). O
  // texto do aviso NÃO atravessa: push/notices.ts monta a notificaÃ§Ã£o a partir do nome do agente e de mais nada.
  hub.onNotice((n) => {
    const text = noticePush(n, (id) => office.get(id)?.name);
    // `.catch()` obrigatÃ³rio: em Node 22 uma promessa rejeitada sem tratamento mata o processo, e um aviso de nÃ­vel
    // `alert` chega a cada agente que pede resposta.
    if (text) push.notify(NEEDS_YOU, text).catch((err) => log.warn(tr('Falha ao enviar notificaÃ§Ã£o: {0}', [errMsg(err)])));
  });
}

const api = createApiHandler({
  renameRoom: (id, name) => {
    const path = office.roomPath(id);
    if (!path) return undefined;
    roomAliases.set(path, name);
    office.refreshRoomNames();
    return office.roomName(id);
  },
  office,
  hub,
  accounts,
  sources: () => agents.sources(),
  version: config.version,
  inDocker: config.inDocker,
  terminal: config.terminal,
  terminals,
  sessions: history,
  timeline: createTimelineHandler({ dir: timelineDir, recording: !!timeline }),
  permissions: permissions ? createPermissionRoutes(permissions) : undefined,
  messages: messages ? createMessageRoutes(messages, deliveryFiles ? (root) => deliveryFiles.list(root) : undefined, messageFiles) : undefined,
  pty: ptys ? createPtyRoutes(ptys) : undefined,
  spawn,
  attachments,
  dictation,
  deliveries,
  files: deliveryFiles,
  spawnFolders: async () => {
    const snap = hub.current();
    const last = new Map<string, number>();
    for (const a of snap.agents) last.set(a.roomId, Math.max(last.get(a.roomId) ?? 0, a.lastEventAt ?? 0));
    const rooms = snap.rooms.filter((r) => !isDemoId(r.id)).map((r) => ({ path: r.path, lastAt: last.get(r.id) ?? 0 }));
    return recentFolders(history ? await history.list().catch(() => []) : [], rooms);
  },
  codexLive,
  projects: () => {
    const snap = hub.current();
    return projectSizes(groupProjects({ rooms: snap.rooms.filter((r) => !isDemoId(r.id)), agents: [] }).map((g) => g.root));
  },
  externalLive: external,
  codexHookKey,
  stats,
  updates,
  remote: config.remote ? { is: isRemoteRequest, allows: (f) => config.remote!.allow.has(f) } : undefined,
  push: push ? createPushRoutes(push) : undefined,
  world: world ? createWorldRoutes(world, worldViewer, worldSocial) : undefined,
});

const server = http.createServer();
let closeVite: (() => Promise<void>) | undefined;

function parseUrl(req: http.IncomingMessage): URL {
  try {
    return new URL(req.url ?? '/', 'http://localhost');
  } catch {
    return new URL('/', 'http://localhost');
  }
}

/** Quem atende o que nÃ£o Ã© /api: o Vite (dev) ou os arquivos de dist/client (produÃ§Ã£o). */
let fallback: (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => void;
if (config.dev) {
  // Import dinÃ¢mico: o bundle de produÃ§Ã£o nunca carrega o Vite.
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: join(config.rootDir, 'vite.config.ts'),
    server: { middlewareMode: true, ws: { server } },
    appType: 'spa',
  });
  closeVite = () => vite.close();
  fallback = (req, res) => vite.middlewares(req, res);
} else {
  const serveStatic = createStaticHandler(join(config.rootDir, 'dist', 'client'));
  fallback = (req, res, url) => serveStatic(req, res, url.pathname);
}

// Marca customizada (<pasta de dados>/brand/) vem antes do cliente padrÃ£o, no dev, na produÃ§Ã£o e na porta remota.
const brand = createBrandHandler(config.dataDir);

// Host/Origin/Content-Type: barra DNS rebinding e CSRF antes de qualquer rota (inclusive o Vite).
const guard = createRequestGuard({ allowedHosts: config.allowedHosts, looseLoopbackOrigin: config.dev });

server.on('request', (req, res) => {
  const url = parseUrl(req);
  try {
    if (guard(req, res)) return;
    if (!api(req, res, url) && !brand(req, res, url.pathname)) fallback(req, res, url);
  } catch (err) {
    log.warn(tr('Erro ao responder {0} {1}: {2}', [req.method, url.pathname, errMsg(err)]));
    if (!res.headersSent) sendJson(res, 500, { error: tr('erro interno') });
    else res.destroy();
  }
});

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') log.error(tr('A porta {0} jÃ¡ estÃ¡ em uso (defina HABBLAUD_PORT para usar outra).', [config.port]));
  else log.error(tr('Erro no servidor HTTP: {0}', [errMsg(err)]));
  process.exit(1);
});

/**
 * Porta remota (celular na rede local): o mesmo app, mas toda requisiÃ§Ã£o passa pelo login (http/remote.ts) antes da
 * API. A porta principal segue sÃ³ local; quem separa as duas Ã© a porta em que a conexÃ£o chegou.
 */
let remoteListener: RemoteListener | undefined;
if (config.remote) {
  const remote = config.remote;
  const gate = createRemoteGate({
    config: remote,
    sessions: new RemoteSessions(loadSecret(join(config.dataDir, 'remote-secret')), remote, Date.now, join(config.dataDir, 'remote-revoked.json')),
    secure: !!remote.tls,
    trustProxy: remote.trustProxy,
    caFile: remote.tls?.caFile,
  });
  remoteListener = startRemoteListener(
    remote,
    (req, res) => {
      const url = parseUrl(req);
      try {
        if (guard(req, res)) return;
        if (gate(req, res, url)) return;
        if (!api(req, res, url) && !brand(req, res, url.pathname)) fallback(req, res, url);
      } catch (err) {
        log.warn(tr('Erro ao responder (remoto) {0} {1}: {2}', [req.method, url.pathname, errMsg(err)]));
        if (!res.headersSent) sendJson(res, 500, { error: tr('erro interno') });
        else res.destroy();
      }
    },
    log,
    config.allowedHosts,
  );
  remoteListener.server.once('listening', () => {
    const allow = [...remote.allow].join(', ') || tr('sÃ³ ver');
    const where = config.inDocker ? tr('publicada pelo HABBLAUD_REMOTE_BIND') : remote.host;
    const scheme = remote.tls ? 'HTTPS' : tr('HTTP SEM criptografia (HABBLAUD_REMOTE_INSECURE_HTTP)');
    log.info(tr('   Acesso remoto: ligado na porta {0} ({1}), {2}, com login; libera: {3}.', [remote.port, where, scheme, allow]));
    if (remote.trustProxy.size) log.info(tr('   Acesso remoto: confia em {0} como proxy (X-Forwarded-For e X-Forwarded-Proto).', [[...remote.trustProxy].join(', ')]));
    for (const bad of remote.trustProxyInvalid) log.warn(tr('   Acesso remoto: HABBLAUD_REMOTE_TRUST_PROXY ignorou "{0}" (nÃ£o Ã© um endereÃ§o IP).', [bad]));
    if (remote.allow.has('spawn') && !spawn) log.warn(tr('   Acesso remoto: "spawn" liberado, mas o Novo agente estÃ¡ desligado (ligue com HABBLAUD_PTY=1).'));
  });
} else if (config.remoteWarning) {
  log.warn(`   ${config.remoteWarning}.`);
}

server.listen(config.port, config.host, () => {
  const host = config.host === '0.0.0.0' || config.host === '::' ? 'localhost' : config.host;
  const url = `http://${host}:${config.port}`;
  const displayUrl = process.stdout.isTTY ? `\u001b]8;;${url}\u001b\\${url}\u001b]8;;\u001b\\` : url;
  const startup = tr('ð¢ Habblaud {0}{1}{2} em http://{3}:{4}', [config.version, config.dev ? ' (dev)' : '', config.inDocker ? ' (docker)' : '', host, config.port]);
  log.info(process.stdout.isTTY ? `\u001b[1;33m${startup.replace(url, displayUrl)}\u001b[0m` : startup);
  const list = accounts.entries();
  if (!list.length) log.warn(tr('Nenhuma pasta do Claude Code encontrada (defina HABBLAUD_CLAUDE_DIRS).'));
  for (const dir of codexDirsRefused(process.env, config.home)) {
    log.warn(tr('{0} Ã© uma pasta do Codex, nÃ£o do Claude Code: fica fora das contas do Claude Code.', [dir]));
  }
  for (const a of list) {
    const src = agents.sources().find((s) => s.label === a.id);
    const usage = accounts.usageView(a.id).status;
    log.info(tr('   Conta {0} ({1}): {2} sessÃ£o(Ãµes) aberta(s) Â· uso: {3} Â· {4}', [a.detected.short, a.id, src?.sessions ?? 0, usage, a.dir]));
  }
  if (codex) {
    const codexAccounts = codex.accountEntries();
    const open = codex.sources().reduce((n, s) => n + s.sessions, 0);
    log.info(tr('   Codex: {0} conta(s), {1} sessÃ£o(Ãµes) aberta(s).', [codexAccounts.length, open]));
    for (const a of codexAccounts) {
      log.info(tr('   Conta {0} do Codex ({1}): uso: {2} Â· {3}', [a.detected.short, a.id, accounts.usageView(a.id).status, a.detected.configDir]));
    }
    // Sem o binÃ¡rio, o prÃ³prio serviÃ§o jÃ¡ avisou no start().
    if (!codexAppServer) log.info(tr('   AprovaÃ§Ã£o do codex no terminal pelo escritÃ³rio: desligada ({0}).', [codexAppServerOffReason(process.env, config.host, config.inDocker)]));
    else if (codexAppServerBin) log.info(tr('   AprovaÃ§Ã£o do codex no terminal pelo escritÃ³rio: pelo daemon do app-server, quando o codex o deixar no ar ({0}).', [codexAppServerBin]));
  } else {
    log.info(tr('   Codex: {0}.', [config.codex ? tr('nenhuma pasta do Codex encontrada (defina HABBLAUD_CODEX_DIRS)') : tr('desligado (HABBLAUD_CODEX=0)')]));
  }
  if (grok) {
    const open = grok.sources().reduce((n, s) => n + s.sessions, 0);
    log.info(tr('   Grok Build: {0} conta(s), {1} sessÃ£o(Ãµes) aberta(s).', [grokDirs.length, open]));
  } else {
    log.info(tr('   Grok Build: {0}.', [config.grok ? tr('nenhuma pasta do Grok Build encontrada (defina HABBLAUD_GROK_DIRS)') : tr('desligado (HABBLAUD_GROK=0)')]));
  }
  const oc = config.opencode;
  if (oc) log.info(tr('   OpenCode: ligado em {0} ({1}).', [oc.url, oc.password ? tr('com senha') : tr('sem senha')]));
  else if (config.opencodeWarning) log.warn(`   ${config.opencodeWarning}`);
  log.info(tr('   Agentes externos: {0}.', [external ? tr('aceitos em POST /api/external/events (scripts/agent-event.mjs)') : tr('desligados (HABBLAUD_EXTERNAL=0)')]));
  if (office.isDemo()) log.info(tr('   Modo demonstraÃ§Ã£o ligado (agentes simulados misturados aos reais).'));
  if (config.terminal) log.info(tr('   Terminal: ligado (acesso sÃ³ local).'));
  else log.info(tr('   Terminal: desligado ({0}).', [terminalOffReason(process.env, config.host, config.inDocker)]));
  log.info(ptys ? tr('   Terminal interativo: ligado ({0}).', [claudeBin]) : tr('   Terminal interativo: {0}.', [ptyOff ?? tr('desligado')]));
  log.info(
    !spawn
      ? tr('   Novo agente: desligado ({0}).', [!ptyOptIn ? tr('ligue com HABBLAUD_PTY=1') : tr('mesma trava das mensagens')])
      : config.inDocker
        ? tr('   Novo agente: ligado, pelo auxiliar do host (deixe npm run codex:bridge rodando no computador).')
        : spawnBin
          ? tr('   Novo agente: ligado ({0} --bg; pasta ainda nÃ£o confiÃ¡vel abre no app do Claude).', [spawnBin])
          : tr('   Novo agente: ligado, sÃ³ pelo app do Claude (claude nÃ£o encontrado no PATH).'),
  );
  log.info(timeline ? tr('   Linha do tempo (timelapse): gravando em {0}.', [timelineDir]) : tr('   Linha do tempo (timelapse): gravaÃ§Ã£o desligada (HABBLAUD_TIMELINE).'));
  log.info(tr('   Responder pelo escritÃ³rio: {0}.', [config.terminal ? tr('ligado (precisa do mod: npm run mod:install; ou do hook antigo: npm run hooks:install)') : tr('desligado (mesma trava do terminal)')]));
  log.info(
    config.messages
      ? tr('   Mensagens pelo escritÃ³rio: ligadas (precisa do plugin habblaud-mensagens: npm run mod:install).')
      : tr('   Mensagens pelo escritÃ³rio: desligadas ({0}).', [messagesOffReason(process.env, config.host, config.inDocker)]),
  );
  if (config.messages) {
    log.info(
      codexBin
        ? tr('   Mensagens ao Codex: pelo codex queue ({0}).', [codexBin])
        : config.inDocker
          ? tr('   Mensagens ao Codex: pelo auxiliar do host (deixe npm run codex:bridge rodando no Mac).')
          : tr('   Mensagens ao Codex: sem o binÃ¡rio do Codex (codex no PATH ou HABBLAUD_CODEX_BIN); o auxiliar npm run codex:bridge tambÃ©m serve.'),
    );
  }
  if (config.world.warning) log.warn(`   ${config.world.warning}.`);
  log.info(
    !world
      ? tr('   Habblaud World: escondido (HABBLAUD_WORLD=0).')
      : !config.world.url
        ? tr('   Habblaud World: desligado (HABBLAUD_WORLD_URL recusada).')
        : tr('   Habblaud World: {0}, conta neste computador: {1}{2}.', [
            config.world.defaultUrl ? tr('{0} (padrÃ£o)', [config.world.url]) : config.world.url,
            world.state(),
            config.terminal ? '' : tr(' (sÃ³ leitura: a trava do terminal estÃ¡ desligada)'),
          ]),
  );
  log.info(
    updates.enabled
      ? tr('   VersÃ£o nova: verificando as releases de github.com/{0} a cada 6 h.', [config.repo])
      : tr('   VersÃ£o nova: verificaÃ§Ã£o desligada ({0}).', [config.repo ? 'HABBLAUD_UPDATE_CHECK' : tr('package.json sem repositÃ³rio no GitHub')]),
  );
  if (process.env.HABBLAUD_QUIT_KEY === '1' && process.stdin.isTTY && process.stdout.isTTY && process.stdin.setRawMode) {
    log.info(process.stdout.isTTY ? `\u001b[1;33m${tr('Pressione Q neste terminal para sair.')}\u001b[0m` : tr('Pressione Q neste terminal para sair.'));
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (key: string) => {
      if (key.toLowerCase() === 'q' || key === '\u0003') shutdown(key === '\u0003' ? 'SIGINT' : 'Q');
    });
  }
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  if (process.stdin.isTTY && process.stdin.setRawMode) process.stdin.setRawMode(false);
  log.info(tr('Encerrando ({0})â¦', [signal]));
  clearInterval(ticker);
  stats.stop();
  agents.stop();
  accounts.stop();
  hub.stop();
  terminals?.stop();
  timeline?.stop();
  codexAppServer?.stop();
  permissions?.stop();
  messages?.stop();
  ptys?.stopAll();
  updates.stop();
  worldViewer?.stop();
  worldUplink?.stop();
  world?.stop();
  names.flush();
  void closeVite?.();
  remoteListener?.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1_500).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
// Ctrl+Break no console do Windows (no macOS e no Linux o Node sÃ³ ignora o registro).
process.on('SIGBREAK', () => shutdown('SIGBREAK'));
