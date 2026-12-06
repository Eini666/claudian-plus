import type { ProviderId } from '../types/provider';
import type {
  ProviderExecutionEvent,
  ProviderSessionEvent,
} from './ProviderExecutionEvent';
import type { ProviderExecutionRequest } from './ProviderExecutionRequest';
import type {
  ProviderSessionSnapshot,
  ProviderSessionStatus,
} from './ProviderSessionSnapshot';

export interface ProviderExecutionRun {
  /** Claudian-local identities shared by every requested event envelope. */
  readonly executionId: string;
  readonly turnId: string;
  /**
   * Terminates exactly once with turn_completed, cancelled, or execution_error.
   * Ending iteration early cancels native work and detaches run listeners.
   */
  readonly events: AsyncIterable<ProviderExecutionEvent>;
  /** Idempotently cancels only this requested execution. */
  cancel(): void;
}

/**
 * One independent provider-native session/process lifecycle.
 *
 * Implementations accept at most one requested execution at a time. Expected
 * provider, transport, cancellation, and missing-session failures terminate
 * the run stream; only API misuse fails directly. Disposal is idempotent,
 * cancels native work and pending interactions, fences late events, and
 * prevents later execution. Requested events are never duplicated through
 * the session-level listener channel.
 */
export type BackgroundTaskKind = 'agent' | 'shell' | 'monitor' | 'workflow' | 'mcp' | 'other';

export type BackgroundTaskStatus = 'pending' | 'running' | 'paused' | 'completed' | 'failed' | 'stopped';

export interface BackgroundTaskView {
  readonly id: string;
  readonly kind: BackgroundTaskKind;
  readonly description: string;
  /** Typ agenta (`e2e-runner`, `general-purpose`) — tylko dla agentow. */
  readonly agentType?: string;
  /** Zadanie-rodzic, gdy uruchomil je inny agent w tle. */
  readonly parentId?: string;
  readonly status: BackgroundTaskStatus;
  readonly startedAt: number;
  readonly endedAt?: number;
  /** Jednolinijkowy postep (agent) albo podsumowanie po zakonczeniu. */
  readonly summary?: string;
  readonly lastTool?: string;
  readonly tokens?: number;
  readonly toolUses?: number;
  readonly error?: string;
}

/** Wybudzenie sesji zaplanowane przez `/loop`, CronCreate albo ScheduleWakeup. */
export interface ScheduledWakeupView {
  readonly id: string;
  /** Wyrazenie cron, np. `*\/30 * * * *`. */
  readonly schedule: string;
  readonly recurring: boolean;
  readonly prompt: string;
}

export interface BackgroundWorkSnapshot {
  readonly tasks: readonly BackgroundTaskView[];
  readonly wakeups: readonly ScheduledWakeupView[];
}

export interface ProviderExecutionSession {
  readonly providerId: ProviderId;
  readonly sessionInstanceId: string;
  execute(request: ProviderExecutionRequest): ProviderExecutionRun;
  cancel(): void;
  getSnapshot(): ProviderSessionSnapshot;
  getStatus(): ProviderSessionStatus;
  /** True, gdy natywny proces wykonuje prace w tle, ktora zginie przy zwolnieniu sesji. */
  blocksIdleRelease?(): boolean;
  /** Zadania w tle i zaplanowane wybudzenia procesu — do pigulki w pasku. */
  getBackgroundWork?(): BackgroundWorkSnapshot;
  /** Zatrzymuje jedno zadanie w tle (agent, powloka, Monitor). */
  stopBackgroundTask?(taskId: string): Promise<void>;
  onEvent(listener: (event: ProviderSessionEvent) => void): () => void;
  dispose(): Promise<void>;
}
