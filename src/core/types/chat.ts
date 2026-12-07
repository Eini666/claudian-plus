import type { SDKToolUseResult } from './diff';
import type { ProviderId } from './provider';
import type { SubagentMode, ToolCallInfo, ToolProviderPayload } from './tools';

/** Fork origin reference: identifies the source session and checkpoint. */
export interface ForkSource {
  sessionId: string;
  resumeAt: string;
}

/** View type identifier for Obsidian. */
export const VIEW_TYPE_CLAUDIAN = 'claudian-view';

/** Supported image media types for attachments. */
export type ImageMediaType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

/** Image attachment metadata. */
export interface ImageAttachment {
  id: string;
  name: string;
  mediaType: ImageMediaType;
  /** Base64 encoded image data - single source of truth. */
  data: string;
  width?: number;
  height?: number;
  size: number;
  source: 'file' | 'paste' | 'drop';
}

export interface ExecutionInputLinkedContentSnapshot {
  path: string;
  content?: string;
}

export interface ExecutionInputCursorSnapshot {
  beforeCursor: string;
  afterCursor: string;
  isInbetween: boolean;
  line: number;
  column: number;
}

export interface ExecutionInputEditorSnapshot {
  notePath: string;
  mode: 'selection' | 'cursor' | 'none';
  selectedText?: string;
  cursorContext?: ExecutionInputCursorSnapshot;
  lineCount?: number;
  startLine?: number;
}

export interface ExecutionInputBrowserSnapshot {
  source: string;
  selectedText: string;
  title?: string;
  url?: string;
}

export interface ExecutionInputCanvasSnapshot {
  canvasPath: string;
  nodeIds: string[];
}

export interface ExecutionInputContextSnapshot {
  linkedContent?: ExecutionInputLinkedContentSnapshot;
  editorSelection?: ExecutionInputEditorSnapshot | null;
  browserSelection?: ExecutionInputBrowserSnapshot | null;
  canvasSelection?: ExecutionInputCanvasSnapshot | null;
}

/** Canonical feature-owned input, before provider-native prompt formatting. */
export interface ExecutionInputSnapshot {
  schemaVersion: 1;
  canonicalText: string;
  context?: ExecutionInputContextSnapshot;
}

export interface CitationEntry {
  path: string;
  lineStart: number;
  lineEnd: number;
  note: string;
}

export interface CitationGroup {
  kind: 'memory';
  entries: CitationEntry[];
}

/** Content block for preserving streaming order in messages. */
export type ContentBlock =
  | { type: 'text'; content: string }
  | { type: 'tool_use'; toolId: string }
  | { type: 'thinking'; content: string; durationSeconds?: number }
  | { type: 'subagent'; subagentId: string; mode?: SubagentMode }
  | { type: 'citations'; citations: CitationGroup }
  | { type: 'context_compacted' };

/** Chat message with content, tool calls, and attachments. */
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Display-only content (e.g., "/tests" when content is the expanded prompt). */
  displayContent?: string;
  timestamp: number;
  toolCalls?: ToolCallInfo[];
  contentBlocks?: ContentBlock[];
  linkedContentPath?: string;
  /** Legacy replay-only field. New messages must use linkedContentPath. */
  readonly currentNote?: string;
  images?: ImageAttachment[];
  /** Canonical submitted input correlated from Claudian-owned persistence. */
  executionInput?: ExecutionInputSnapshot;
  /** True if this message represents a user interrupt (from SDK storage). */
  isInterrupt?: boolean;
  /** True if this message is rebuilt context sent to SDK on session reset (should be hidden). */
  isRebuiltContext?: boolean;
  /** Duration in seconds from user send to response completion. */
  durationSeconds?: number;
  /** Flavor word used for duration display (e.g., "Baked", "Cooked"). */
  durationFlavorWord?: string;
  /** Provider-native user message identifier used for rewind. */
  userMessageId?: string;
  /** Provider-native assistant message identifier used for rewind/fork checkpoints. */
  assistantMessageId?: string;
}

export function isCanonicalUserMessage(message: ChatMessage): boolean {
  return message.role === 'user'
    && !message.isInterrupt
    && !message.isRebuiltContext;
}

/** Persisted conversation with messages and session state. */
export interface Conversation {
  id: string;
  providerId: ProviderId;
  title: string;
  createdAt: number;
  /** Timestamp of the most recent user or agent conversation activity. */
  lastActivityAt: number;
  sessionId: string | null;
  /** Conversation-owned model selection. Missing values are migrated lazily. */
  selectedModel?: string;
  /** Opaque provider-owned state bag (session tracking, fork metadata, etc.). */
  providerState?: Record<string, unknown>;
  /** Read-only native locator retained solely for historical model recovery. */
  modelRecoverySource?: ConversationModelRecoverySource;
  messages: ChatMessage[];
  readonly linkedContentPath?: string;
  /** Whether the session is pinned in the dual-pane session manager. */
  isPinned?: boolean;
  /** Owning project id; a missing project means the session has no project. */
  projectId?: string;
  /** Whether the session is archived and hidden from active session lists. */
  isArchived?: boolean;
  /** Session-specific external context paths (directories with full access). Resets on new session. */
  externalContextPaths?: string[];
  /** Context window usage information. */
  usage?: UsageInfo;
  /** Status of AI title generation. */
  titleGenerationStatus?: 'pending' | 'success' | 'failed';
  /** Fork (ari): user renamed the session; automatic titles must not overwrite it. */
  titleLocked?: boolean;
  /** Fork (ari): last title generation error, kept for diagnosis. */
  titleGenerationError?: string;
  /** Assistant checkpoint identifier for resumeAtMessageId after rewind. */
  resumeAtMessageId?: string;
}

export type ConversationMutablePatch = Partial<Omit<
  Conversation,
  'id' | 'providerId' | 'createdAt' | 'linkedContentPath'
>>;

/** Native session locator that must never make an invalidated session resumable. */
export interface ConversationModelRecoverySource {
  sessionId: string | null;
  providerState?: Record<string, unknown>;
  resumeAtMessageId?: string;
}

/** Named group of sessions shown in the session manager. */
export interface ProjectRecord {
  id: string;
  name: string;
  createdAt: number;
  isPinned?: boolean;
  /** Fork (ari): project color (hex) for chips, list stripe and label. */
  color?: string;
}

/** Lightweight conversation metadata for the history dropdown. */
export interface ConversationMeta {
  id: string;
  providerId: ProviderId;
  /** Conversation-owned model selection, projected without hydrating history. */
  selectedModel?: string;
  title: string;
  createdAt: number;
  /** Timestamp of the most recent user or agent conversation activity. */
  lastActivityAt: number;
  messageCount: number;
  preview: string;
  /** Vault-relative path of the file or directory linked to this session. */
  linkedContentPath?: string;
  /** Whether the session is pinned in the dual-pane session manager. */
  isPinned?: boolean;
  /** Owning project id; a missing project means the session has no project. */
  projectId?: string;
  /** Whether the session is archived and hidden from active session lists. */
  isArchived?: boolean;
  /** Status of AI title generation. */
  titleGenerationStatus?: 'pending' | 'success' | 'failed';
  /** Whether metadata still uses a writable legacy namespace. */
  isLegacySession?: boolean;
}

/**
 * Session metadata overlay for provider-native storage.
 * The provider handles message storage; this stores UI-only state.
 */
export interface SessionMetadata {
  id: string;
  providerId?: ProviderId;
  title: string;
  titleGenerationStatus?: 'pending' | 'success' | 'failed';
  /** Fork (ari): user renamed the session; automatic titles must not overwrite it. */
  titleLocked?: boolean;
  /** Fork (ari): last title generation error, kept for diagnosis. */
  titleGenerationError?: string;
  createdAt: number;
  lastActivityAt: number;
  /** Session ID used for provider resume (may be cleared when invalidated). */
  sessionId?: string | null;
  /** Conversation-owned model selection. */
  selectedModel?: string;
  /** Opaque provider-owned state bag. */
  providerState?: Record<string, unknown>;
  /** Read-only native locator retained solely for historical model recovery. */
  modelRecoverySource?: ConversationModelRecoverySource;
  linkedContentPath?: string;
  isPinned?: boolean;
  projectId?: string;
  isArchived?: boolean;
  externalContextPaths?: string[];
  usage?: UsageInfo;
  /** Assistant checkpoint identifier for resumeAtMessageId after rewind. */
  resumeAtMessageId?: string;
}

/**
 * Normalized stream chunk emitted by the active provider runtime.
 *
 * All providers must emit: text, tool_use, tool_result, error, done, usage.
 * Provider-specific behavior must be normalized before reaching this contract.
 * Providers may keep provider-native turn metadata internally and expose it via
 * runtime methods instead of encoding it as stream-control chunks.
 */
export type StreamChunk =
  | { type: 'user_message_start'; content: string; itemId?: string }
  | { type: 'assistant_message_start'; itemId?: string }
  | { type: 'text'; content: string }
  | { type: 'thinking'; content: string }
  | { type: 'citations'; citations: CitationGroup }
  | {
      type: 'tool_use';
      id: string;
      name: string;
      input: Record<string, unknown>;
      providerPayload?: ToolProviderPayload;
    }
  | {
      type: 'tool_result';
      id: string;
      content: string;
      isError?: boolean;
      isBlocked?: boolean;
      toolUseResult?: SDKToolUseResult;
    }
  | { type: 'tool_output'; id: string; content: string }
  | {
      type: 'error';
      content: string;
      code?: 'provider_session_missing';
      providerSessionId?: string;
    }
  /** `label` nadpisuje domyslny naglowek ("Blocked" / "Notice"). */
  | { type: 'notice'; content: string; level?: 'info' | 'warning'; label?: string }
  | { type: 'done' }
  | { type: 'usage'; usage: UsageInfo; sessionId?: string | null }
  | { type: 'rate_limits'; limits: PlanRateLimits }
  | { type: 'context_compacted' }
  /** CLI kompresuje kontekst; `active: false` = kompresja skonczona albo przerwana. */
  | { type: 'compacting'; active: boolean }
  /** Przewidziana nastepna wiadomosc uzytkownika; SDK przysyla ja PO `result`. */
  | { type: 'prompt_suggestion'; suggestion: string }
  | { type: 'subagent_tool_use'; subagentId: string; id: string; name: string; input: Record<string, unknown> }
  | {
      type: 'subagent_tool_result';
      subagentId: string;
      id: string;
      content: string;
      isError?: boolean;
      isBlocked?: boolean;
      toolUseResult?: SDKToolUseResult;
    };

/**
 * Context window usage information.
 *
 * `contextTokens` is the provider-computed total token count in the context window.
 * Claude sets it to `inputTokens + cacheCreationInputTokens + cacheReadInputTokens`;
 * other providers should set it to their equivalent total.
 *
 * Cache token fields are optional — only providers with prompt caching (Claude)
 * populate them. Feature code should use `contextTokens` for display, not recompute
 * from the cache breakdown.
 */
/** Jedno okno limitu planu (5-godzinne albo 7-dniowe). */
export interface PlanRateLimitWindow {
  /** Zuzycie okna w procentach 0-100. SDK podaje ulamek, przeliczamy przy odbiorze. */
  percentage: number;
  /** Unix (sekundy) momentu zerowania okna; null gdy SDK nie podal. */
  resetsAt: number | null;
}

/** Limity planu z wiadomosci `rate_limit_event`. */
export interface PlanRateLimits {
  fiveHour?: PlanRateLimitWindow;
  sevenDay?: PlanRateLimitWindow;
  /** 'allowed_warning' = blisko limitu, 'rejected' = odciety. */
  status?: 'allowed' | 'allowed_warning' | 'rejected';
  /** UUID konta OAuth, ktoremu te liczby przysluguja. Brak = zapis sprzed stemplowania. */
  accountId?: string;
}

export interface UsageInfo {
  model?: string;
  inputTokens: number;
  /** Prompt caching: tokens used to create cache entries. Claude-specific; 0 if omitted. */
  cacheCreationInputTokens?: number;
  /** Prompt caching: tokens read from cache. Claude-specific; 0 if omitted. */
  cacheReadInputTokens?: number;
  contextWindow: number;
  /** True when `contextWindow` came from provider runtime data instead of a local heuristic. */
  contextWindowIsAuthoritative?: boolean;
  contextTokens: number;
  percentage: number;
}
