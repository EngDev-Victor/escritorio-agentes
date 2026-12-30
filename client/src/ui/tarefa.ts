// Pedir tarefa ao OpenCode pelo próprio escritório (POST /api/tarefa).
// A sessão nova aparece na sala da pasta escolhida e começa a trabalhar no pedido.
import type { UiContext } from './context';
import { h, iconButton, setText } from './dom';
import { ICONS } from './icons';
import { shortPath, spawnFolders } from './spawn';

const TEXT_MAX = 8_000;

export class TarefaPanel {
  readonly el: HTMLElement;
  private anchor?: HTMLElement;
  private busy = false;
  private folders: string[] = [];
  private readonly list: HTMLElement;
  private readonly pathInput: HTMLInputElement;
  private readonly prompt: HTMLTextAreaElement;
  private readonly submitBtn: HTMLButtonElement;
  private readonly status: HTMLElement;

  constructor(private readonly ctx: UiContext) {
    this.list = h('div', { class: 'ui-spawn__folders', role: 'radiogroup', attrs: { 'aria-label': 'Projetos' } });
    this.pathInput = h('input', {
      class: 'ui-rename__input ui-spawn__path',
      type: 'text',
      attrs: { id: 'ui-tarefa-folder', placeholder: 'C:\\Users\\voce\\projeto', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Pasta do projeto' },
    });
    this.prompt = h('textarea', {
      class: 'ui-rename__input ui-spawn__prompt',
      attrs: { id: 'ui-tarefa-prompt', rows: 5, maxlength: TEXT_MAX, placeholder: 'O que o agente deve fazer?' },
    });
    this.submitBtn = h('button', { class: 'ui-btn ui-perm__btn ui-perm__btn--allow ui-spawn__go', type: 'button', on: { click: () => void this.submit() } }, 'Enviar tarefa');
    this.status = h('p', { class: 'ui-rename__hint ui-spawn__status', attrs: { role: 'status', 'aria-live': 'polite' } });
    const close = iconButton(ICONS.close, 'Fechar', () => this.hide(), 'ui-icon-btn--sm');
    this.el = h(
      'div',
      { class: 'ui-popover ui-spawn', role: 'dialog', tabIndex: -1, attrs: { 'aria-label': 'Pedir tarefa', id: 'ui-tarefa', popover: 'auto' } },
      h('div', { class: 'ui-popover__head' }, h('h2', { text: 'Pedir tarefa ao OpenCode' }), close),
      h(
        'div',
        { class: 'ui-set-group ui-spawn__body' },
        h('p', { class: 'ui-spawn__label', text: 'Projeto' }),
        this.list,
        this.pathInput,
        h('label', { class: 'ui-spawn__label', attrs: { for: 'ui-tarefa-prompt' }, text: 'Pedido' }),
        this.prompt,
        h('p', { class: 'ui-rename__hint', text: 'Uma pessoa nova aparece na sala da pasta escolhida e começa a trabalhar no pedido.' }),
        this.submitBtn,
        this.status,
      ),
    );
    this.el.addEventListener('toggle', () => this.anchor?.setAttribute('aria-expanded', String(this.isOpen)));
    for (const field of [this.pathInput, this.prompt] as HTMLElement[]) {
      field.addEventListener('keydown', (e: KeyboardEvent) => {
        e.stopPropagation();
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void this.submit();
        }
      });
      field.addEventListener('keyup', (e) => e.stopPropagation());
    }
  }

  get isOpen(): boolean {
    try {
      return this.el.matches(':popover-open');
    } catch {
      return this.el.classList.contains('is-open');
    }
  }

  toggle(anchor: HTMLElement): void {
    this.anchor = anchor;
    if (this.isOpen) return this.hide();
    this.folders = spawnFolders(this.ctx.store.snapshot);
    this.renderFolders();
    const r = anchor.getBoundingClientRect();
    this.el.style.top = `${Math.round(r.bottom + 8)}px`;
    this.el.style.right = `${Math.max(8, Math.round(innerWidth - r.right - 4))}px`;
    if (typeof this.el.showPopover === 'function') this.el.showPopover();
    else this.el.classList.add('is-open');
    anchor.setAttribute('aria-expanded', 'true');
    if (!matchMedia('(pointer: coarse)').matches) this.prompt.focus();
  }

  hide(): void {
    if (typeof this.el.hidePopover === 'function' && this.isOpen) this.el.hidePopover();
    else this.el.classList.remove('is-open');
    this.anchor?.setAttribute('aria-expanded', 'false');
  }

  private renderFolders(): void {
    this.list.replaceChildren();
    for (const path of this.folders.slice(0, 6)) {
      const name = path.split(/[\\/]/).pop() || path;
      this.list.append(
        h(
          'button',
          { class: 'ui-spawn__folder', type: 'button', on: { click: () => { this.pathInput.value = path; this.renderFolders(); } } },
          h('span', { class: 'ui-spawn__folder-name', text: name }),
          h('span', { class: 'ui-spawn__folder-path', text: shortPath(path) }),
        ),
      );
    }
  }

  private async submit(): Promise<void> {
    if (this.busy) return;
    const text = this.prompt.value.trim();
    if (!text) {
      setText(this.status, 'Escreva o pedido primeiro.');
      return;
    }
    const folder = this.pathInput.value.trim();
    this.busy = true;
    this.submitBtn.disabled = true;
    setText(this.status, 'Enviando...');
    try {
      const res = await fetch('/api/tarefa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ folder, text }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Não foi possível enviar.');
      this.prompt.value = '';
      this.hide();
      this.ctx.announce('Tarefa enviada ao OpenCode.');
    } catch (err) {
      setText(this.status, err instanceof Error ? err.message : 'Não foi possível enviar.');
    } finally {
      this.busy = false;
      this.submitBtn.disabled = false;
    }
  }
}
