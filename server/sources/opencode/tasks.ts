// Escritório de Agentes: mandar tarefa a um funcionário do time pelo escritório (POST /api/tarefa).
// Cada funcionário tem prompt e permissões próprios em opencode.json; a fonte é só o OpenCode.
// Travas anti-cota: só sob demanda, um pedido por vez por funcionário e limite diário.
import { funcionarioPorId } from '../../../shared/equipe';

export const TASK_TEXT_MAX = 8_000;
export const TASK_FOLDER_MAX = 1_024;
export const DEFAULT_DAILY_LIMIT = 40;

export interface OpenCodeTaskInput {
  folder?: unknown;
  text?: unknown;
  employeeId?: unknown;
}

export type OpenCodeTaskResult =
  | { ok: true; sessionId: string; employeeId?: string }
  | { ok: false; status: number; error: string };

export interface OpenCodeTasks {
  submit(input: OpenCodeTaskInput): Promise<OpenCodeTaskResult>;
}

/** Contadores em memória: um por dia, e quem está ocupado agora. */
let countedDay = '';
let usedToday = 0;
const inFlight = new Set<string>();

export function createOpenCodeTasks(opts: { url: string; password?: string; dailyLimit?: number; now?: () => number }): OpenCodeTasks {
  const dailyLimit = opts.dailyLimit ?? DEFAULT_DAILY_LIMIT;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (opts.password) headers.Authorization = `Basic ${Buffer.from(`opencode:${opts.password}`).toString('base64')}`;

  async function post(path: string, body: unknown): Promise<Response> {
    return fetch(new URL(path, opts.url), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  }

  return {
    async submit(input) {
      const folder = typeof input.folder === 'string' ? input.folder.trim() : '';
      const text = typeof input.text === 'string' ? input.text.trim() : '';
      if (!text) return { ok: false, status: 400, error: 'Escreva o pedido antes de enviar.' };
      if (text.length > TASK_TEXT_MAX) return { ok: false, status: 400, error: 'Pedido grande demais.' };
      if (folder.length > TASK_FOLDER_MAX) return { ok: false, status: 400, error: 'Pasta inválida.' };
      const employee = input.employeeId === undefined || input.employeeId === '' ? undefined : funcionarioPorId(input.employeeId);
      if (input.employeeId !== undefined && input.employeeId !== '' && !employee) {
        return { ok: false, status: 400, error: 'Funcionário desconhecido.' };
      }
      const key = employee?.id ?? 'livre';
      if (inFlight.has(key)) return { ok: false, status: 429, error: 'Este funcionário já está ocupado com outro pedido.' };
      const today = new Date(opts.now ? opts.now() : Date.now()).toISOString().slice(0, 10);
      if (countedDay !== today) { countedDay = today; usedToday = 0; }
      if (usedToday >= dailyLimit) return { ok: false, status: 429, error: `Limite diário de ${dailyLimit} tarefas atingido. Amanhã volta.` };

      inFlight.add(key);
      try {
        const created = await post('/api/session', {
          location: { directory: folder || process.cwd() },
          ...(employee ? { agent: employee.id, title: `${employee.nome} · ${employee.cargo}` } : {}),
        });
        if (!created.ok) {
          await created.body?.cancel().catch(() => undefined);
          return {
            ok: false,
            status: created.status === 401 ? 401 : 502,
            error: created.status === 401 ? 'A senha do OpenCode não confere.' : 'Não foi possível abrir uma sessão no OpenCode.',
          };
        }
        const createdBody = (await created.json()) as { data?: { id?: unknown } };
        const sessionId = createdBody.data?.id;
        if (typeof sessionId !== 'string' || !sessionId) {
          return { ok: false, status: 502, error: 'O OpenCode não devolveu o id da sessão.' };
        }
        const sent = await post(`/api/session/${encodeURIComponent(sessionId)}/prompt`, {
          prompt: { text },
          delivery: 'steer',
        });
        await sent.body?.cancel().catch(() => undefined);
        if (!sent.ok) {
          return {
            ok: false,
            status: sent.status === 401 ? 401 : 502,
            error: sent.status === 401 ? 'A senha do OpenCode não confere.' : 'Não foi possível enviar o pedido ao OpenCode.',
          };
        }
        usedToday += 1;
        return { ok: true, sessionId, ...(employee ? { employeeId: employee.id } : {}) };
      } catch {
        return { ok: false, status: 502, error: 'Não foi possível falar com o OpenCode (ele está ligado?)' };
      } finally {
        inFlight.delete(key);
      }
    },
  };
}
