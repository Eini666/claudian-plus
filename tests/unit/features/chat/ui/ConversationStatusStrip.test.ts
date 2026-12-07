import type { ChatMessage } from '@/core/types';
import { collectChangedFiles, contextLevel } from '@/features/chat/ui/ConversationStatusStrip';

function assistant(toolCalls: ChatMessage['toolCalls']): ChatMessage {
  return { id: 'a', role: 'assistant', content: '', timestamp: 1, toolCalls };
}

describe('fork ari: conversation status strip', () => {
  it('sums diff stats per file across edits and keeps first-change order', () => {
    const files = collectChangedFiles([
      assistant([
        {
          id: '1', name: 'Edit', status: 'completed', input: { file_path: 'C:/a/View.ts' },
          diffData: { filePath: 'C:/a/View.ts', diffLines: [], stats: { added: 10, removed: 2 } },
        },
        {
          id: '2', name: 'Write', status: 'completed', input: { file_path: 'C:/a/new.css' },
        },
      ]),
      assistant([
        {
          id: '3', name: 'Edit', status: 'completed', input: { file_path: 'C:/a/View.ts' },
          diffData: { filePath: 'C:/a/View.ts', diffLines: [], stats: { added: 5, removed: 1 } },
        },
      ]),
    ]);

    expect(files).toEqual([
      { path: 'C:/a/View.ts', added: 15, removed: 3, written: false },
      { path: 'C:/a/new.css', added: 0, removed: 0, written: true },
    ]);
  });

  it('ignores failed or running edits, reads and user messages', () => {
    const files = collectChangedFiles([
      { id: 'u', role: 'user', content: 'x', timestamp: 0 },
      assistant([
        { id: '1', name: 'Edit', status: 'error', input: { file_path: 'C:/x.ts' } },
        { id: '2', name: 'Write', status: 'running', input: { file_path: 'C:/y.ts' } },
        { id: '3', name: 'Read', status: 'completed', input: { file_path: 'C:/z.ts' } },
      ]),
    ]);

    expect(files).toEqual([]);
  });

  it('colors context green below 60%, yellow below 85%, red from 85%', () => {
    expect(contextLevel(0)).toBe('ok');
    expect(contextLevel(59)).toBe('ok');
    expect(contextLevel(60)).toBe('warn');
    expect(contextLevel(84)).toBe('warn');
    expect(contextLevel(85)).toBe('err');
  });
});
