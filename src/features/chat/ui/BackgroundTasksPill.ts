import { Notice, setIcon } from 'obsidian';

import type {
  BackgroundTaskKind,
  BackgroundTaskView,
  BackgroundWorkSnapshot,
  ScheduledWakeupView,
} from '../../../core/execution';

const KIND_ICON: Record<BackgroundTaskKind, string> = {
  agent: 'bot',
  shell: 'terminal',
  monitor: 'eye',
  workflow: 'git-fork',
  mcp: 'plug',
  other: 'circle',
};

const TICK_MS = 1000;

function isActive(task: BackgroundTaskView): boolean {
  return task.status === 'running' || task.status === 'pending' || task.status === 'paused';
}

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export function formatTokens(tokens: number): string {
  return tokens >= 1000 ? `${Math.round(tokens / 1000)}k` : String(tokens);
}

/** Cron z `/loop` i ScheduleWakeup po ludzku; nieznany ksztalt zostaje jak jest. */
export function describeSchedule(wakeup: Pick<ScheduledWakeupView, 'schedule' | 'recurring'>): string {
  const s = wakeup.schedule.trim();
  const pad = (v: string) => v.padStart(2, '0');
  let m: RegExpMatchArray | null;
  if (wakeup.recurring) {
    if ((m = s.match(/^\*\/(\d+) \* \* \* \*$/))) return `co ${m[1]} min`;
    if ((m = s.match(/^(\d+) \*\/(\d+) \* \* \*$/))) return `co ${m[2]} h`;
    if ((m = s.match(/^(\d+) \* \* \* \*$/))) return `co godzinę (:${pad(m[1])})`;
    if ((m = s.match(/^(\d+) (\d+) \* \* \*$/))) return `codziennie ${pad(m[2])}:${pad(m[1])}`;
    return s;
  }
  if ((m = s.match(/^(\d+) (\d+) (\d+) (\d+) \*$/))) return `raz · ${pad(m[3])}.${pad(m[4])} ${pad(m[2])}:${pad(m[1])}`;
  return `raz · ${s}`;
}

/**
 * Pigulka „zadania w tle” w pasku kompozytora i okienko z kartami po kliknieciu.
 * Dane czyta co sekunde z sesji karty — binding sesji zmienia sie przy zmianie rozmowy,
 * wiec odpytywanie jest prostsze i pewniejsze niz subskrypcja.
 */
export class BackgroundTasksPill {
  private readonly el: HTMLElement;
  private readonly labelEl: HTMLElement;
  private panel: HTMLElement | null = null;
  private open = false;
  private tickHandle: number | null = null;
  private removeOutsideClick: (() => void) | null = null;
  private lastLabel = '';
  private stopping = new Set<string>();
  /** Pod kursorem nie przebudowujemy okienka — klik trafilby w odlaczony juz przycisk. */
  private hovered = false;

  constructor(
    parentEl: HTMLElement,
    private readonly getWork: () => BackgroundWorkSnapshot | null,
    private readonly onStop: (taskId: string) => Promise<void>,
  ) {
    this.el = parentEl.createDiv({ cls: 'claudian-bg-pill claudian-hidden' });
    this.el.setAttr('role', 'button');
    this.el.setAttr('tabindex', '0');
    setIcon(this.el.createSpan({ cls: 'claudian-bg-pill-icon' }), 'layers');
    this.labelEl = this.el.createSpan();
    this.el.addEventListener('click', () => this.setOpen(!this.open));
    this.el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        this.setOpen(!this.open);
      }
    });
    this.tickHandle = window.setInterval(() => this.render(), TICK_MS);
    this.render();
  }

  private render(): void {
    const work = this.getWork();
    const tasks = work?.tasks ?? [];
    const wakeups = work?.wakeups ?? [];
    const active = tasks.filter(isActive).length;

    if (tasks.length === 0 && wakeups.length === 0) {
      this.el.addClass('claudian-hidden');
      if (this.open) this.setOpen(false);
      return;
    }
    this.el.removeClass('claudian-hidden');
    this.el.toggleClass('is-active', active > 0);

    const parts: string[] = [];
    if (active > 0) parts.push(`${active} w tle`);
    else if (tasks.length > 0) parts.push(`gotowe ${tasks.length}`);
    if (wakeups.length > 0) parts.push(`⏰ ${wakeups.length}`);
    const label = parts.join(' · ');
    if (label !== this.lastLabel) {
      this.labelEl.setText(label);
      this.lastLabel = label;
    }
    this.el.setAttr('title', active > 0 ? 'Zadania w tle — kliknij, żeby zobaczyć' : 'Zakończone zadania i zaplanowane wybudzenia');

    if (this.open && !this.hovered) this.renderPanel(tasks, wakeups);
  }

  private get panelEl(): HTMLElement {
    if (this.panel) return this.panel;
    // Na BODY, nie w pasku: pasek kompozytora przycina wpiete w niego okienka (overflow).
    const doc = this.el.ownerDocument ?? activeDocument;
    const panel = doc.body.createDiv({ cls: 'claudian-bg-panel claudian-hidden' });
    const onOutsideClick = (event: MouseEvent): void => {
      if (!this.open) return;
      const target = event.target as Node;
      if (this.el.contains(target) || panel.contains(target)) return;
      this.setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (this.open && event.key === 'Escape') this.setOpen(false);
    };
    panel.addEventListener('mouseenter', () => { this.hovered = true; });
    panel.addEventListener('mouseleave', () => { this.hovered = false; });
    doc.addEventListener('click', onOutsideClick);
    doc.addEventListener('keydown', onKey);
    this.removeOutsideClick = () => {
      doc.removeEventListener('click', onOutsideClick);
      doc.removeEventListener('keydown', onKey);
    };
    this.panel = panel;
    return panel;
  }

  private setOpen(open: boolean): void {
    this.open = open;
    this.el.toggleClass('active', open);
    if (!open) {
      this.hovered = false;
      this.panel?.addClass('claudian-hidden');
      return;
    }
    this.panelEl.removeClass('claudian-hidden');
    this.render();
  }

  private renderPanel(tasks: readonly BackgroundTaskView[], wakeups: readonly ScheduledWakeupView[]): void {
    const panel = this.panelEl;
    const scroll = panel.scrollTop;
    panel.empty();
    const now = Date.now();

    // Dzieci pod rodzicami; rodzic nieznany = zadanie na gornym poziomie.
    const ids = new Set(tasks.map(t => t.id));
    const roots = tasks.filter(t => !t.parentId || !ids.has(t.parentId));
    const active = roots.filter(isActive);
    const finished = roots.filter(t => !isActive(t));

    if (tasks.length > 0) {
      panel.createDiv({ cls: 'claudian-bg-section', text: 'W tle' });
      for (const task of [...active, ...finished]) {
        this.renderCard(panel, task, tasks.filter(t => t.parentId === task.id), now);
      }
    }

    if (wakeups.length > 0) {
      panel.createDiv({ cls: 'claudian-bg-section', text: 'Zaplanowane' });
      for (const wakeup of wakeups) {
        const row = panel.createDiv({ cls: 'claudian-bg-card claudian-bg-card--wakeup' });
        const top = row.createDiv({ cls: 'claudian-bg-card-top' });
        setIcon(top.createSpan({ cls: 'claudian-bg-kind' }), 'alarm-clock');
        top.createSpan({ cls: 'claudian-bg-name', text: wakeup.prompt || wakeup.id });
        top.createSpan({ cls: 'claudian-bg-meta', text: describeSchedule(wakeup) });
        row.setAttr('title', `${wakeup.schedule}\n${wakeup.prompt}`);
      }
      panel.createDiv({
        cls: 'claudian-bg-note',
        text: 'Wybudzenie usuniesz, prosząc o to w rozmowie (CronDelete).',
      });
    }

    const running = tasks.filter(isActive);
    if (running.length > 1) {
      const foot = panel.createDiv({ cls: 'claudian-bg-foot' });
      const stopAll = foot.createEl('button', { cls: 'claudian-bg-stop-all', text: `Zatrzymaj wszystkie (${running.length})` });
      stopAll.addEventListener('click', () => {
        for (const task of running) void this.stop(task.id);
      });
    }

    panel.scrollTop = scroll;
    this.position();
  }

  private renderCard(parent: HTMLElement, task: BackgroundTaskView, children: BackgroundTaskView[], now: number): void {
    const card = parent.createDiv({ cls: `claudian-bg-card is-${task.status}` });
    const top = card.createDiv({ cls: 'claudian-bg-card-top' });
    top.createSpan({ cls: `claudian-bg-dot is-${task.status}` });
    setIcon(top.createSpan({ cls: 'claudian-bg-kind' }), KIND_ICON[task.kind]);
    const name = task.agentType ? `${task.agentType} · ${task.description}` : task.description;
    top.createSpan({ cls: 'claudian-bg-name', text: name }).setAttr('title', name);

    const elapsed = formatElapsed((task.endedAt ?? now) - task.startedAt);
    const meta = isActive(task)
      ? elapsed
      : `${task.status === 'completed' ? 'gotowe' : task.status === 'failed' ? 'błąd' : 'zatrzymane'} · ${elapsed}`;
    top.createSpan({ cls: 'claudian-bg-meta', text: meta });

    if (isActive(task)) {
      const stop = top.createEl('button', { cls: 'claudian-bg-stop clickable-icon' });
      setIcon(stop, 'x');
      stop.setAttr('aria-label', 'Zatrzymaj');
      stop.toggleAttribute('disabled', this.stopping.has(task.id));
      stop.addEventListener('click', (event) => {
        event.stopPropagation();
        void this.stop(task.id);
      });
    }

    const summary = task.error ?? task.summary;
    if (summary) card.createDiv({ cls: 'claudian-bg-summary', text: summary });

    const stats: string[] = [];
    if (task.tokens !== undefined) stats.push(`${formatTokens(task.tokens)} tok.`);
    if (task.toolUses !== undefined) stats.push(`${task.toolUses} narzędzi`);
    if (task.lastTool && isActive(task)) stats.push(task.lastTool);
    if (stats.length > 0) card.createDiv({ cls: 'claudian-bg-stats', text: stats.join(' · ') });

    for (const child of children) {
      const row = card.createDiv({ cls: 'claudian-bg-child' });
      row.createSpan({ cls: `claudian-bg-dot is-${child.status}` });
      const childName = child.agentType ? `${child.agentType} · ${child.description}` : child.description;
      row.createSpan({ cls: 'claudian-bg-name', text: `↳ ${childName}` });
      row.createSpan({ cls: 'claudian-bg-meta', text: formatElapsed((child.endedAt ?? now) - child.startedAt) });
    }
  }

  private async stop(taskId: string): Promise<void> {
    if (this.stopping.has(taskId)) return;
    this.stopping.add(taskId);
    try {
      await this.onStop(taskId);
    } catch (error) {
      new Notice(`Nie udało się zatrzymać zadania: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.stopping.delete(taskId);
      this.hovered = false;
      this.render();
    }
  }

  /** Nad pigulka, wyrownane do jej prawej krawedzi; zawsze w oknie. */
  private position(): void {
    const panel = this.panelEl;
    const anchor = this.el.getBoundingClientRect();
    const margin = 8;
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const left = Math.max(margin, Math.min(anchor.right - width, activeWindow.innerWidth - width - margin));
    const above = anchor.top - height - 6;
    const top = above >= margin ? above : Math.min(anchor.bottom + 6, activeWindow.innerHeight - height - margin);
    panel.style.left = `${left}px`;
    panel.style.top = `${Math.max(margin, top)}px`;
  }

  destroy(): void {
    if (this.tickHandle !== null) window.clearInterval(this.tickHandle);
    this.tickHandle = null;
    this.removeOutsideClick?.();
    this.removeOutsideClick = null;
    this.panel?.remove();
    this.panel = null;
    this.el.remove();
  }
}
