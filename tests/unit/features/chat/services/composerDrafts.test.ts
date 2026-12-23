import type { ImageAttachment } from '@/core/types';
import { clearComposer, restoreComposerDraft, saveComposerDraft } from '@/features/chat/services/composerDrafts';
import { expandPastedText, registerPastedText } from '@/utils/pastedText';

const input = (value = '') => ({ value, dispatchEvent: jest.fn() }) as unknown as HTMLTextAreaElement;
const image = (id: string) => ({ id }) as ImageAttachment;
function images(...initial: ImageAttachment[]) {
  let current = initial;
  return {
    getAttachedImages: () => current,
    setImages: (next: ImageAttachment[]) => { current = next; },
  };
}

describe('composerDrafts', () => {
  it('returns text and images to their conversation, once, also in another tab', () => {
    const tab = input('pytanie do A');
    const tabImages = images(image('1'));
    saveComposerDraft('A', tab, tabImages);
    clearComposer(tab, tabImages);
    expect(tab.value).toBe('');
    expect(tabImages.getAttachedImages()).toEqual([]);

    restoreComposerDraft('B', tab, tabImages);
    expect(tab.value).toBe('');

    const otherTab = input();
    const otherImages = images();
    restoreComposerDraft('A', otherTab, otherImages);
    expect(otherTab.value).toBe('pytanie do A');
    expect(otherImages.getAttachedImages()).toEqual([image('1')]);

    const again = input();
    restoreComposerDraft('A', again, null);
    expect(again.value).toBe('');
  });

  it('keeps text typed while the conversation was loading', () => {
    saveComposerDraft('C', input('stary szkic'), null);
    const tab = input('dopisane');
    restoreComposerDraft('C', tab, null);
    expect(tab.value).toContain('stary szkic');
    expect(tab.value).toContain('dopisane');
  });

  it('drops the draft when the composer is left empty', () => {
    saveComposerDraft('D', input('x'), null);
    saveComposerDraft('D', input('  '), null);
    const tab = input();
    restoreComposerDraft('D', tab, null);
    expect(tab.value).toBe('');
  });

  it('carries the content of a collapsed paste into another composer', () => {
    const long = Array.from({ length: 40 }, (_, i) => `wiersz ${i}`).join('\n');
    const source = input();
    source.value = `Zobacz ${registerPastedText(source, long)}`;
    saveComposerDraft('E', source, null);

    const target = input();
    registerPastedText(target, 'inna wklejka zajmuje numer 1');
    restoreComposerDraft('E', target, null);
    expect(expandPastedText(target, target.value)).toBe(`Zobacz ${long}`);
  });
});
