// Escritório de Agentes: mandar tarefas ao OpenCode pelo próprio escritório (POST /api/tarefa).
// Usa a mesma origem e senha da fonte de leitura; nunca toca em Claude nem Codex.
export const TASK_TEXT_MAX = 8_000;
export const TASK_FOLDER_MAX = 1_024;

export interface OpenCodeTaskInput {
  folder?: unknown;
  text?: unknown;
}

export type OpenCodeTaskResult =
  | { ok: true; sessionId: string }
  | { ok: false; status: number; error: string };

export interface OpenCodeTasks {
  submit(input: OpenCodeTaskInput): Promise<OpenCodeTaskResult>;
}

export function createOpenCodeTasks(opts: { url: string; password?: string }): OpenCodeTasks {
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
      try {
        const created = await post('/api/session', { location: { directory: folder || process.cwd() } });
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
        return { ok: true, sessionId };
      } catch {
        return { ok: false, status: 502, error: 'Não foi possível falar com o OpenCode (ele está ligado?)' };
      }
    },
  };
}
