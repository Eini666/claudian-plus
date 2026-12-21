/**
 * Kwestia z rozmowy `/voice call`. CLI zapisuje ją w transkrypcie jako wpis
 * `system` / `voice_call_talk`, a nie jako zwykłą wiadomość użytkownika.
 */
export interface VoiceCallTalk {
  role: 'user' | 'assistant';
  text: string;
}

const TALK_PATTERN = /^\s*\[TALK FROM A VOICE CALL[^\]]*\]\s*(User|Claude) \(voice\):\s*([\s\S]+)$/;

export function parseVoiceCallTalk(
  entry: { type?: unknown; subtype?: unknown; content?: unknown },
): VoiceCallTalk | null {
  if (entry.type !== 'system' || entry.subtype !== 'voice_call_talk') return null;
  if (typeof entry.content !== 'string') return null;
  const match = entry.content.match(TALK_PATTERN);
  const text = match?.[2].trim();
  if (!match || !text) return null;
  return { role: match[1] === 'User' ? 'user' : 'assistant', text: `🎙️ ${text}` };
}
