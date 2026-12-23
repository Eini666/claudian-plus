import type { ImageAttachment } from '../../../core/types';
import { appendMarkdownSnippet } from '../../../utils/markdown';
import { capturePastedTexts, reattachPastedTexts } from '../../../utils/pastedText';

/**
 * Niewyslany tekst i obrazki naleza do rozmowy, nie do karty (wzor: upstream 34aea721, #2498).
 * Zyja w pamieci do zamkniecia Obsidiana; przezywaja zmiane rozmowy i zamkniecie karty.
 */
interface ComposerDraft {
  text: string;
  /** Znacznik dlugiej wklejki → jej tresc; magazyn wklejek jest przypiety do pola, nie do rozmowy. */
  pastedTexts: Map<string, string>;
  images: ImageAttachment[];
}

interface ComposerImages {
  getAttachedImages(): ImageAttachment[];
  setImages(images: ImageAttachment[]): void;
}

const drafts = new Map<string, ComposerDraft>();

function notifyInputChanged(inputEl: HTMLTextAreaElement): void {
  const EventConstructor = inputEl.ownerDocument?.defaultView?.Event ?? Event;
  inputEl.dispatchEvent(new EventConstructor('input', { bubbles: true }));
}

/** Zapisuje zawartosc pola jako szkic rozmowy. Puste pole kasuje poprzedni szkic. */
export function saveComposerDraft(
  conversationId: string,
  inputEl: HTMLTextAreaElement,
  images: ComposerImages | null,
): void {
  const text = inputEl.value;
  const attached = [...(images?.getAttachedImages() ?? [])];
  if (!text.trim() && attached.length === 0) {
    drafts.delete(conversationId);
    return;
  }
  drafts.set(conversationId, { text, pastedTexts: capturePastedTexts(inputEl, text), images: attached });
}

/** Oproznia pole po zapisaniu szkicu. */
export function clearComposer(inputEl: HTMLTextAreaElement, images: ComposerImages | null): void {
  if (inputEl.value) {
    inputEl.value = '';
    notifyInputChanged(inputEl);
  }
  if (images && images.getAttachedImages().length > 0) images.setImages([]);
}

/** Oddaje szkic do pola; tekst, ktory juz w nim jest, zostaje pod szkicem. */
export function restoreComposerDraft(
  conversationId: string,
  inputEl: HTMLTextAreaElement,
  images: ComposerImages | null,
): void {
  const draft = drafts.get(conversationId);
  if (!draft) return;
  drafts.delete(conversationId);

  const text = reattachPastedTexts(inputEl, draft.text, draft.pastedTexts);
  const current = inputEl.value.trim();
  if (text) {
    inputEl.value = current ? appendMarkdownSnippet(text, current) : text;
    notifyInputChanged(inputEl);
  }
  if (images && draft.images.length > 0) {
    images.setImages([...draft.images, ...images.getAttachedImages()]);
  }
}
