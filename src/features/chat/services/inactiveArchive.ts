import type { ConversationMeta, SessionAutoArchiveAfter } from '../../../core/types';

const DAY_MS = 86_400_000;

const AFTER_DAYS: Record<SessionAutoArchiveAfter, number | null> = {
  off: null,
  '7d': 7,
  '14d': 14,
  '30d': 30,
};

type ArchiveCandidate = Pick<ConversationMeta, 'id' | 'isPinned' | 'isArchived' | 'lastActivityAt' | 'projectId'>;

/**
 * Rozmowy do automatycznej archiwizacji (upstream #1494): nieprzypiete, niearchiwalne,
 * nieruszane dluzej niz prog i nieotwarte w zadnej karcie. Archiwizacja jest odwracalna.
 * Rozmowy z istniejacego projektu zostaja (upstream 9c423a2c, #2382): to dlugie watki pracy.
 * Rozmowa wskazujaca na usuniety projekt liczy sie jak rozmowa bez projektu.
 */
export function isInactiveArchiveCandidate(
  conversation: ArchiveCandidate,
  after: SessionAutoArchiveAfter | undefined,
  isOpen: (id: string) => boolean,
  nowMs: number,
  isLiveProject: (projectId: string) => boolean = () => false,
): boolean {
  const days = AFTER_DAYS[after ?? 'off'] ?? null;
  if (days === null) return false;
  return !conversation.isPinned
    && !conversation.isArchived
    && !(conversation.projectId && isLiveProject(conversation.projectId))
    && conversation.lastActivityAt < nowMs - days * DAY_MS
    && !isOpen(conversation.id);
}
