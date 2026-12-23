# Claudian Plus

**English** | [Polski](README.pl.md)

A fork of **[Claudian](https://github.com/YishenTu/claudian)** by Yishen Tu (MIT license) — a
Claude Code agent in the Obsidian sidebar, with your vault as its working directory.

The core, the architecture and most of the code are the original author's work. Claudian Plus adds
a layer that helps in day-to-day work with Claude Code. Original plugin description:
[`README-upstream.md`](README-upstream.md). Base: Claudian `2.2.6`.

> **As-is.** This is a private fork shared as a courtesy. It is used daily on Windows, but there is
> no support and no release schedule. Issues and suggestions are welcome; fixes are not promised.

## Differences from the original

- Based on Claudian `2.2.6` — newer upstream changes are not included, except features ported by hand
  (listed in the changelog).
- **Collab mode is removed.** Upstream moved it to a separate plugin; Claudian Plus does not ship it.
- **Claude only.** Since `1.1.0` the build contains only the Claude provider; Codex, OpenCode, Grok and Pi
  stay in the source but are not bundled.
- The system prompt is Claude Code's full preset instead of the plugin's own (see below).

## What it adds

- **Full Claude Code preset** — the plugin loads `CLAUDE.md` (global and project), rules from
  `.claude/rules/` and your selected output style, just like the CLI. The original passes its own
  prompt, which replaces all of that.
- **Polish interface** (English stays available).
- **Plan limits 5h / 7d and context usage** in the bar below the message field.
- **Steer, `/btw`, `/goal`** — interject during a turn, ask a side question without derailing the
  conversation, set a goal for the conversation.
- **`plus-ui` tiles and charts** — code blocks the agent can render as interface elements.
- **Local pages in the built-in browser**, reloaded when the file changes.
- **Conversation archiving.**
- **Projects** — group conversations into projects in the wide session list: + next to a project starts a
  conversation in it, and you can drag conversations between projects, Sessions and Pinned.
- **Reading other sessions** — the agent can list your other conversations and read them (`list_sessions`,
  `read_session`), and `@` in the composer lets you point it at a specific conversation.
- **Status avatar** — see whether the agent is working, waiting for you or done; optionally a
  desktop window and a Windows taskbar signal while Obsidian is in the background.
- **Telegram and voice messages** — message (or talk to) the agent from your phone; when you are away, it
  sends you voice messages after each stage of work.
- **Voice calls** — the phone button next to the message box (or `/voice call`) starts a Claude Code voice
  call on the current session; the talk shows up in the chat. Windows only.
- **"Extras" section in settings** — assistant name, avatar, Telegram bridge, account switcher.

## Installation

The plugin is not in the Obsidian community store, but you don't need to build anything or know how
to code. It takes about 15 minutes. The steps below are for Windows.

**You need:** [Obsidian](https://obsidian.md) 1.13 or newer and a paid Claude account (Pro, Max or
higher; the free plan does not include Claude Code).

### Step 1 — install Claude Code

The plugin is a window into the Claude Code program, so it has to be on your computer.

1. Open the Start menu, type **PowerShell** and open it (a normal window, not "as administrator").
2. Paste the line below (right-click pastes) and press Enter:
   ```
   irm https://claude.ai/install.ps1 | iex
   ```
3. Wait until it says the installation is finished. **Close the window and open PowerShell again.**
4. Type `claude` and press Enter. A browser opens — sign in to your Claude account and approve access.
   When PowerShell shows a text box to type in, you are signed in. Close the window.

### Step 2 — download the plugin

1. Go to the [Releases](https://github.com/Eini666/claudian-plus/releases/latest) page.
2. Under **Assets**, click `claudian-plus-<version>.zip` and save it.

### Step 3 — put the plugin into Obsidian

1. Open Obsidian and your vault.
2. Go to *Settings* (gear icon, bottom left) → **Community plugins**. If you see
   **Turn on community plugins**, click it.
3. Next to **Installed plugins**, click the folder icon. Windows Explorer opens the `plugins` folder.
4. Extract the downloaded ZIP into it: right-click the ZIP → *Extract All* and choose that `plugins`
   folder. Inside, there must be a **`claudian-plus`** folder with three files: `main.js`,
   `manifest.json`, `styles.css`. If you end up with a double folder (`claudian-plus\claudian-plus\…`),
   move the inner one up a level.
5. Back in Obsidian, click the refresh icon next to **Installed plugins**. **Claudian Plus** shows up
   in the list — turn on its switch.

### Step 4 — first conversation

Click the robot icon (*Open Claudian*) in the left ribbon, or press `Ctrl+P`, type "Claudian" and pick *Open chat view*. The panel
opens on the side. Type anything — if the agent replies, everything works.

The plugin finds Claude Code by itself. If it says it can't: close and reopen Obsidian (it has to
start after the installation from step 1).

### Updating

Download the new ZIP (step 2) and extract it to the same place, replacing the files. Then turn the
plugin off and on, or restart Obsidian. Conversations and settings stay — they are not in the plugin
folder.

Want automatic updates? Install **BRAT** from the community store, choose *Add beta plugin* in its
settings and enter `Eini666/claudian-plus`. BRAT installs and updates Claudian Plus for you — then
you can skip steps 2 and 3.

### Important: not together with Claudian from the store

**Do not enable Claudian Plus together with Claudian from the store in the same vault.** Both plugins
register the same view type and keep settings and conversations in the same `.claudian/` folder in
the vault. Disable one before enabling the other — conversations and settings carry over, because
they live outside the plugin folder.

### For developers — building from source

```bash
git clone https://github.com/Eini666/claudian-plus.git
cd claudian-plus
npm install
npm run build
```

Copy the output (`main.js`, `manifest.json`, `styles.css`) to `<vault>/.obsidian/plugins/claudian-plus/`.
Building needs Node 24.

## Telegram and voice messages

### Step-by-step setup

1. In Telegram, message **@BotFather**, send `/newbot`, give it a name and copy the token.
2. In Obsidian: *Settings → Claudian Plus → Extras → Telegram bridge*. Enable the bridge and choose
   the **"Built-in bot"** mode.
3. Paste the token into **"Bot token"**.
4. Click **"Connect phone"** and send your bot the 6-digit code shown in settings within 120 s.
5. **"Voice tools"** — click **"Install"** for each missing tool: Piper (~21 MB), the voice selected
   in "Voice" (~60 MB), ffmpeg (~110 MB).
6. **"Send a test voice message"** — a voice message should arrive on your phone.
7. **"Speech recognition"** (optional, to talk to the agent with voice messages) — pick a model and
   click **"Install"**: whisper.cpp (~8 MB) and the model — `large-v3-turbo` accurate (~550 MB) or
   `small` fast (~180 MB). Everything runs locally; recordings never leave your computer.

### Day to day

The bot commands and replies are currently in **Polish**:

- **„wychodzę”** ("I'm leaving") — away mode: messages from your phone go to the active tab, and the
  agent sends voice messages after each stage and in reply to your messages.
- **„wróciłem”** ("I'm back") — home mode: the agent writes on screen only, the bot does not accept
  commands.
- **„nowy temat: …”** ("new topic: …") — opens a new tab (a new conversation) and sends the rest of
  the message there.
- **Your voice messages** — with speech recognition installed you can talk instead of typing. The
  bot sends back what it heard ("Przekazane do …: „…”"), so you see right away what it understood.
  The „wychodzę” and „wróciłem” commands work by voice too.
- Messages sent while Obsidian was closed for more than 5 minutes are not executed — the bot asks
  you to send them again.
- The bot only works while Obsidian is open.
- One bot = one program. Do not connect the same bot to two programs at once — they will steal each
  other's messages.

### Privacy

- The token and chat id live in `~/.claudian-plus/telegram.json`, **outside the vault** — they will
  not end up in sync or in your vault repository. Voice tools: `~/.claudian-plus/bin`.
- The bot answers only the paired private chat; messages from other chats are ignored.
- Claude leaves voice message texts in the bridge folder (default `~/.claudian-plus/most`).

### What the installer downloads

Versions are pinned, and each file is accepted only if its size and SHA-256 match.

| Tool | Source | License |
|---|---|---|
| Piper `2023.11.14-2` | GitHub `rhasspy/piper` (release) | MIT; bundled espeak-ng — GPL-3.0 |
| Voices `pl_PL-gosia`, `darkman`, `mc_speech` (medium) | Hugging Face `rhasspy/piper-voices` | CC0 datasets; models fine-tuned from the English `lessac` voice — check the base model license in `MODEL_CARD` |
| ffmpeg `9.0.2` essentials | GitHub `GyanD/codexffmpeg` (gyan.dev build) | GPL-3.0 |
| whisper.cpp `v1.9.2` (`whisper-bin-x64.zip`, ~8 MB) | GitHub `ggml-org/whisper.cpp` (release) | MIT |
| Whisper models `large-v3-turbo` q5_0 (~550 MB), `small` q5_1 (~180 MB) | Hugging Face `ggerganov/whisper.cpp` | MIT (OpenAI Whisper weights) |

Recognition speed (measured on a Ryzen 7 5800X, 16 threads): an 8 s voice message → `large-v3-turbo`
about 8 s, `small` about 2.5 s, both flawless in Polish. On a slower CPU it is proportionally slower.

**Manual installation**, if the download fails: get the same files and arrange them like this:

```
~/.claudian-plus/bin/
  piper/                         ← contents of the piper/ folder from piper_windows_amd64.zip (with piper.exe)
  ffmpeg/ffmpeg.exe              ← from the bin/ folder of the ffmpeg archive
  glosy/pl_PL-gosia-medium/      ← pl_PL-gosia-medium.onnx and pl_PL-gosia-medium.onnx.json
  whisper/                       ← contents of the Release/ folder from whisper-bin-x64.zip (with whisper-cli.exe)
  modele-mowy/large-v3-turbo/ggml-large-v3-turbo-q5_0.bin
  modele-mowy/small/ggml-small-q5_1.bin
```

### "External program" mode

For people who already have their own assistant with a bot. You point to a bridge folder, and the
program writes files there:

- `poza-domem` — the away-mode flag (the button in the plugin bar toggles it too),
- `wiadomosc.txt` — a message from the phone; the plugin picks it up and inserts it into the
  active tab.

The built-in bot also uses `czeka` in that folder (timestamp of the last voice message — the next
message is a reply to it) and the `glosowka-<id>.txt` → `glosowka-<id>.wynik` outbox (text from Claude
→ send result). In external mode the plugin does not handle that outbox and does not add the voice
instructions — if you want them, your program can adopt the same layout.

### Limitations

- Voice (synthesis and speech recognition) works on Windows x64 only.
- Without speech recognition installed, the bot replies to a voice message with "write it as text".
- Voices and bot texts are Polish.

## Claude account switcher

For people with several Claude accounts (e.g. personal and work). Switch accounts with one click in
the bar, without `claude auth logout` / `login`, and see the 5h and 7d usage of every account — also
the ones you are not on right now. Off by default. The limits bar works without it.

### Setup

1. *Settings → Claudian Plus → Extras* → enable **"Account switcher"**.
2. Leave **"Start the accounts panel"** on. The plugin writes a local accounts panel to
   `~/.claudian-plus/accounts/` and starts it with Obsidian (at `http://127.0.0.1:7788`).
   The panel needs **Node.js 20.11 or newer** on PATH; without it "Panel status" shows "Node.js not found".
3. **"Open panel"** → **"Zapisz bieżące konto"** ("Save current account") — the account Claude Code
   is logged in to right now.
4. **"Dodaj konto"** ("Add account") for each additional one: enter a name (e.g. `work`), open the
   link **in a private browser window** (Ctrl+Shift+N), log in to that account, copy the code from the
   page and paste it into the panel. A normal window would approve the account already open on claude.ai.
5. Reopen the chat tab — an account badge with a switch menu appears next to the limits bar.

**Do not use `claude auth logout` to add accounts** — logging out can invalidate the token of the
account the panel has just saved.

### Day to day

- **Switching** — the badge in the bar or the "przełącz" button in the panel. The menu shows each
  account's usage. In a long conversation it also shows the switch cost: the prompt cache is separate
  per account, so the new account writes the whole context again (about 12.5× the price of a cache
  read). With a very large context, starting a new conversation is cheaper.
- **Auto-switch** (enabled in the panel, off by default) — when the active account goes above 90% of a
  limit, the panel switches to the least used account below the threshold. It waits instead when the
  5h window resets within minutes. Change the threshold in `~/.claude/accounts/.autoswitch.json`.
- **"zaloguj ponownie"** ("log in again") — a login lives about 4 weeks from logging in. When it
  expires, the panel shows the button and walks you through the same private window + code.
- The panel runs while Obsidian runs. Want it always on, also for the plain CLI? Turn off
  "Start the accounts panel" and add a logon task (Windows, PowerShell):

```powershell
$dir = "$env:USERPROFILE\.claudian-plus\accounts"
$action = New-ScheduledTaskAction -Execute 'C:\Program Files\nodejs\node.exe' `
  -Argument 'accounts.mjs serve 7788' -WorkingDirectory $dir
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
Register-ScheduledTask -TaskName 'Claude Code accounts' -Action $action -Trigger $trigger
```

### Security

- `~/.claude/accounts/` holds **plain-text login tokens** of every account. Treat it like a password:
  keep it out of repositories, sync and unencrypted cloud backups.
- The panel listens on `127.0.0.1` only and rejects requests from pages other than the panel itself
  and Obsidian. The browser gets e-mail addresses and percentages; tokens never leave the panel.
- Before every switch the panel backs up the login files to `~/.claude/accounts/.backup/`.
- This is a tool for **your own** accounts that you pay for, not for getting around limits.

### Limitations

- Windows: tested. Linux: should work, untested. **macOS: does not work** — Claude Code keeps the
  login in the Keychain there, not in a file.
- The panel UI is in Polish only.
- An expired token returns `429`, not `401` — if the panel says the token expired, log the account in again.
- The usage endpoint is strictly rate-limited; the panel caches readings and only asks while it is visible.

## Security

- Links in the agent's replies open only `http(s)`, `mailto:` and `obsidian://open`; `file:` links and
  other app schemes are blocked instead of being handed to the system.
- A local page opened in the built-in browser can load files only from its own project folder
  (nearest folder with `.git`, `package.json` or a vault); `.env`, `.ssh`, credential files and the
  Claudian Plus data folder are never served.
- The Telegram bot pairs only with a one-time 6-digit code shown in settings; messages sent before
  pairing started are ignored.
- The "Environment" panel never overwrites a Claude Code `settings.json` it cannot read; it keeps a
  `.claudian-bak` copy before the first change in a session.

## Changelog

Claudian Plus has its own version numbers since `1.0.0`. Earlier releases were numbered `2.2.6-plus.N`.

**1.6.1** (2026-12-23):
- Scrolling during a reply: the view follows the text until your prompt reaches the top, then stays put so you
  can read. The down arrow on the right follows the reply to the end.
- Unsent text, images and long pastes stay with their conversation and return when you open it again, also
  after closing the tab (until Obsidian is closed).
- Closing or reloading Obsidian ends Claude Code processes, including those with background tasks.
- A background agent no longer stays "running" after you interrupt a turn.
- An image in a reply no longer stalls the chat, and a link with an alias no longer breaks a table.
- Auto-archive skips conversations that belong to a project.
- Clicking a link during a voice call should no longer end the call.

**1.6.0** (2026-12-21):
- Voice calls with Claude: the phone button starts and ends a call on the current session (also `/voice call`
  and `/voice hangup`). Both sides of the call show in the chat live and after reopening the session.
- Claude Code itself runs the call in a separate terminal. In YOLO mode the terminal is hidden; in other modes
  it is visible, because that is where you answer permission prompts. Closing Obsidian ends a hidden call.
- Needs Windows, an up-to-date Claude Code (`claude update`), a Claude account login and a microphone. The
  Claude Code feature is in beta. Audio is processed by Anthropic, not by the plugin; voices are built in.
- Labels and notices of this feature are in Polish.

**1.5.0** (2026-12-20):
- More room for the session list: New / Search / Archive are icons in one row at the top, and the
  conversation status is a single line (title · context % · agents · files) with a thin progress line.
- Clicking the status line opens the details (context, background agents, changed files) as an overlay,
  so the list no longer jumps down. Click outside or press Escape to close it.
- Pinned and Projects collapse with a click on their header; the state is remembered per vault.

**1.4.0** (2026-12-20):
- Session titles work again: AI titles after the 1st, 3rd and 15th turn in the form "Topic - action"; the
  default title model is `claude-haiku-5-5` (Haiku 4.5 is gone). Fixed a race with the end-of-turn save that
  stopped every title. Renaming a session by hand locks it, ↻ unlocks it; "Regenerate title" in every
  session's menu. A failed generation is kept in the session metadata.
- Session list grouped by time (Today / Yesterday / This week / Earlier), with time and project under the
  title and colours for working / waiting / failed sessions.
- Pinned sessions and projects as pills; a project pill filters the list. Projects get a colour
  ("Kolor…" in the pill menu, 8 colours) shown as a stripe next to their sessions.
- Status strip at the top of the list: current conversation title with context %, background agents and
  changed files; expand for the context bar, agents with run time and files with +/- (click opens the file).
- New panel labels (time groups, colour menu) are in Polish.

**1.3.2** (2026-12-13):
- The CLI line "stop hook problem · ctrl+o to see" no longer shows as a warning. Claude Code sends it also
  when a hook blocks on purpose with JSON `decision: block` (exit code 0), and Ctrl+O does not exist in
  Obsidian. It now shows as the informational "Hook zablokował" notice, like a block with exit code 2.

**1.3.1** (2026-12-08):
- A hook that blocks on purpose (exit code 2, e.g. a Stop hook sending feedback to the model) now shows
  as an informational notice instead of the failed-hook warning. Real failures keep the warning.

**1.3.0** (2026-12-06):
- Background work pill next to the account switcher: how many tasks run in the background and how many
  wake-ups are scheduled. Click it for cards with time, tokens, tool count, a one-line progress note and
  sub-agents; stop one task or all of them. Scheduled wake-ups (`/loop`, cron) are listed with a
  readable schedule. Finished tasks stay visible for 2 minutes.
- Background agents write a one-line progress note (`agentProgressSummaries`; a small, fast model writes it).

**1.2.0** (2026-12-06):
- A failed hook shows in the conversation with its name, exit code and error output (until now it was
  invisible in the plugin; the terminal showed it).
- Claude Code's own status lines show in the conversation: warnings and notices from the session loop,
  urgent notifications.
- While the context is being compacted, the indicator says so instead of a random phrase; a failed
  compaction shows its reason.
- When the model refuses and the turn moves to a fallback model, the conversation says from which model
  to which.
- The slash command list refreshes during the session, so skills from MCP servers (`server:skill`) appear.
- A persistent notice when Claude Code could not save the conversation because the disk was full.
- Claude Agent SDK `0.3.322` → `0.3.337`.

**1.1.0** (2026-11-28):
- Image preview zooms and pans (mouse wheel, pinch, double-click, drag, `+` / `-` / `0`, arrow keys);
  images in replies open the preview too (ported from upstream `2.3.48`).
- Helper tasks (titles, suggestions) can no longer call MCP tools (ported from upstream `2.3.48`).
- Claude Agent SDK `0.3.226` → `0.3.322`.
- Account switcher: when Claude Code refuses a turn over the plan limit, the plugin switches to a free
  account and resumes the turn; background agents wait for the reset instead of failing.
- Telegram: your own voice command in `~/.claudian-plus/glos.json` (`{tekst}`, `{wav}`) instead of the
  bundled Piper voices; the "away" switch reaches tabs that are working or have background agents.
- Images from remote URLs in replies are shown as links and are not loaded by themselves.
- Telegram bridge: a lost lock shows a message and retries every 30 s.
- Only the Claude provider is bundled (`main.js` 3.4 → 3.1 MB).

**1.0.0** (2026-11-11) — the same code as `2.2.6-plus.10`, renumbered:
security fixes listed above, updated `zod` and `@modelcontextprotocol/sdk`, Collab removed
(`main.js` 5.7 → 3.4 MB).

Before 1.0:
- `plus.9` — reading other conversations (`list_sessions`, `read_session`) and `@` mentions of conversations
- `plus.8` — projects in the session list
- `plus.7` — model and thinking panel
- `plus.6` — collapsing interrupted turns
- `plus.5` — permission mode menu (Auto / Manual / Accept edits / YOLO / Plan)
- `plus.4` — plan limit bar shows the limit right away, "resume at" card
- `plus.3` — background tasks survive the process pool
- `plus.2` — account switcher in the package
- `plus.1` — first release: Extras settings, Telegram with voice messages, local transcription

## Requirements

- Obsidian desktop (Windows, macOS, Linux), version 1.13.0 or newer
- [Claude Code CLI](https://docs.claude.com/en/docs/claude-code) installed and logged in
- A paid Claude account (Pro, Max or higher)
- Node 24 only to build from source (the ready-made package doesn't need it)
- Voice messages: Windows x64
- Voice calls: Windows, an up-to-date Claude Code logged in with a Claude account, a microphone
- Account switcher: Node.js 20.11+ on PATH, Windows (Linux untested, macOS no)

Claudian Plus additions are tested on Windows only; voice features require Windows x64.

## License

MIT — like the original. See [`LICENSE`](LICENSE). Third-party code in `src/vendor/` has its own
licenses in its folders. Voice tools are not part of the package — the installer downloads them,
each under its own license (table above).
