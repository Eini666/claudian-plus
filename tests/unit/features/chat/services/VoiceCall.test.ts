import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { parseVoiceCallTalk } from '@/core/voice/VoiceCallTalk';
import { buildVoiceCallScript, VoiceCallTranscript } from '@/features/chat/services/VoiceCall';
import { loadSDKSessionMessages } from '@/providers/claude/history/ClaudeHistoryStore';

const talk = (uuid: string, parentUuid: string | null, who: string, text: string) => ({
  type: 'system',
  subtype: 'voice_call_talk',
  isMeta: true,
  uuid,
  parentUuid,
  timestamp: '2026-12-21T21:32:26.840Z',
  content: `[TALK FROM A VOICE CALL - NOT USER INPUT]\n${who} (voice): ${text}`,
});
const info = (content: string) => ({ type: 'system', subtype: 'informational', uuid: 'i', content });
const assistant = (...blocks: object[]) => ({
  type: 'assistant', uuid: 'a', timestamp: '2026-12-21T21:33:00.000Z', message: { role: 'assistant', content: blocks },
});
const bytes = (...entries: object[]) => Buffer.from(entries.map(e => `${JSON.stringify(e)}\n`).join(''));

describe('VoiceCallTranscript', () => {
  it('reads both sides of the call, also when a chunk splits a Polish letter', () => {
    const transcript = new VoiceCallTranscript();
    const data = bytes(talk('u1', null, 'User', 'Przełącz na żeński.'), talk('c1', 'u1', 'Claude', 'Gotowe.'));
    const cut = data.indexOf(Buffer.from('ł')) + 1;

    const messages = [...transcript.push(data.subarray(0, cut)), ...transcript.push(data.subarray(cut))];

    expect(messages.map(({ id, role, text }) => ({ id, role, text }))).toEqual([
      { id: 'u1', role: 'user', text: '🎙️ Przełącz na żeński.' },
      { id: 'c1', role: 'assistant', text: '🎙️ Gotowe.' },
    ]);
    expect(transcript.isFinished).toBe(false);
  });

  it('waits for work ordered during the call before it is finished', () => {
    const transcript = new VoiceCallTranscript();
    transcript.push(bytes(assistant({ type: 'tool_use', id: 't' }), info('Call ended.')));
    expect(transcript.isFinished).toBe(false);

    const messages = transcript.push(bytes(assistant({ type: 'text', text: 'Zrobione' })));
    expect(messages[0].text).toBe('Zrobione');
    expect(transcript.isFinished).toBe(true);
    expect(transcript.endReason).toBe('Call ended.');
  });

  it('ends when an older Claude Code refuses the command, not when the microphone is muted', () => {
    const output = (text: string) => ({
      type: 'system', subtype: 'local_command', content: `<local-command-stdout>${text}</local-command-stdout>`,
    });
    const refused = new VoiceCallTranscript();
    refused.push(bytes(output("Voice mode isn't available here.")));
    expect(refused.isFinished).toBe(true);
    expect(refused.endReason).toBe("Voice mode isn't available here.");

    const call = new VoiceCallTranscript();
    call.push(bytes(output('Started a call with Claude.'), output('Muted the microphone.')));
    expect(call.hasStarted).toBe(true);
    expect(call.isFinished).toBe(false);
    call.push(bytes(output('Ended the call.')));
    expect(call.isFinished).toBe(true);
  });

  it('ends when the call could not start, but not on unrelated notices', () => {
    const transcript = new VoiceCallTranscript();
    transcript.push(bytes(info('Some other notice')));
    expect(transcript.isFinished).toBe(false);
    transcript.push(bytes(info("Claude Code can't use a microphone. Connect one.")));
    expect(transcript.isFinished).toBe(true);
  });
});

describe('buildVoiceCallScript', () => {
  const base = { cliPath: "C:\\O'Neil\\claude.exe", sessionId: 'abc', sessionFile: 'x', cwd: 'C:\\Mój vault' };

  it('escapes paths and resumes the same session', () => {
    const script = buildVoiceCallScript({ ...base, permissionMode: 'yolo', model: 'opus[1m]' });
    expect(script).toContain("-FilePath 'C:\\O''Neil\\claude.exe'");
    expect(script).toContain('\'--resume abc --disallowedTools AskUserQuestion,EnterPlanMode --permission-mode bypassPermissions --model opus[1m] "/voice call"\'');
  });

  it('hides the terminal only in yolo and guards the hidden one', () => {
    const hidden = buildVoiceCallScript({ ...base, permissionMode: 'yolo' }, '/voice call', 4321);
    expect(hidden).toContain('-WindowStyle Hidden -PassThru');
    expect(hidden).toContain('Get-Process -Id 4321');

    for (const permissionMode of ['normal', 'plan', undefined]) {
      const visible = buildVoiceCallScript({ ...base, permissionMode }, '/voice call', 4321);
      expect(visible).toContain('-WindowStyle Normal -PassThru');
      expect(visible).not.toContain('Hidden');
    }
  });

  it('never widens permissions outside yolo and drops an unsafe model name', () => {
    const script = buildVoiceCallScript({ ...base, permissionMode: 'normal', model: 'x" --evil' });
    expect(script).toContain('\'--resume abc "/voice call"\'');
  });
});

describe('voice talk in saved history', () => {
  it('ignores ordinary system entries', () => {
    expect(parseVoiceCallTalk({ type: 'system', subtype: 'informational', content: 'Call ended.' })).toBeNull();
  });

  it('is shown after the conversation is loaded from disk', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-call-'));
    try {
      const file = path.join(dir, 's.jsonl');
      fs.writeFileSync(file, bytes(
        { type: 'user', uuid: 'q', parentUuid: null, timestamp: '2026-12-21T21:30:00.000Z', message: { role: 'user', content: 'Cześć' } },
        talk('u1', 'q', 'User', 'Słyszysz mnie?'),
        talk('c1', 'u1', 'Claude', 'Tak.'),
      ));
      const { messages } = await loadSDKSessionMessages(dir, 's', undefined, file);
      expect(messages.map(m => [m.role, m.content])).toEqual([
        ['user', 'Cześć'],
        ['user', '🎙️ Słyszysz mnie?'],
        ['assistant', '🎙️ Tak.'],
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
