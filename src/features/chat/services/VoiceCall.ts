/**
 * `/voice call` w Claudianie. CLI udostępnia rozmowę tylko w terminalu (przez SDK komendy nie ma),
 * więc wznawiamy bieżącą sesję w osobnym terminalu `claude --resume <id> "/voice call"`,
 * a przebieg rozmowy czytamy na bieżąco z transkryptu sesji. W trybie YOLO terminal jest ukryty,
 * w pozostałych widoczny, bo tam trzeba w nim odpowiadać na pytania o zgodę.
 */

import { execFile } from 'child_process';
import * as fs from 'fs';
import { StringDecoder } from 'string_decoder';

import { parseVoiceCallTalk } from '../../../core/voice/VoiceCallTalk';

const POLL_MS = 700;
const LAUNCH_TIMEOUT_MS = 20_000;
/** Ukryty terminal może czekać na pytanie, którego nikt nie widzi — wtedy rozmowa nigdy nie rusza. */
const HIDDEN_START_TIMEOUT_MS = 60_000;

export interface VoiceCallOptions {
  cliPath: string;
  sessionId: string;
  sessionFile: string;
  cwd: string;
  permissionMode?: string;
  model?: string;
}

export interface VoiceCallMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
}

export interface VoiceCallCallbacks {
  onMessage: (message: VoiceCallMessage) => void;
  /** `reason` to komunikat CLI, np. „Call ended.” albo brak mikrofonu. */
  onEnd: (reason: string | null) => void;
}

const CALL_OVER = /^(Call ended|Voice calls? |Couldn't |No (microphone|speaker) found|Claude Code can't use (a|the) microphone|The voice service is busy|Claude's safeguards ended the call)/;

const PERMISSION_MODES: Record<string, string> = {
  yolo: 'bypassPermissions',
  plan: 'plan',
};

const quote = (value: string): string => `'${value.replace(/'/g, "''")}'`;

export const isVoiceCallHidden = (permissionMode?: string): boolean => permissionMode === 'yolo';

export function buildVoiceCallScript(
  options: VoiceCallOptions,
  prompt = '/voice call',
  ownerPid = process.pid,
): string {
  const hidden = isVoiceCallHidden(options.permissionMode);
  const args = ['--resume', options.sessionId];
  // Pytania z wyborem i plany czekałyby w niewidocznym oknie; bez tych narzędzi Claude pyta głosem.
  if (hidden) args.push('--disallowedTools', 'AskUserQuestion,EnterPlanMode');
  const mode = PERMISSION_MODES[options.permissionMode ?? ''];
  if (mode) args.push('--permission-mode', mode);
  if (options.model && /^[\w.[\]-]+$/.test(options.model)) args.push('--model', options.model);
  const argumentLine = `${args.join(' ')} "${prompt}"`;
  return [
    "$ErrorActionPreference = 'Stop'",
    // Zmienne sesji-rodzica zmieniłyby tryb startu; pytanie o inne konto zatrzymałoby rozmowę.
    "Get-ChildItem env: | Where-Object { $_.Name -in 'CLAUDECODE','CLAUDE_CODE_CHILD_SESSION','CLAUDE_CODE_SESSION_ID','CLAUDE_CODE_ENTRYPOINT' } | ForEach-Object { Remove-Item \"env:$($_.Name)\" }",
    "$env:CLAUDE_CODE_DISABLE_ACCOUNT_DIALOG = '1'",
    `$p = Start-Process -FilePath ${quote(options.cliPath)} -ArgumentList ${quote(argumentLine)} -WorkingDirectory ${quote(options.cwd)} -WindowStyle ${hidden ? 'Hidden' : 'Normal'} -PassThru`,
    // Strażnik: ukryta rozmowa nie może zostać z włączonym mikrofonem, gdy Obsidian zniknie.
    // Osobny proces, bo dzieci Obsidiana giną razem z nim.
    ...(hidden ? [
      `$guard = 'while ((Get-Process -Id ' + $p.Id + ' -ErrorAction SilentlyContinue) -and (Get-Process -Id ${ownerPid} -ErrorAction SilentlyContinue)) { Start-Sleep -Milliseconds 1000 }; if (Get-Process -Id ' + $p.Id + ' -ErrorAction SilentlyContinue) { taskkill.exe /PID ' + $p.Id + ' /T /F }'`,
      '$encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($guard))',
      'Start-Process powershell.exe -ArgumentList "-NoProfile -NonInteractive -EncodedCommand $encoded" -WindowStyle Hidden',
    ] : []),
    '$p.Id',
  ].join('\n');
}

function launch(script: string): Promise<number> {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: LAUNCH_TIMEOUT_MS },
      (error, stdout) => {
        const pid = Number.parseInt(stdout.trim(), 10);
        if (Number.isInteger(pid) && pid > 0) resolve(pid);
        else reject(error ?? new Error('Terminal nie podał numeru procesu'));
      },
    );
  });
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Składa przyrosty pliku w wpisy i pilnuje, kiedy rozmowa i zlecona w niej praca się skończyły. */
export class VoiceCallTranscript {
  private readonly decoder = new StringDecoder('utf8');
  private rest = '';
  private working = false;
  hasStarted = false;
  endReason: string | null = null;

  /** Rozmowa skończona i Claude nie dokańcza niczego, co w niej zlecono. */
  get isFinished(): boolean {
    return this.endReason !== null && !this.working;
  }

  get isWorking(): boolean {
    return this.working;
  }

  push(chunk: Buffer): VoiceCallMessage[] {
    const lines = (this.rest + this.decoder.write(chunk)).split('\n');
    this.rest = lines.pop() ?? '';
    return lines.flatMap((line) => {
      let entry: Record<string, unknown>;
      try {
        entry = JSON.parse(line) as Record<string, unknown>;
      } catch {
        return [];
      }
      const message = this.read(entry);
      return message ? [message] : [];
    });
  }

  /** Pierwszy wynik komendy mówi, czy rozmowa ruszyła; starszy Claude Code odpowiada tu odmową. */
  private readCommandOutput(content: string): void {
    const output = content.replace(/<\/?local-command-(stdout|stderr)>/g, '').trim();
    if (output.startsWith('Started a call')) this.hasStarted = true;
    else if (!this.hasStarted) this.endReason = output || 'Ta wersja Claude Code nie obsługuje rozmów głosowych.';
    else if (output.startsWith('Ended the call')) this.endReason = output;
  }

  private read(entry: Record<string, unknown>): VoiceCallMessage | null {
    if (entry.isSidechain === true) return null;
    const base = {
      id: typeof entry.uuid === 'string' ? entry.uuid : `voice-${String(entry.timestamp)}`,
      timestamp: Date.parse(String(entry.timestamp)) || Date.now(),
    };

    const talk = parseVoiceCallTalk(entry);
    if (talk) return { ...base, ...talk };

    if (entry.type === 'system') {
      if (entry.subtype === 'local_command' && typeof entry.content === 'string') this.readCommandOutput(entry.content);
      if (entry.subtype === 'informational' && typeof entry.content === 'string' && CALL_OVER.test(entry.content)) {
        this.endReason = entry.content;
      }
      return null;
    }

    const message = entry.message as { content?: unknown } | undefined;
    if (entry.type === 'user' && entry.isMeta !== true) {
      const isLocalCommand = typeof message?.content === 'string'
        && /^\s*<(local-command|command-)/.test(message.content);
      if (!isLocalCommand) this.working = true;
      return null;
    }
    if (entry.type === 'assistant' && Array.isArray(message?.content)) {
      const blocks = message.content as Array<{ type?: string; text?: string }>;
      this.working = blocks.some(block => block.type !== 'text');
      const text = blocks
        .filter(block => block.type === 'text' && block.text)
        .map(block => block.text)
        .join('\n\n')
        .trim();
      return text ? { ...base, role: 'assistant', text } : null;
    }
    return null;
  }
}

export class VoiceCall {
  private pid: number | null = null;
  private timer: number | null = null;
  private offset = 0;
  private startedAt = 0;
  private ended = false;
  private readonly onUnload = (): void => this.closeTerminal();
  private readonly transcript = new VoiceCallTranscript();

  constructor(
    private readonly options: VoiceCallOptions,
    private readonly callbacks: VoiceCallCallbacks,
  ) {}

  async start(): Promise<void> {
    this.offset = fs.statSync(this.options.sessionFile).size;
    this.pid = await launch(buildVoiceCallScript(this.options));
    if (this.ended) {
      this.closeTerminal();
      return;
    }
    this.startedAt = Date.now();
    this.timer = window.setInterval(() => this.poll(), POLL_MS);
    // Przeładowanie okna zostawia proces Obsidiana przy życiu, więc strażnik go nie zauważy.
    // Nie `beforeunload`: ono odpala też przy kliknięciu linku zewnętrznego i rozłączałoby rozmowę.
    if (isVoiceCallHidden(this.options.permissionMode)) window.addEventListener('pagehide', this.onUnload);
  }

  /** Claude wykonuje coś zleconego głosem; rozłączenie przerwałoby tę pracę. */
  get isWorking(): boolean {
    return this.transcript.isWorking;
  }

  hangUp(): void {
    this.finish(null);
  }

  private poll(): void {
    const running = this.pid !== null && isRunning(this.pid);
    this.readNew();
    if (this.transcript.isFinished || !running) {
      this.finish(this.transcript.endReason);
    } else if (
      !this.transcript.hasStarted
      && isVoiceCallHidden(this.options.permissionMode)
      && Date.now() - this.startedAt > HIDDEN_START_TIMEOUT_MS
    ) {
      this.finish('Rozmowa nie ruszyła. Tryb inny niż YOLO pokaże okno terminala z przyczyną.');
    }
  }

  private readNew(): void {
    let chunk: Buffer;
    try {
      const size = fs.statSync(this.options.sessionFile).size;
      if (size <= this.offset) return;
      const file = fs.openSync(this.options.sessionFile, 'r');
      try {
        chunk = Buffer.alloc(size - this.offset);
        const read = fs.readSync(file, chunk, 0, chunk.length, this.offset);
        chunk = chunk.subarray(0, read);
        this.offset += read;
      } finally {
        fs.closeSync(file);
      }
    } catch {
      return; // Plik chwilowo zajęty; następny odczyt weźmie to samo miejsce.
    }
    for (const message of this.transcript.push(chunk)) this.callbacks.onMessage(message);
  }

  private finish(reason: string | null): void {
    if (this.ended) return;
    this.ended = true;
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    window.removeEventListener('pagehide', this.onUnload);
    this.closeTerminal();
    this.callbacks.onEnd(reason);
  }

  private closeTerminal(): void {
    if (this.pid === null || !isRunning(this.pid)) return;
    execFile('taskkill.exe', ['/PID', String(this.pid), '/T', '/F'], { windowsHide: true }, () => undefined);
  }
}
