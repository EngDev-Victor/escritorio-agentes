// Envio de tarefas ao OpenCode: cria a sessão do funcionário na pasta e manda o pedido, com a senha da fonte.
import { describe, expect, it, vi } from 'vitest';
import { createOpenCodeTasks } from './tasks';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('createOpenCodeTasks', () => {
  it('abre sessão do funcionário na pasta e envia o pedido com a senha', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init: init ?? {} });
      if (url.endsWith('/api/session')) return json({ data: { id: 's1' } });
      if (url.endsWith('/api/session/s1/prompt')) return json({ data: {} });
      return json({ error: 'nao encontrado' }, 404);
    }) as unknown as typeof fetch);
    try {
      const tasks = createOpenCodeTasks({ url: 'http://127.0.0.1:4096', password: 'segredo' });
      expect(await tasks.submit({ folder: 'C:\\projeto', text: 'Fazer teste', employeeId: 'lucas-telas' })).toEqual({
        ok: true, sessionId: 's1', employeeId: 'lucas-telas',
      });
      expect(calls.length).toBe(2);
      expect(calls[0].init.method).toBe('POST');
      expect(JSON.parse(String(calls[0].init.body))).toEqual({
        location: { directory: 'C:\\projeto' }, agent: 'lucas-telas', title: 'Lucas · Programador de Telas',
      });
      expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Basic ' + Buffer.from('opencode:segredo').toString('base64'));
      expect(JSON.parse(String(calls[1].init.body))).toEqual({ prompt: { text: 'Fazer teste' }, delivery: 'steer' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('recusa pedido vazio ou funcionário desconhecido sem falar com o OpenCode', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const tasks = createOpenCodeTasks({ url: 'http://127.0.0.1:4096' });
      expect(await tasks.submit({ text: '  ' })).toMatchObject({ ok: false, status: 400 });
      expect(await tasks.submit({ text: 'Oi', employeeId: 'nao-existe' })).toMatchObject({ ok: false, status: 400 });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('respeita o limite diário de tarefas', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const r = await createOpenCodeTasks({ url: 'http://127.0.0.1:4096', dailyLimit: 0 }).submit({ text: 'Oi' });
      expect(r).toMatchObject({ ok: false, status: 429 });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('avisa quando a senha não confere (401)', async () => {
    vi.stubGlobal('fetch', (async () => json({ error: 'unauthorized' }, 401)) as unknown as typeof fetch);
    try {
      const r = await createOpenCodeTasks({ url: 'http://127.0.0.1:4096', password: 'errada' }).submit({ text: 'Oi' });
      expect(r).toMatchObject({ ok: false, status: 401 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
