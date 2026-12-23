import { pinTranscript } from '@/features/chat/rendering/transcriptFollow';
import { ChatState } from '@/features/chat/state/ChatState';

const PANE = 500;

/** Okno rozmowy 500 px; pytanie lezy `promptTop` px od poczatku tresci. */
function transcript(options: { promptTop: number; promptHeight?: number; contentHeight: number }) {
  const { promptTop, promptHeight = 40 } = options;
  const rect = (top: number, height: number) => ({ top, bottom: top + height });
  const prompt = {
    getBoundingClientRect: () => rect(promptTop - messagesEl.scrollTop, promptHeight),
  } as unknown as HTMLElement;
  let scrollTop = 0;
  let attached = true;
  const messagesEl = {
    clientHeight: PANE,
    clientTop: 0,
    scrollHeight: options.contentHeight,
    // Przegladarka przycina zapis do konca tresci.
    get scrollTop() { return scrollTop; },
    set scrollTop(value: number) { scrollTop = Math.max(0, Math.min(value, this.scrollHeight - this.clientHeight)); },
    contains: () => attached,
    getBoundingClientRect: () => rect(0, PANE),
    ownerDocument: { defaultView: null },
  };
  const state = new ChatState();
  state.resetFollow(true);
  state.followPrompt = { start: prompt, end: prompt };
  return {
    messagesEl,
    state,
    pin: () => pinTranscript(messagesEl as unknown as HTMLElement, state),
    detachPrompt: () => { attached = false; },
  };
}

describe('pinTranscript', () => {
  it('follows a short reply to the end', () => {
    const { messagesEl, state, pin } = transcript({ promptTop: 1_000, contentHeight: 1_300 });
    pin();
    expect(messagesEl.scrollTop).toBe(800);
    expect(state.autoScrollEnabled).toBe(true);
    expect(state.followHeld).toBe(false);
  });

  it('stops with the prompt at the top and stays there while the reply grows', () => {
    const { messagesEl, state, pin } = transcript({ promptTop: 1_000, contentHeight: 1_300 });
    pin();
    messagesEl.scrollHeight = 1_900;
    pin();
    expect(messagesEl.scrollTop).toBe(1_000);
    expect(state.followHeld).toBe(true);
    messagesEl.scrollHeight = 5_000;
    pin();
    expect(messagesEl.scrollTop).toBe(1_000);
  });

  it('never pulls a reader back up who is already past the prompt', () => {
    const { messagesEl, pin } = transcript({ promptTop: 1_000, contentHeight: 3_000 });
    messagesEl.scrollTop = 1_700;
    pin();
    expect(messagesEl.scrollTop).toBe(1_700);
  });

  it('leaves at least half the pane for the reply under a prompt taller than the pane', () => {
    const { messagesEl, pin } = transcript({ promptTop: 1_000, promptHeight: 900, contentHeight: 4_000 });
    pin();
    const promptBottom = 1_900 - messagesEl.scrollTop;
    expect(promptBottom).toBeGreaterThan(0);
    expect(promptBottom).toBeLessThanOrEqual(PANE / 2);
  });

  it('follows to the end without a limit after resetFollow, and when the prompt left the transcript', () => {
    const arrow = transcript({ promptTop: 1_000, contentHeight: 1_900 });
    arrow.pin();
    arrow.state.resetFollow(true);
    arrow.pin();
    expect(arrow.messagesEl.scrollTop).toBe(1_400);

    const detached = transcript({ promptTop: 1_000, contentHeight: 1_900 });
    detached.detachPrompt();
    detached.pin();
    expect(detached.messagesEl.scrollTop).toBe(1_400);
  });

  it('does nothing while following is off', () => {
    const { messagesEl, state, pin } = transcript({ promptTop: 1_000, contentHeight: 1_900 });
    state.autoScrollEnabled = false;
    pin();
    expect(messagesEl.scrollTop).toBe(0);
  });
});
