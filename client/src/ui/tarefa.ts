// Mandar tarefa a um funcionário do time pelo próprio escritório (POST /api/tarefa).
// Cada funcionário tem prompt e permissões próprios em opencode.json; a fonte é só o OpenCode.
import { EQUIPE, DEPARTAMENTOS } from '../../../shared/equipe';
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
  private readonly employee: HTMLSelectElement;
  private readonly roleHint: HTMLElement;
  private readonly pathInput: HTMLInputElement;
  private readonly prompt: HTMLTextAreaElement;
  private readonly submitBtn: HTMLButtonElement;
  private readonly status: HTMLElement;

  constructor(private readonly ctx: UiContext) {
    this.list = h('div', { class: 'ui-spawn__folders', role: 'radiogroup', attrs: { 'aria-label': 'Projetos' } });
    this.employee = h('select', {
      class: 'ui-rename__input ui-tarefa__employee',
      attrs: { id: 'ui-tarefa-employee', 'aria-label': 'Funcionário' },
    });
    for (const sala of DEPARTAMENTOS) {
      const group = h('optgroup', { attrs: { label: sala } });
      for (const f of EQUIPE.filter((x) => x.sala === sala)) {
        group.append(h('option', { attrs: { value: f.id }, text: `${f.nome} — ${f.cargo}` }));
      }
      this.employee.append(group);
    }
    this.employee.addEventListener('change', () => this.renderRole());
    this.roleHint = h('p', { class: 'ui-rename__hint ui-tarefa__role', attrs: { role: 'status', 'aria-live': 'polite' } });
    this.pathInput = h('input', {
      class: 'ui-rename__input ui-spawn__path',
      type: 'text',
      attrs: { id: 'ui-tarefa-folder', placeholder: 'C:\\Users\\voce\\projeto', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Pasta do projeto' },
    });
    this.prompt = h('textarea', {
      class: 'ui-rename__input ui-spawn__prompt',
      attrs: { id: 'ui-tarefa-prompt', rows: 5, maxlength: TEXT_MAX, placeholder: 'O que esse funcionário deve fazer?' },
    });
    this.submitBtn = h('button', { class: 'ui-btn ui-perm__btn ui-perm__btn--allow ui-spawn__go', type: 'button', on: { click: () => void this.submit() } }, 'Enviar para o funcionário');
    this.status = h('p', { class: 'ui-rename__hint ui-spawn__status', attrs: { role: 'status', 'aria-live': 'polite' } });
    const close = iconButton(ICONS.close, 'Fechar', () => this.hide(), 'ui-icon-btn--sm');
    this.el = h(
      'div',
      { class: 'ui-popover ui-spawn', role: 'dialog', tabIndex: -1, attrs: { 'aria-label': 'Mandar para o time', id: 'ui-tarefa', popover: 'auto' } },
      h('div', { class: 'ui-popover__head' }, h('h2', { text: 'Mandar para o time' }), close),
      h(
        'div',
        { class: 'ui-set-group ui-spawn__body' },
        h('label', { class: 'ui-spawn__label', attrs: { for: 'ui-tarefa-employee' }, text: 'Funcionário' }),
        this.employee,
        this.roleHint,
        h('p', { class: 'ui-spawn__label', text: 'Projeto' }),
        this.list,
        this.pathInput,
        h('label', { class: 'ui-spawn__label', attrs: { for: 'ui-tarefa-prompt' }, text: 'Pedido' }),
        this.prompt,
        h('p', { class: 'ui-rename__hint', text: 'A pessoa escolhida entra na sala da pasta e começa o pedido no OpenCode, com o prompt do cargo dela.' }),
        this.submitBtn,
        this.status,
      ),
    );
    this.el.addEventListener('toggle', () => this.anchor?.setAttribute('aria-expanded', String(this.isOpen)));
    for (const field of [this.employee, this.pathInput, this.prompt] as HTMLElement[]) {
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
    this.renderRole();
    const r = anchor.getBoundingClientRect();
    this.el.style.top = `${Math.round(r.bottom + 8)}px`;
    this.el.style.right = `${Math.max(8, Math.round(innerWidth - r.right - 4))}px`;
    if (typeof this.el.showPopover === 'function') this.el.showPopover();
    else this.el.classList.add('is-open');
    anchor.setAttribute('aria-expanded', 'true');
    if (!matchMedia('(pointer: coarse)').matches) this.employee.focus();
  }

  hide(): void {
    if (typeof this.el.hidePopover === 'function' && this.isOpen) this.el.hidePopover();
    else this.el.classList.remove('is-open');
    this.anchor?.setAttribute('aria-expanded', 'false');
  }

  private renderRole(): void {
    const f = EQUIPE.find((x) => x.id === this.employee.value);
    setText(this.roleHint, f ? `${f.nome} (${f.cargo}, ${f.sala}): ${f.descricao}` : '');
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
    const employeeId = this.employee.value;
    const who = EQUIPE.find((f) => f.id === employeeId);
    this.busy = true;
    this.submitBtn.disabled = true;
    setText(this.status, 'Enviando...');
    try {
      const res = await fetch('/api/tarefa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ folder, text, employeeId }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Não foi possível enviar.');
      this.prompt.value = '';
      this.hide();
      this.ctx.announce(`Tarefa enviada a ${who ? who.nome : 'um funcionário do time'}.`);
    } catch (err) {
      setText(this.status, err instanceof Error ? err.message : 'Não foi possível enviar.');
    } finally {
      this.busy = false;
      this.submitBtn.disabled = false;
    }
  }
}
