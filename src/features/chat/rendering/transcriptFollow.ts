/**
 * Podazanie za odpowiedzia „trzymaj pytanie na ekranie” (wzor: upstream 77122c98, #2414).
 *
 * Wyslanie wiadomosci wlacza przewijanie, ale tylko do chwili, gdy pytanie dojedzie do gornej
 * krawedzi. Potem widok stoi (`followHeld`) i sam nie ruszy: ani od rosnacej tresci, ani gdy
 * czytajacy dojdzie kolkiem do konca. Podazanie wraca po nastepnej wiadomosci albo po strzalce w dol.
 */
export interface TranscriptFollowState {
  autoScrollEnabled: boolean;
  /** Poczatek i koniec ostatniego pytania; `null` = podazaj do konca bez limitu. */
  followPrompt: { start: HTMLElement; end: HTMLElement } | null;
  /** Widok zatrzymal sie sam na pytaniu. */
  followHeld: boolean;
}

const PROMPT_TAIL_LINES = 3;
const FALLBACK_LINE_HEIGHT = 20;

const px = (value: string | undefined): number => Number.parseFloat(value ?? '') || 0;

/** `scrollTop`, przy ktorym pytanie stoi u gory okna. */
function promptLimit(messagesEl: HTMLElement, prompt: { start: HTMLElement; end: HTMLElement }): number {
  const view = messagesEl.ownerDocument.defaultView;
  const style = view?.getComputedStyle?.(messagesEl);
  const paddingTop = px(style?.paddingTop);
  const origin = messagesEl.scrollTop
    - messagesEl.getBoundingClientRect().top - messagesEl.clientTop - paddingTop;
  const top = prompt.start.getBoundingClientRect().top;
  const bottom = prompt.end.getBoundingClientRect().bottom;
  const available = messagesEl.clientHeight - paddingTop - px(style?.paddingBottom);
  if (bottom - top < available) return Math.max(0, origin + top);

  // Pytanie wyzsze niz okno: zostaja jego ostatnie wiersze, a co najmniej pol okna dla odpowiedzi.
  const line = px(style?.lineHeight) || FALLBACK_LINE_HEIGHT;
  return origin + Math.max(bottom - available / 2, bottom - PROMPT_TAIL_LINES * line);
}

/** Przewija do konca odpowiedzi, najdalej do pytania u gory okna. Nic nie robi bez podazania. */
export function pinTranscript(messagesEl: HTMLElement, state: TranscriptFollowState): void {
  if (!state.autoScrollEnabled) return;

  const prompt = state.followPrompt;
  // Ukryta karta nie ma wymiarow, wiec limitu nie da sie policzyc.
  if (prompt && messagesEl.clientHeight > 0 && messagesEl.contains(prompt.start)) {
    const limit = promptLimit(messagesEl, prompt);
    if (messagesEl.scrollHeight - messagesEl.clientHeight > limit) {
      messagesEl.scrollTop = Math.max(messagesEl.scrollTop, limit);
      state.followHeld = true;
      state.autoScrollEnabled = false;
      return;
    }
  }
  messagesEl.scrollTop = messagesEl.scrollHeight;
}
