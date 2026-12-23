import type {
  BackgroundTaskKind,
  BackgroundTaskStatus,
  BackgroundTaskView,
  BackgroundWorkSnapshot,
  ScheduledWakeupView,
} from '../../../core/execution';

/** Jak dlugo zakonczone zadanie zostaje w pigulce — zeby bylo widac, czym sie skonczylo. */
export const FINISHED_TASK_TTL_MS = 120_000;

type Loose = Record<string, unknown>;

interface TrackedTask {
  id: string;
  kind: BackgroundTaskKind;
  description: string;
  agentType?: string;
  parentId?: string;
  status: BackgroundTaskStatus;
  startedAt: number;
  endedAt?: number;
  summary?: string;
  lastTool?: string;
  tokens?: number;
  toolUses?: number;
  error?: string;
  /** `false` = agent pierwszoplanowy (widac go w rozmowie), w pigulce pomijany. */
  backgrounded?: boolean;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function taskKindOf(taskType: unknown): BackgroundTaskKind {
  const t = typeof taskType === 'string' ? taskType : '';
  if (t.includes('agent') || t.includes('teammate')) return 'agent';
  if (t.includes('bash') || t.includes('shell')) return 'shell';
  if (t.includes('monitor')) return 'monitor';
  if (t.includes('workflow')) return 'workflow';
  if (t.includes('mcp')) return 'mcp';
  return 'other';
}

function isFinished(status: BackgroundTaskStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'stopped';
}

/**
 * Stan zadan w tle zlozony z wiadomosci `system/task_*` i `background_tasks_changed`.
 * Czysty — bez SDK i DOM, czas podawany z zewnatrz — zeby dalo sie go przetestowac.
 */
export class BackgroundTaskTracker {
  private tasks = new Map<string, TrackedTask>();
  private wakeups: ScheduledWakeupView[] = [];

  /** Zwraca true, gdy wiadomosc dotyczyla zadan (stan sie zmienil). */
  apply(message: Loose, now: number): boolean {
    if (message.type !== 'system') return false;
    const id = str(message.task_id);
    switch (message.subtype) {
      case 'task_started': {
        // `ambient` = obserwatory i zadania porzadkowe; nie sa praca do pokazania.
        if (!id || message.ambient === true) return false;
        const previous = this.tasks.get(id);
        this.tasks.set(id, {
          ...previous,
          id,
          kind: taskKindOf(message.task_type ?? (message.subagent_type ? 'local_agent' : undefined)),
          description: str(message.description) ?? str(message.workflow_name) ?? previous?.description ?? id,
          agentType: str(message.subagent_type) ?? previous?.agentType,
          parentId: str(message.parent_task_id) ?? previous?.parentId,
          status: 'running',
          startedAt: previous?.startedAt ?? now,
          endedAt: undefined,
          backgrounded: typeof message.is_backgrounded === 'boolean' ? message.is_backgrounded : previous?.backgrounded,
        });
        return true;
      }
      case 'task_progress': {
        const task = id ? this.tasks.get(id) : undefined;
        if (!task) return false;
        const usage = (message.usage ?? {}) as Loose;
        task.tokens = num(usage.total_tokens) ?? task.tokens;
        task.toolUses = num(usage.tool_uses) ?? task.toolUses;
        task.lastTool = str(message.last_tool_name) ?? task.lastTool;
        // `description` w postepie to biezaca czynnosc („Running Sleep…”), nie nazwa zadania —
        // nazwa zostaje z `task_started`, a czynnosc sluzy za opis, gdy CLI nie dal podsumowania.
        const activity = str(message.description);
        task.summary = str(message.summary)
          ?? (activity && activity !== task.description ? activity : undefined)
          ?? task.summary;
        return true;
      }
      case 'task_updated': {
        const task = id ? this.tasks.get(id) : undefined;
        if (!task) return false;
        const patch = (message.patch ?? {}) as Loose;
        if (typeof patch.status === 'string') {
          task.status = patch.status === 'killed' ? 'stopped' : patch.status as BackgroundTaskStatus;
          if (isFinished(task.status)) task.endedAt = num(patch.end_time) ?? now;
        }
        task.description = str(patch.description) ?? task.description;
        task.error = str(patch.error) ?? task.error;
        if (typeof patch.is_backgrounded === 'boolean') task.backgrounded = patch.is_backgrounded;
        return true;
      }
      case 'task_notification': {
        const task = id ? this.tasks.get(id) : undefined;
        if (!task) return false;
        task.status = message.status === 'completed' ? 'completed' : message.status === 'failed' ? 'failed' : 'stopped';
        task.endedAt = now;
        task.summary = str(message.summary) ?? task.summary;
        const usage = (message.usage ?? {}) as Loose;
        task.tokens = num(usage.total_tokens) ?? task.tokens;
        task.toolUses = num(usage.tool_uses) ?? task.toolUses;
        return true;
      }
      case 'background_tasks_changed': {
        // Pelna lista zywych zadan w tle (REPLACE). Nowe dopisujemy (np. po wznowieniu),
        // a biegnace, ktorych juz nie ma, a nie dostaly powiadomienia — konczymy.
        const live = Array.isArray(message.tasks) ? message.tasks as Loose[] : [];
        const liveIds = new Set<string>();
        for (const entry of live) {
          const liveId = str(entry.task_id);
          if (!liveId || entry.ambient === true) continue;
          liveIds.add(liveId);
          const task = this.tasks.get(liveId);
          if (task) {
            task.backgrounded = true;
            continue;
          }
          this.tasks.set(liveId, {
            id: liveId,
            kind: taskKindOf(entry.task_type),
            description: str(entry.description) ?? liveId,
            agentType: str(entry.subagent_type),
            parentId: str(entry.parent_task_id),
            status: 'running',
            startedAt: now,
            backgrounded: true,
          });
        }
        for (const task of this.tasks.values()) {
          if (task.backgrounded === true && !liveIds.has(task.id) && !isFinished(task.status)) {
            task.status = 'completed';
            task.endedAt = now;
          }
        }
        return true;
      }
      default:
        return false;
    }
  }

  setWakeups(crons: unknown): void {
    const list = Array.isArray(crons) ? crons as Loose[] : [];
    this.wakeups = list
      .filter(c => str(c.id))
      .map(c => ({
        id: c.id as string,
        schedule: str(c.schedule) ?? '',
        recurring: c.recurring === true,
        prompt: str(c.prompt) ?? '',
      }));
  }

  clear(): void {
    this.tasks.clear();
    this.wakeups = [];
  }

  /** Agenci w tle, ktorzy wciaz „dzialaja” — bez powiadomienia, ktore zamknie ich karte. */
  runningBackgroundAgentIds(): string[] {
    return [...this.tasks.values()]
      .filter(task => task.kind === 'agent' && task.backgrounded === true && !task.parentId && task.status === 'running')
      .map(task => task.id);
  }

  snapshot(now: number): BackgroundWorkSnapshot {
    const tasks: BackgroundTaskView[] = [];
    for (const task of [...this.tasks.values()]) {
      if (task.endedAt !== undefined && now - task.endedAt > FINISHED_TASK_TTL_MS) {
        this.tasks.delete(task.id);
        continue;
      }
      // Pierwszoplanowy agent glownej rozmowy jest widoczny w czacie; pierwszoplanowe
      // dziecko agenta w tle — juz nie, wiec zostaje pod rodzicem.
      if (task.backgrounded === false && !(task.parentId && this.tasks.has(task.parentId))) continue;
      const { backgrounded: _ignored, ...view } = task;
      tasks.push({ ...view });
    }
    return { tasks, wakeups: [...this.wakeups] };
  }
}
