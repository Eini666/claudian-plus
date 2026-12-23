import type { SDKMessage, SDKResultError } from '@anthropic-ai/claude-agent-sdk';

import type {
  PlanRateLimits,
  PlanRateLimitWindow,
  SDKToolUseResult,
  StreamChunk,
  UsageInfo,
} from '../../../core/types';
import {
  CLAUDE_MODEL_TIER_PATTERN,
  type ClaudeModelTier,
  getClaudeModelTierDefinition,
  isClaudeModelTier,
} from '../modelTiers';
import { isBlockedMessage } from '../sdk/messages';
import { extractToolResultContent } from '../sdk/toolResultContent';
import type { ClaudeAsyncSubagentCompletionEvent, TransformEvent } from '../sdk/types';
import { isDefaultClaudeModel, resolveContextWindowSize } from '../types/models';
import { createTransformStreamState, type TransformStreamState } from './toolInputStreamState';

type ToolUseFields = { id: string; name: string; input: Record<string, unknown> };
type ToolResultFields = {
  id: string;
  content: string;
  isError?: boolean;
  isBlocked?: boolean;
  toolUseResult?: SDKToolUseResult;
};
type AsyncSubagentCompletionStatus = ClaudeAsyncSubagentCompletionEvent['status'];

export { createTransformStreamState };

function getToolInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {};
  }
  return input as Record<string, unknown>;
}

function emitToolUse(parentToolUseId: string | null, fields: ToolUseFields): StreamChunk {
  if (parentToolUseId === null) {
    return { type: 'tool_use', ...fields };
  }
  return { type: 'subagent_tool_use', subagentId: parentToolUseId, ...fields };
}

function emitToolResult(parentToolUseId: string | null, fields: ToolResultFields): StreamChunk {
  if (parentToolUseId === null) {
    return { type: 'tool_result', ...fields };
  }
  return { type: 'subagent_tool_result', subagentId: parentToolUseId, ...fields };
}

function normalizeTaskNotificationStatus(status: unknown): AsyncSubagentCompletionStatus {
  return status === 'completed' ? 'completed' : 'error';
}

function normalizeTaskNotificationResult(status: AsyncSubagentCompletionStatus, summary: unknown): string {
  if (typeof summary === 'string' && summary.trim().length > 0) {
    return summary.trim();
  }
  return status === 'completed' ? 'Background task completed.' : 'Background task failed.';
}

export function transformTaskNotification(message: SDKMessage): ClaudeAsyncSubagentCompletionEvent | null {
  if (message.type !== 'system' || message.subtype !== 'task_notification') {
    return null;
  }

  const record = message as unknown as Record<string, unknown>;
  const taskId = record.task_id;
  const providerSessionId = record.session_id;
  if (
    typeof taskId !== 'string'
    || taskId.length === 0
    || typeof providerSessionId !== 'string'
    || providerSessionId.length === 0
  ) {
    return null;
  }

  const status = normalizeTaskNotificationStatus(record.status);
  const toolUseId = record.tool_use_id;
  return {
    type: 'async_subagent_completion',
    providerSessionId,
    taskId,
    status,
    result: normalizeTaskNotificationResult(status, record.summary),
    ...(typeof toolUseId === 'string' && toolUseId.length > 0 ? { toolUseId } : {}),
  };
}

export interface TransformOptions {
  /** The intended model from settings/query (used for context window size). */
  intendedModel?: string;
  /** Custom context limits from settings (model ID → tokens). */
  customContextLimits?: Record<string, number>;
  /** Context window reported by the active provider runtime. */
  authoritativeContextWindow?: number;
  /** Tracks active streamed tool blocks so input_json_delta can be normalized. */
  streamState?: TransformStreamState;
  /** Tracks prompt-token usage across Anthropic-compatible stream events. */
  usageState?: TransformUsageState;
}

export interface MessageUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}

interface PromptUsageSnapshot {
  inputTokens: number;
  cacheCreationInputTokens: number;
  cacheReadInputTokens: number;
  contextTokens: number;
}

export interface TransformUsageState {
  clear(): void;
  mergePromptUsage(usage: MessageUsage): PromptUsageSnapshot;
  getPromptUsage(): PromptUsageSnapshot;
  hasEmitted(promptUsage: PromptUsageSnapshot): boolean;
  markEmitted(promptUsage: PromptUsageSnapshot): void;
}

interface ContextWindowEntry {
  model: string;
  contextWindow: number;
}

interface ClaudeModelSignature {
  normalizedModel: string;
  family: ClaudeModelTier;
  is1M: boolean;
  major?: string;
  minor?: string;
  date?: string;
}

function isResultError(message: { type: 'result'; subtype: string }): message is SDKResultError {
  return !!message.subtype && message.subtype !== 'success';
}

function normalizeClaudeModelId(model: string): string {
  const normalized = model.trim().toLowerCase();
  const claudeIndex = normalized.indexOf('claude-');
  return claudeIndex >= 0 ? normalized.slice(claudeIndex) : normalized;
}

function parseClaudeModelSignature(model: string): ClaudeModelSignature | null {
  const normalized = normalizeClaudeModelId(model);
  const aliasMatch = normalized.match(/^(\w+?)(\[1m\])?$/);
  if (aliasMatch && isClaudeModelTier(aliasMatch[1])) {
    const family = aliasMatch[1];
    const hasOneMillionSuffix = aliasMatch[2] !== undefined;
    if (hasOneMillionSuffix && !getClaudeModelTierDefinition(family).supportsOneMillionSuffix) {
      return null;
    }
    return { normalizedModel: normalized, family, is1M: hasOneMillionSuffix };
  }

  const versionedMatch = normalized.match(new RegExp(
    `^claude-(${CLAUDE_MODEL_TIER_PATTERN})-(\\d+)(?:-(\\d+))?`
    + '(?:-(\\d{8}))?(?:-v\\d+:\\d+)?(\\[1m\\])?$',
  ));
  if (versionedMatch) {
    const [, familyMatch, major, minor, date, oneMillionSuffix] = versionedMatch;
    const family = familyMatch as ClaudeModelTier;
    return {
      normalizedModel: normalized,
      family,
      is1M: oneMillionSuffix === '[1m]',
      major,
      minor,
      date,
    };
  }

  return null;
}

function findUniqueEntry(
  entries: ContextWindowEntry[],
  predicate: (entry: ContextWindowEntry) => boolean,
): ContextWindowEntry | null {
  const matches = entries.filter(predicate);
  return matches.length === 1 ? matches[0] : null;
}

function matchClaudeModelSignature(
  entrySignature: ClaudeModelSignature | null,
  intendedSignature: ClaudeModelSignature,
  options?: { ignoreIs1M?: boolean },
): boolean {
  if (!entrySignature || entrySignature.family !== intendedSignature.family) {
    return false;
  }
  if (!options?.ignoreIs1M && entrySignature.is1M !== intendedSignature.is1M) {
    return false;
  }
  if (intendedSignature.major && entrySignature.major !== intendedSignature.major) {
    return false;
  }
  if (intendedSignature.minor && entrySignature.minor !== intendedSignature.minor) {
    return false;
  }
  if (intendedSignature.date && entrySignature.date !== intendedSignature.date) {
    return false;
  }
  return true;
}

function selectContextWindowEntry(
  modelUsage: Record<string, { contextWindow?: number }>,
  intendedModel?: string
): ContextWindowEntry | null {
  const entries: ContextWindowEntry[] = Object.entries(modelUsage)
    .flatMap(([model, usage]) =>
      typeof usage?.contextWindow === 'number' && usage.contextWindow > 0
        ? [{ model, contextWindow: usage.contextWindow }]
        : []
    );

  if (entries.length === 0) {
    return null;
  }

  if (entries.length === 1) {
    return entries[0];
  }

  if (!intendedModel) {
    return null;
  }

  const literalExactMatch = entries.find((entry) => entry.model === intendedModel);
  if (literalExactMatch) {
    return literalExactMatch;
  }

  const normalizedIntendedModel = normalizeClaudeModelId(intendedModel);
  const exactMatch = findUniqueEntry(entries, (entry) => normalizeClaudeModelId(entry.model) === normalizedIntendedModel);
  if (exactMatch) {
    return exactMatch;
  }

  if (!isDefaultClaudeModel(intendedModel)) {
    return null;
  }

  const intendedSignature = parseClaudeModelSignature(intendedModel);
  if (!intendedSignature) {
    return null;
  }

  const strictSignatureMatch = findUniqueEntry(entries, (entry) =>
    matchClaudeModelSignature(parseClaudeModelSignature(entry.model), intendedSignature),
  );
  if (strictSignatureMatch) {
    return strictSignatureMatch;
  }

  const hasVersionedTarget = Boolean(intendedSignature.major || intendedSignature.date);
  if (!hasVersionedTarget) {
    return null;
  }

  return findUniqueEntry(entries, (entry) =>
    matchClaudeModelSignature(parseClaudeModelSignature(entry.model), intendedSignature, { ignoreIs1M: true }),
  );
}

const EMPTY_PROMPT_USAGE: PromptUsageSnapshot = {
  inputTokens: 0,
  cacheCreationInputTokens: 0,
  cacheReadInputTokens: 0,
  contextTokens: 0,
};

function normalizeTokenCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function hasPromptUsageField(usage: unknown): usage is MessageUsage {
  if (!usage || typeof usage !== 'object' || Array.isArray(usage)) {
    return false;
  }

  const record = usage as Record<string, unknown>;
  return typeof record.input_tokens === 'number'
    || typeof record.cache_creation_input_tokens === 'number'
    || typeof record.cache_read_input_tokens === 'number';
}

function toPromptUsageSnapshot(usage: MessageUsage): PromptUsageSnapshot {
  const inputTokens = normalizeTokenCount(usage.input_tokens);
  const cacheCreationInputTokens = normalizeTokenCount(usage.cache_creation_input_tokens);
  const cacheReadInputTokens = normalizeTokenCount(usage.cache_read_input_tokens);
  return {
    inputTokens,
    cacheCreationInputTokens,
    cacheReadInputTokens,
    contextTokens: inputTokens + cacheCreationInputTokens + cacheReadInputTokens,
  };
}

function mergePromptUsage(
  current: PromptUsageSnapshot,
  usage: MessageUsage,
): PromptUsageSnapshot {
  const next = toPromptUsageSnapshot(usage);
  const inputTokens = Math.max(current.inputTokens, next.inputTokens);
  const cacheCreationInputTokens = Math.max(current.cacheCreationInputTokens, next.cacheCreationInputTokens);
  const cacheReadInputTokens = Math.max(current.cacheReadInputTokens, next.cacheReadInputTokens);
  return {
    inputTokens,
    cacheCreationInputTokens,
    cacheReadInputTokens,
    contextTokens: inputTokens + cacheCreationInputTokens + cacheReadInputTokens,
  };
}

function samePromptUsage(a: PromptUsageSnapshot, b: PromptUsageSnapshot): boolean {
  return a.inputTokens === b.inputTokens
    && a.cacheCreationInputTokens === b.cacheCreationInputTokens
    && a.cacheReadInputTokens === b.cacheReadInputTokens
    && a.contextTokens === b.contextTokens;
}

function buildUsageInfo(promptUsage: PromptUsageSnapshot, options?: TransformOptions): UsageInfo {
  const model = options?.intendedModel ?? 'sonnet';
  return recalculateClaudeUsageContextWindow({
    model,
    inputTokens: promptUsage.inputTokens,
    cacheCreationInputTokens: promptUsage.cacheCreationInputTokens,
    cacheReadInputTokens: promptUsage.cacheReadInputTokens,
    contextWindow: 0,
    contextTokens: promptUsage.contextTokens,
    percentage: 0,
  }, options?.customContextLimits, options?.authoritativeContextWindow);
}

export function recalculateClaudeUsageContextWindow(
  usage: UsageInfo,
  customContextLimits?: Record<string, number>,
  runtimeContextWindow?: number,
): UsageInfo {
  const contextWindowResolution = resolveContextWindowSize(
    usage.model ?? 'sonnet',
    customContextLimits,
    runtimeContextWindow,
  );
  const { contextWindow } = contextWindowResolution;
  const nextUsage: UsageInfo = {
    ...usage,
    contextWindow,
    percentage: Math.min(100, Math.max(0, Math.round((usage.contextTokens / contextWindow) * 100))),
  };
  if (contextWindowResolution.source === 'runtime') {
    nextUsage.contextWindowIsAuthoritative = true;
  } else {
    delete nextUsage.contextWindowIsAuthoritative;
  }
  return nextUsage;
}

export function createTransformUsageState(): TransformUsageState {
  let promptUsage: PromptUsageSnapshot = { ...EMPTY_PROMPT_USAGE };
  let lastEmittedPromptUsage: PromptUsageSnapshot | null = null;

  return {
    clear(): void {
      promptUsage = { ...EMPTY_PROMPT_USAGE };
      lastEmittedPromptUsage = null;
    },

    mergePromptUsage(usage: MessageUsage): PromptUsageSnapshot {
      promptUsage = mergePromptUsage(promptUsage, usage);
      return promptUsage;
    },

    getPromptUsage(): PromptUsageSnapshot {
      return { ...promptUsage };
    },

    hasEmitted(nextPromptUsage: PromptUsageSnapshot): boolean {
      return lastEmittedPromptUsage !== null && samePromptUsage(lastEmittedPromptUsage, nextPromptUsage);
    },

    markEmitted(nextPromptUsage: PromptUsageSnapshot): void {
      lastEmittedPromptUsage = { ...nextPromptUsage };
    },
  };
}

function maybeEmitUsageFromPromptUsage(
  promptUsage: PromptUsageSnapshot,
  options?: TransformOptions,
  behavior: { emitZeroUsage?: boolean } = {},
): StreamChunk | null {
  if (promptUsage.contextTokens <= 0) {
    return behavior.emitZeroUsage
      ? { type: 'usage', usage: buildUsageInfo(promptUsage, options) }
      : null;
  }

  if (options?.usageState?.hasEmitted(promptUsage)) {
    return null;
  }

  options?.usageState?.markEmitted(promptUsage);
  return { type: 'usage', usage: buildUsageInfo(promptUsage, options) };
}

/**
 * SDK podaje `utilization` jako ulamek (0.31 = 31%), mimo ze dokumentacja
 * przy sasiednim polu opisuje skale 0-100. Zmierzone na zywej sesji.
 * Traktujemy <= 1 jako ulamek, wieksze wartosci jako gotowy procent.
 */
function toPercentage(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  const percent = value <= 1 ? value * 100 : value;
  return Math.min(100, Math.round(percent));
}

function toWindow(raw: unknown): PlanRateLimitWindow | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const w = raw as Record<string, unknown>;
  const percentage = toPercentage(w.utilization);
  if (percentage === null) return undefined;
  const resetsAt = typeof w.resetsAt === 'number' ? w.resetsAt : null;
  return { percentage, resetsAt };
}

/**
 * Wyciaga limity planu z `rate_limit_event`. Preferuje `unifiedWindows`
 * (oba okna naraz); gdy go nie ma, sklada jedno okno ze wskazanego `rateLimitType`.
 */
export function extractPlanRateLimits(message: Record<string, unknown>): PlanRateLimits | null {
  const info = message.rate_limit_info;
  if (!info || typeof info !== 'object') return null;
  const i = info as Record<string, unknown>;

  const status = typeof i.status === 'string'
    ? i.status as PlanRateLimits['status']
    : undefined;

  const unified = i.unifiedWindows as Record<string, unknown> | undefined;
  if (unified && typeof unified === 'object') {
    const fiveHour = toWindow(unified.five_hour);
    const sevenDay = toWindow(unified.seven_day);
    if (!fiveHour && !sevenDay) return null;
    return { ...(fiveHour ? { fiveHour } : {}), ...(sevenDay ? { sevenDay } : {}), ...(status ? { status } : {}) };
  }

  // Starszy ksztalt: pojedyncze okno opisane przez rateLimitType.
  const single = toWindow(i);
  if (!single) return null;
  const key = i.rateLimitType === 'five_hour' ? 'fiveHour' : 'sevenDay';
  return { [key]: single, ...(status ? { status } : {}) };
}

/** Tekst z CLI wklejany do markdownu czatu: jedna linia, przyciety, w kodzie inline. */
function asInlineCode(text: string, max = 400): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const cut = flat.length > max ? `${flat.slice(0, max)}…` : flat;
  return `\`${cut.replace(/`/g, "'")}\``;
}

/**
 * Linie systemowe CLI, ktore terminal pokazuje, a SDK tylko przekazuje:
 * kompresja kontekstu, komunikaty petli (∷), powiadomienia i bledy hookow.
 * Bez tego np. padniety hook SessionStart byl w Claudianie zupelnie niewidoczny.
 */
function* transformCliSystemLine(message: Record<string, unknown>): Generator<TransformEvent> {
  const str = (v: unknown): string => (typeof v === 'string' ? v : '');

  switch (message.subtype) {
    case 'status': {
      if (message.status === 'compacting') {
        yield { type: 'compacting', active: true };
        break;
      }
      if (message.compact_result !== undefined) {
        yield { type: 'compacting', active: false };
      }
      if (message.compact_result === 'failed') {
        yield {
          type: 'notice',
          level: 'warning',
          label: 'Kompresja kontekstu nieudana',
          content: str(message.compact_error) ? asInlineCode(str(message.compact_error)) : 'CLI nie podało przyczyny.',
        };
      }
      break;
    }

    case 'informational': {
      // `info` terminal pokazuje tylko w trybie transkryptu; linie z `tool_use_id`
      // to postep narzedzia, ktory szedlby co chwile.
      const content = str(message.content).trim();
      if (!content || message.level === 'info' || message.tool_use_id) break;
      yield {
        type: 'notice',
        level: message.level === 'warning' ? 'warning' : 'info',
        label: 'Claude Code',
        content,
      };
      break;
    }

    case 'notification': {
      // Kolejka powiadomien REPL; niskie priorytety to podpowiedzi, ktore zasmiecilyby czat.
      const text = str(message.text).trim();
      if (!text || (message.priority !== 'high' && message.priority !== 'immediate')) break;
      // „stop hook problem · ctrl+o to see” CLI wysyla takze przy ZAMIERZONEJ blokadzie
      // (JSON decision:block z kodem 0 — powod trafia do hookErrors, choc zaden hook nie padl).
      // Ctrl+O w Claudianie nie istnieje, a „problem” straszy — pokazujemy to jak blokade kodem 2.
      const hookProblem = /^(\S+) hook (?:problem|error)s?\b.*ctrl\+o/i.exec(text);
      if (hookProblem) {
        const event = hookProblem[1].charAt(0).toUpperCase() + hookProblem[1].slice(1);
        yield {
          type: 'notice',
          level: 'info',
          label: 'Hook zablokował',
          content: event === 'Stop' ? 'Stop — model poprawia odpowiedź' : event,
        };
        break;
      }
      yield { type: 'notice', level: 'info', label: 'Powiadomienie', content: text };
      break;
    }

    case 'model_refusal_fallback': {
      // Model odmowil, tura poszla jeszcze raz na innym. `scope: local` = tylko subagent
      // albo /btw; brak pola (starsze CLI) = cala sesja. Odrzuconej czesciowej odpowiedzi
      // (`retracted_message_uuids`) nie wycinamy z widoku — zostaje nad komunikatem.
      const from = str(message.original_model) || 'model';
      const to = str(message.fallback_model) || 'inny model';
      const category = str(message.api_refusal_category);
      const local = message.scope === 'local';
      yield {
        type: 'notice',
        level: 'warning',
        label: 'Odmowa modelu',
        content: `${from} odmówił${category ? ` (${category})` : ''}, `
          + (local
            ? `ta odpowiedź subagenta przyszła z ${to}; model sesji bez zmian.`
            : `tura poszła na ${to}, a sesja zostaje na nim do zmiany modelu.`),
      };
      break;
    }

    case 'model_refusal_no_fallback': {
      const content = str(message.content).trim();
      const category = str(message.api_refusal_category);
      yield {
        type: 'notice',
        level: 'warning',
        label: 'Odmowa modelu',
        content: content || `${str(message.original_model) || 'Model'} odmówił${category ? ` (${category})` : ''}; brak modelu zapasowego.`,
      };
      break;
    }

    case 'hook_response': {
      if (message.outcome !== 'error') break;
      const detail = str(message.stderr).trim() || str(message.output).trim() || str(message.stdout).trim();
      const exitCode = typeof message.exit_code === 'number' ? ` · kod ${message.exit_code}` : '';
      const name = str(message.hook_name) || str(message.hook_event) || 'hook';
      // Kod 2 to zamierzona blokada z uwagą dla modelu (SDK i tak raportuje ją jako 'error'), nie awaria hooka
      if (message.exit_code === 2) {
        const firstLine = detail.split('\n')[0].trim();
        yield {
          type: 'notice',
          level: 'info',
          label: 'Hook zablokował',
          content: `${name}${firstLine ? ` — ${asInlineCode(firstLine)}` : ''}`,
        };
        break;
      }
      yield {
        type: 'notice',
        level: 'warning',
        label: 'Hook padł',
        content: `${name}${exitCode}${detail ? ` — ${asInlineCode(detail)}` : ''}`,
      };
      break;
    }
  }
}

/**
 * Transform SDK message to StreamChunk format.
 * One SDK message can yield multiple chunks (e.g., text + tool_use blocks).
 */
export function* transformSDKMessage(
  message: SDKMessage,
  options?: TransformOptions
): Generator<TransformEvent> {
  // Limity planu przychodza wlasna wiadomoscia (`rate_limit_event`), nie w `init`.
  // Lapiemy ja przed switchem, bo ponizsza obsluga typow jej nie zna.
  if ((message as { type?: string }).type === 'rate_limit_event') {
    const limits = extractPlanRateLimits(message);
    if (limits) {
      yield { type: 'rate_limits', limits };
    }
  }

  // Sugestia nastepnej wiadomosci przychodzi PO `result` i tez nie ma jej
  // w ponizszym switchu. Pusta = brak podpowiedzi, nie kasujemy nia poprzedniej.
  if ((message as { type?: string }).type === 'prompt_suggestion') {
    const suggestion = (message as { suggestion?: unknown }).suggestion;
    if (typeof suggestion === 'string' && suggestion.trim()) {
      yield { type: 'prompt_suggestion', suggestion: suggestion.trim() };
    }
  }

  switch (message.type) {
    case 'system':
      if (message.subtype === 'init' && message.session_id) {
        yield {
          type: 'session_init',
          sessionId: message.session_id,
          agents: message.agents,
          permissionMode: message.permissionMode,
        };
      } else if (message.subtype === 'compact_boundary') {
        yield { type: 'context_compacted' };
      } else if (message.subtype === 'task_notification') {
        const notification = transformTaskNotification(message);
        if (notification) {
          yield notification;
        }
      } else if (message.subtype === 'permission_denied') {
        yield emitToolResult(message.agent_id ?? null, {
          id: message.tool_use_id,
          content: message.message,
          isError: true,
          isBlocked: true,
        });
      } else {
        yield* transformCliSystemLine(message);
      }
      break;

    case 'assistant': {
      const parentToolUseId = message.parent_tool_use_id ?? null;

      // Errors on assistant messages (e.g. rate_limit, billing_error)
      if (message.error) {
        yield { type: 'error', content: message.error };
      }

      if (message.message?.content && Array.isArray(message.message.content)) {
        for (const block of message.message.content) {
          if (block.type === 'thinking' && block.thinking) {
            if (parentToolUseId === null) {
              yield { type: 'thinking', content: block.thinking };
            }
          } else if (block.type === 'text' && block.text && block.text.trim() !== '(no content)') {
            if (parentToolUseId === null) {
              yield { type: 'text', content: block.text };
            }
          } else if (block.type === 'tool_use') {
            yield emitToolUse(parentToolUseId, {
              id: block.id || `tool-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`,
              name: block.name || 'unknown',
              input: getToolInput(block.input),
            });
          }
        }
      }

      options?.streamState?.clearParent(parentToolUseId);

      // Extract usage from main agent assistant messages only (not subagent)
      // This gives accurate per-turn context usage without subagent token pollution
      const usage = (message.message as { usage?: MessageUsage } | undefined)?.usage;
      if (parentToolUseId === null && usage) {
        if (options?.usageState) {
          const promptUsage = options.usageState.mergePromptUsage(usage);
          const usageChunk = maybeEmitUsageFromPromptUsage(promptUsage, options, { emitZeroUsage: true });
          if (usageChunk) {
            yield usageChunk;
          }
        } else {
          yield { type: 'usage', usage: buildUsageInfo(toPromptUsageSnapshot(usage), options) };
        }
      }
      break;
    }

    case 'user': {
      const parentToolUseId = message.parent_tool_use_id ?? null;

      // Check for blocked tool calls (from hook denials)
      if (isBlockedMessage(message)) {
        yield {
          type: 'notice',
          content: message._blockReason,
          level: 'warning',
        };
        break;
      }
      // User messages can contain tool results
      if (message.tool_use_result !== undefined && message.parent_tool_use_id) {
        const toolUseResult = (message.tool_use_result ?? undefined) as SDKToolUseResult | undefined;
        yield emitToolResult(parentToolUseId, {
          id: message.parent_tool_use_id,
          content: extractToolResultContent(message.tool_use_result, { fallbackIndent: 2 }),
          isError: false,
          ...(toolUseResult !== undefined ? { toolUseResult } : {}),
        });
      }
      // Also check message.message.content for tool_result blocks
      if (message.message?.content && Array.isArray(message.message.content)) {
        for (const block of message.message.content) {
          if (block.type === 'tool_result') {
            const toolUseResult = (message.tool_use_result ?? undefined) as SDKToolUseResult | undefined;
            yield emitToolResult(parentToolUseId, {
              id: block.tool_use_id || message.parent_tool_use_id || '',
              content: extractToolResultContent(block.content, { fallbackIndent: 2 }),
              isError: block.is_error || false,
              ...(toolUseResult !== undefined ? { toolUseResult } : {}),
            });
          }
        }
      }
      break;
    }

    case 'stream_event': {
      const parentToolUseId = message.parent_tool_use_id ?? null;
      const event = message.event;
      if (parentToolUseId === null && event?.type === 'message_start') {
        options?.usageState?.clear();
        const usage = (event.message as { usage?: MessageUsage } | undefined)?.usage;
        if (usage && hasPromptUsageField(usage)) {
          if (options?.usageState) {
            options.usageState.mergePromptUsage(usage);
          } else {
            const usageChunk = maybeEmitUsageFromPromptUsage(toPromptUsageSnapshot(usage), options);
            if (usageChunk) {
              yield usageChunk;
            }
          }
        }
      } else if (parentToolUseId === null && event?.type === 'message_delta' && hasPromptUsageField(event.usage)) {
        if (options?.usageState) {
          const previousPromptUsage = options.usageState.getPromptUsage();
          const promptUsage = options.usageState.mergePromptUsage(event.usage);
          const shouldEmitDeltaUsage = previousPromptUsage.contextTokens <= 0
            || options.usageState.hasEmitted(previousPromptUsage);
          if (shouldEmitDeltaUsage) {
            const usageChunk = maybeEmitUsageFromPromptUsage(promptUsage, options);
            if (usageChunk) {
              yield usageChunk;
            }
          }
        } else {
          const usageChunk = maybeEmitUsageFromPromptUsage(toPromptUsageSnapshot(event.usage), options);
          if (usageChunk) {
            yield usageChunk;
          }
        }
      } else if (event?.type === 'content_block_start' && event.content_block?.type === 'tool_use') {
        const toolUseFields: ToolUseFields = {
          id: event.content_block.id || `tool-${Date.now()}`,
          name: event.content_block.name || 'unknown',
          input: getToolInput(event.content_block.input),
        };
        if (typeof event.index === 'number') {
          options?.streamState?.registerToolUse(parentToolUseId, event.index, toolUseFields);
        }
        yield emitToolUse(parentToolUseId, toolUseFields);
      } else if (event?.type === 'content_block_start' && event.content_block?.type === 'thinking') {
        if (parentToolUseId === null && event.content_block.thinking) {
          yield { type: 'thinking', content: event.content_block.thinking };
        }
      } else if (event?.type === 'content_block_start' && event.content_block?.type === 'text') {
        if (parentToolUseId === null && event.content_block.text) {
          yield { type: 'text', content: event.content_block.text };
        }
      } else if (event?.type === 'content_block_delta') {
        if (event.delta?.type === 'input_json_delta' && typeof event.index === 'number') {
          const toolUseFields = options?.streamState?.applyInputJsonDelta(
            parentToolUseId,
            event.index,
            event.delta.partial_json,
          );
          if (toolUseFields) {
            yield emitToolUse(parentToolUseId, toolUseFields);
          }
        } else if (parentToolUseId === null && event.delta?.type === 'thinking_delta' && event.delta.thinking) {
          yield { type: 'thinking', content: event.delta.thinking };
        } else if (parentToolUseId === null && event.delta?.type === 'text_delta' && event.delta.text) {
          yield { type: 'text', content: event.delta.text };
        }
      } else if (event?.type === 'content_block_stop' && typeof event.index === 'number') {
        options?.streamState?.clearContentBlock(parentToolUseId, event.index);
      }
      break;
    }

    case 'result':
      options?.streamState?.clearAll();
      if (options?.usageState) {
        const usageChunk = maybeEmitUsageFromPromptUsage(options.usageState.getPromptUsage(), options);
        if (usageChunk) {
          yield usageChunk;
        }
        options.usageState.clear();
      }
      // Usage is now extracted from assistant messages for accuracy (excludes subagent tokens)
      // Result message usage is aggregated across main + subagents, causing inaccurate spikes

      if ('modelUsage' in message && message.modelUsage) {
        const modelUsage = message.modelUsage as Record<string, { contextWindow?: number }>;
        const selectedEntry = selectContextWindowEntry(modelUsage, options?.intendedModel);
        if (selectedEntry) {
          yield { type: 'context_window', contextWindow: selectedEntry.contextWindow };
        }
      }
      if (isResultError(message)) {
        const content = message.errors.filter((e) => e.trim().length > 0).join('\n');
        yield {
          type: 'error',
          content: content || `Result error: ${message.subtype}`,
        };
      }
      break;

    default:
      break;
  }
}
