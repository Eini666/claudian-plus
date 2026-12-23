# Claudian Plus

[English](README.md) | **Polski**

Fork wtyczki **[Claudian](https://github.com/YishenTu/claudian)** autorstwa Yishena Tu (licencja MIT)
— agent Claude Code w panelu bocznym Obsidiana, a vault jest jego katalogiem roboczym.

Rdzeń, architektura i większość kodu to praca autora oryginału. Claudian Plus dokłada warstwę,
która przydaje się przy codziennej pracy z Claude Code po polsku. Opis oryginalnej wtyczki:
[`README-upstream.md`](README-upstream.md). Baza: Claudian `2.2.6`.

> **Tak, jak jest.** To prywatny fork udostępniony grzecznościowo. Używam go codziennie na Windows,
> ale nie ma wsparcia ani harmonogramu wydań. Zgłoszenia i pomysły mile widziane; poprawek nie obiecuję.

## Czym różni się od oryginału

- Bazą jest Claudian `2.2.6` — nowszych zmian upstreamu tu nie ma, poza funkcjami przeniesionymi
  ręcznie (są w liście zmian).
- **Nie ma trybu Collab.** Upstream przeniósł go do osobnej wtyczki; Claudian Plus go nie zawiera.
- **Tylko Claude.** Od `1.1.0` bundel zawiera wyłącznie dostawcę Claude; Codex, OpenCode, Grok i Pi zostają
  w źródłach, ale nie trafiają do `main.js`.
- Prompt systemowy to pełny preset Claude Code zamiast własnego promptu wtyczki (niżej).

## Co dodaje

- **Pełny preset Claude Code** — wtyczka ładuje `CLAUDE.md` (globalny i projektowy), reguły
  z `.claude/rules/` i wybrany output style, tak jak CLI. Oryginał podaje własny prompt, który
  to wszystko zastępuje.
- **Polski interfejs.**
- **Limity planu 5h / 7d i zajętość kontekstu** w pasku pod polem wiadomości.
- **Steer, `/btw`, `/goal`** — wtrącenie w trakcie tury, pytanie poboczne bez psucia rozmowy,
  cel rozmowy.
- **Kafelki i wykresy `plus-ui`** — bloki kodu, które agent może wyrenderować jako elementy interfejsu.
- **Strony lokalne we wbudowanej przeglądarce** z przeładowaniem po zmianie pliku.
- **Archiwizacja rozmów.**
- **Projekty** — grupowanie rozmów w projekty na szerokiej liście sesji: + przy projekcie zaczyna w nim
  rozmowę, a rozmowy można przeciągać między projektami, „Sesjami” i „Przypiętymi”.
- **Czytanie innych rozmów** — agent widzi listę Twoich pozostałych rozmów i może je przeczytać
  (`list_sessions`, `read_session`), a `@` w polu wpisywania wskazuje mu konkretną rozmowę.
- **Awatar stanu** — widać, czy agent pracuje, czeka na odpowiedź, czy skończył; opcjonalnie
  okienko na pulpicie i sygnał na pasku zadań Windows, gdy Obsidian jest w tle.
- **Telegram i głosówki** — piszesz (albo mówisz) do agenta z telefonu, a poza domem dostajesz od niego
  głosówki po każdym etapie pracy.
- **Rozmowa głosowa** — przycisk słuchawki przy polu wiadomości (albo `/voice call`) łączy rozmowę
  głosową Claude Code na bieżącej sesji; przebieg pojawia się na czacie. Tylko Windows.
- **Sekcja „Dodatki” w ustawieniach** — nazwa asystenta, awatar, most Telegrama, przełącznik kont.

## Instalacja

Wtyczki nie ma w sklepie Obsidiana, ale nie trzeba niczego budować ani znać programowania.
Całość zajmuje około 15 minut. Opis dotyczy Windows.

**Będzie potrzebne:** [Obsidian](https://obsidian.md) w wersji 1.13 lub nowszej i płatne konto Claude
(Pro, Max lub wyższe; darmowy plan nie obejmuje Claude Code).

### Krok 1 — zainstaluj Claude Code

Wtyczka to okno do programu Claude Code, więc on musi być na komputerze.

1. Kliknij menu Start, wpisz **PowerShell** i otwórz go (zwykłe okno, nie „jako administrator”).
2. Wklej poniższą linię (prawy przycisk myszy wkleja) i naciśnij Enter:
   ```
   irm https://claude.ai/install.ps1 | iex
   ```
3. Poczekaj na komunikat o zakończeniu instalacji. **Zamknij to okno i otwórz PowerShell od nowa.**
4. Wpisz `claude` i naciśnij Enter. Otworzy się przeglądarka — zaloguj się na swoje konto Claude
   i zatwierdź dostęp. Gdy w PowerShellu pojawi się pole do pisania, logowanie się udało.
   Zamknij okno.

### Krok 2 — pobierz wtyczkę

1. Wejdź na stronę [Releases](https://github.com/Eini666/claudian-plus/releases/latest).
2. W sekcji **Assets** kliknij plik `claudian-plus-<wersja>.zip` i zapisz go.

### Krok 3 — wgraj wtyczkę do Obsidiana

1. Otwórz Obsidian i swój vault (sejf z notatkami).
2. Wejdź w *Ustawienia* (koło zębate w lewym dolnym rogu) → **Wtyczki społeczności**
   (*Community plugins*). Jeśli widzisz przycisk **Włącz wtyczki społeczności**
   (*Turn on community plugins*), kliknij go.
3. Obok napisu **Zainstalowane wtyczki** (*Installed plugins*) kliknij ikonę folderu.
   Otworzy się folder `plugins` w Eksploratorze Windows.
4. Rozpakuj do niego pobrany ZIP: kliknij go prawym przyciskiem → *Wyodrębnij wszystkie*
   i jako miejsce wskaż ten folder `plugins`. W środku ma powstać folder **`claudian-plus`**
   z trzema plikami: `main.js`, `manifest.json`, `styles.css`.
   Jeśli wyszedł podwójny folder (`claudian-plus\claudian-plus\…`), przenieś wewnętrzny poziom wyżej.
5. Wróć do Obsidiana i obok **Zainstalowane wtyczki** kliknij ikonę odświeżania (strzałki w kółku).
   Na liście pojawi się **Claudian Plus** — włącz przełącznik obok.

### Krok 4 — pierwsza rozmowa

Kliknij ikonę robota (*Open Claudian*) na lewym pasku albo naciśnij `Ctrl+P`, wpisz „Claudian” i wybierz *Open chat view*.
Panel otworzy się z boku. Napisz cokolwiek — jeśli agent odpowiada, wszystko działa.

Wtyczka sama znajduje Claude Code. Gdyby pisała, że go nie widzi: zamknij i otwórz Obsidiana
(musi wystartować już po instalacji z kroku 1).

### Aktualizacja do nowej wersji

Pobierz nowy ZIP (krok 2) i rozpakuj go w to samo miejsce, zastępując pliki. Potem wyłącz i włącz
wtyczkę albo uruchom Obsidiana ponownie. Rozmowy i ustawienia zostają — nie leżą w folderze wtyczki.

Chcesz aktualizacji automatycznych? Zainstaluj ze sklepu wtyczkę **BRAT**, w jej ustawieniach wybierz
*Add beta plugin* i wpisz `Eini666/claudian-plus`. BRAT sam zainstaluje i będzie aktualizował
Claudian Plus — wtedy kroki 2 i 3 możesz pominąć.

### Ważne: nie razem z Claudianem ze sklepu

**Nie włączaj Claudian Plus razem z Claudianem ze sklepu w tym samym vaulcie.** Obie wtyczki rejestrują
ten sam typ widoku i trzymają ustawienia oraz rozmowy w tym samym folderze `.claudian/` w vaulcie.
Wyłącz jedną, zanim włączysz drugą — rozmowy i ustawienia przejdą, bo leżą poza folderem wtyczki.

### Dla programistów — budowanie ze źródeł

```bash
git clone https://github.com/Eini666/claudian-plus.git
cd claudian-plus
npm install
npm run build
```

Wynik (`main.js`, `manifest.json`, `styles.css`) skopiuj do `<vault>/.obsidian/plugins/claudian-plus/`.
Do budowania potrzebny jest Node 24.

## Telegram i głosówki

### Konfiguracja krok po kroku

1. W Telegramie napisz do **@BotFather**, wyślij `/newbot`, nadaj nazwę i skopiuj token.
2. W Obsidianie: *Ustawienia → Claudian Plus → Dodatki → Most Telegrama*. Włącz most i wybierz
   tryb **„Wbudowany bot”**.
3. Wklej token w polu **„Token bota”**.
4. Kliknij **„Połącz telefon”** i w ciągu 120 s wyślij swojemu botowi 6-cyfrowy kod pokazany w ustawieniach.
5. **„Narzędzia głosu”** — przy każdym brakującym narzędziu kliknij **„Zainstaluj”**: Piper
   (~21 MB), głos wybrany w polu „Głos” (~60 MB), ffmpeg (~110 MB).
6. **„Wyślij głosówkę testową”** — na telefonie powinna przyjść głosówka.
7. **„Rozpoznawanie mowy”** (opcjonalnie, żeby mówić do agenta głosówkami) — wybierz model
   i kliknij **„Zainstaluj”**: whisper.cpp (~8 MB) i model — `large-v3-turbo` dokładny (~550 MB)
   albo `small` szybki (~180 MB). Wszystko działa lokalnie, nagrania nie wychodzą z komputera.

### Na co dzień

- **„wychodzę”** — tryb poza domem: wiadomości z telefonu trafiają do aktywnej karty, a agent
  wysyła głosówki po każdym etapie i w odpowiedzi na wiadomości.
- **„wróciłem”** — tryb domowy: agent pisze tylko na ekranie, bot nie przyjmuje poleceń.
- **„nowy temat: …”** — otwiera nową kartę (nową rozmowę) i wysyła tam resztę wiadomości.
- **Głosówki od Ciebie** — z zainstalowanym rozpoznawaniem mowy możesz mówić zamiast pisać.
  Bot odsyła usłyszany tekst („Przekazane do …: „…””), więc od razu widzisz, co zrozumiał.
  Komendy „wychodzę” i „wróciłem” działają też głosem.
- Wiadomości wysłane, gdy Obsidian był zamknięty dłużej niż 5 minut, nie są wykonywane —
  bot prosi o ponowne wysłanie.
- Bot działa tylko przy otwartym Obsidianie.
- Jeden bot = jeden program. Nie podłączaj tego samego bota do dwóch programów naraz —
  będą sobie zabierać wiadomości.

### Prywatność

- Token i id czatu leżą w `~/.claudian-plus/telegram.json`, **poza vaultem** — nie trafią do
  synchronizacji ani do repozytorium vaulta. Narzędzia głosu: `~/.claudian-plus/bin`.
- Bot odpowiada tylko sparowanemu czatowi prywatnemu; wiadomości z innych czatów ignoruje.
- Claude zostawia teksty głosówek w folderze mostu (domyślnie `~/.claudian-plus/most`).

### Co pobiera instalator

Wersje są przypięte, a każdy plik jest przyjmowany tylko przy zgodnym rozmiarze i sumie SHA-256.

| Narzędzie | Skąd | Licencja |
|---|---|---|
| Piper `2023.11.14-2` | GitHub `rhasspy/piper` (release) | MIT; w paczce espeak-ng — GPL-3.0 |
| Głosy `pl_PL-gosia`, `darkman`, `mc_speech` (medium) | Hugging Face `rhasspy/piper-voices` | zbiory danych CC0; modele dostrojone z angielskiego głosu `lessac` — licencję bazowego modelu sprawdź w `MODEL_CARD` |
| ffmpeg `9.0.2` essentials | GitHub `GyanD/codexffmpeg` (build gyan.dev) | GPL-3.0 |
| whisper.cpp `v1.9.2` (`whisper-bin-x64.zip`, ~8 MB) | GitHub `ggml-org/whisper.cpp` (release) | MIT |
| Modele Whisper `large-v3-turbo` q5_0 (~550 MB), `small` q5_1 (~180 MB) | Hugging Face `ggerganov/whisper.cpp` | MIT (wagi OpenAI Whisper) |

Szybkość rozpoznawania (pomiar na Ryzen 7 5800X, 16 wątków): głosówka 8 s → `large-v3-turbo`
ok. 8 s, `small` ok. 2,5 s, oba bezbłędnie po polsku. Na słabszym procesorze proporcjonalnie wolniej.

**Instalacja ręczna**, gdy pobieranie padnie: pobierz te same pliki i ułóż je tak:

```
~/.claudian-plus/bin/
  piper/                         ← zawartość folderu piper/ z piper_windows_amd64.zip (z piper.exe)
  ffmpeg/ffmpeg.exe              ← z folderu bin/ archiwum ffmpeg
  glosy/pl_PL-gosia-medium/      ← pl_PL-gosia-medium.onnx i pl_PL-gosia-medium.onnx.json
  whisper/                       ← zawartość folderu Release/ z whisper-bin-x64.zip (z whisper-cli.exe)
  modele-mowy/large-v3-turbo/ggml-large-v3-turbo-q5_0.bin
  modele-mowy/small/ggml-small-q5_1.bin
```

### Tryb „Zewnętrzny program”

Dla tych, którzy mają własnego asystenta z botem. Wskazujesz folder mostu, a program pisze do
niego pliki:

- `poza-domem` — flaga trybu poza domem (przełącza ją też przycisk w pasku wtyczki),
- `wiadomosc.txt` — wiadomość z telefonu; wtyczka zabiera ją i wstawia do aktywnej karty.

Wbudowany bot używa w tym folderze jeszcze `czeka` (znacznik czasu ostatniej głosówki —
następna wiadomość to odpowiedź na nią) oraz skrzynki `glosowka-<id>.txt` → `glosowka-<id>.wynik`
(tekst od Claude → wynik wysyłki). W trybie zewnętrznym wtyczka tej skrzynki nie obsługuje
i nie dokleja instrukcji o głosówkach — jeśli chcesz ich, Twój program może przejąć ten sam układ.

### Ograniczenia

- Głos (synteza i rozpoznawanie mowy) działa tylko na Windows x64.
- Bez zainstalowanego rozpoznawania mowy bot na głosówkę odpowiada „napisz tekstem”.

## Przełącznik kont Claude

Dla osób z kilkoma kontami Claude (np. prywatne i firmowe). Przełączasz konto jednym kliknięciem
w pasku, bez `claude auth logout` / `login`, a przy każdym koncie widzisz zużycie limitu 5 h i 7 dni,
także na tych, na których akurat nie jesteś. Domyślnie wyłączony. Pasek limitów działa bez niego.

### Włączenie

1. *Ustawienia → Claudian Plus → Dodatki* → włącz **„Przełącznik kont”**.
2. Zostaw włączone **„Uruchamiaj panel kont”**. Wtyczka sama zapisze lokalny panel kont
   w `~/.claudian-plus/accounts/` i uruchomi go razem z Obsidianem (adres `http://127.0.0.1:7788`).
   Panel wymaga **Node.js 20.11 lub nowszego** w PATH. Bez niego „Stan panelu” pokaże „Brak Node.js”.
3. **„Otwórz panel”** → **„Zapisz bieżące konto”**. To konto, na którym Claude Code jest teraz zalogowany.
4. **„Dodaj konto”** dla każdego kolejnego: podaj nazwę (np. `praca`), otwórz link **w oknie
   prywatnym** przeglądarki (Ctrl+Shift+N), zaloguj się na to konto, skopiuj kod ze strony i wklej go
   w panelu. Zwykłe okno zalogowałoby konto, które masz już otwarte na claude.ai.
5. Otwórz kartę czatu ponownie. Obok paska limitów pojawi się plakietka konta z menu przełączania.

**Nie używaj `claude auth logout` do dodawania kont.** Wylogowanie może unieważnić token konta,
którego kopię panel właśnie zapisał.

### Na co dzień

- **Przełączenie** — plakietka w pasku albo przycisk „przełącz” w panelu. Menu pokazuje zużycie
  każdego konta. Przy długiej rozmowie widzisz też koszt przełączenia: cache promptu jest osobny dla
  każdego konta, więc nowe konto zapisuje cały kontekst od nowa (ok. 12,5× drożej niż odczyt).
  Przy bardzo dużym kontekście lepiej zacząć nową rozmowę.
- **Auto-switch** (włączany w panelu, domyślnie wyłączony) — gdy aktywne konto przekroczy 90%
  limitu, panel przełącza na najmniej zużyte konto poniżej progu. Nie przełącza, jeśli okno 5 h
  odnowi się za kilka minut. Próg zmienisz w `~/.claude/accounts/.autoswitch.json`.
- **„zaloguj ponownie”** — logowanie konta żyje ok. 4 tygodni od zalogowania. Gdy wygaśnie, panel
  pokaże przycisk i poprowadzi przez to samo okno prywatne i kod.
- Panel działa, dopóki działa Obsidian. Chcesz go mieć zawsze, także dla samego CLI? Wyłącz
  „Uruchamiaj panel kont” i dodaj zadanie autostartu (Windows, PowerShell):

```powershell
$dir = "$env:USERPROFILE\.claudian-plus\accounts"
$action = New-ScheduledTaskAction -Execute 'C:\Program Files\nodejs\node.exe' `
  -Argument 'accounts.mjs serve 7788' -WorkingDirectory $dir
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
Register-ScheduledTask -TaskName 'Konta Claude Code' -Action $action -Trigger $trigger
```

### Bezpieczeństwo

- `~/.claude/accounts/` zawiera **jawne tokeny logowania** każdego konta. Traktuj ten folder jak
  hasło: nie wrzucaj go do repozytorium, synchronizacji ani niezaszyfrowanej kopii w chmurze.
- Panel nasłuchuje tylko na `127.0.0.1` i odrzuca żądania ze stron innych niż sam panel i Obsidian.
  Przeglądarka dostaje adresy e-mail i procenty, tokeny nie opuszczają panelu.
- Przed każdym przełączeniem panel robi kopię plików logowania do `~/.claude/accounts/.backup/`.
- To narzędzie do **własnych** kont, za które płacisz, a nie do obchodzenia limitów.

### Ograniczenia

- Windows: testowane. Linux: powinien działać, nietestowany. **macOS: nie działa** — Claude Code
  trzyma tam logowanie w Keychainie, nie w pliku.
- Panel jest tylko po polsku.
- Wygasły token zwraca błąd `429`, nie `401` — jeśli panel pisze „token wygasł”, zaloguj konto ponownie.
- Endpoint limitów ma ostry rate limit. Panel trzyma odczyty w pamięci podręcznej i pyta tylko wtedy,
  gdy jest widoczny.

## Bezpieczeństwo

- Linki w odpowiedziach agenta otwierają tylko `http(s)`, `mailto:` i `obsidian://open`; linki `file:`
  i schematy innych aplikacji są blokowane, zamiast trafiać do systemu.
- Strona lokalna otwarta we wbudowanej przeglądarce wczytuje pliki tylko z własnego folderu projektu
  (najbliższy folder z `.git`, `package.json` albo vaultem); `.env`, `.ssh`, pliki z poświadczeniami
  i folder danych Claudian Plus nie są nigdy udostępniane.
- Bot Telegrama paruje się tylko jednorazowym 6-cyfrowym kodem z ustawień; wiadomości wysłane przed
  rozpoczęciem parowania są pomijane.
- Panel „Środowisko” nie nadpisuje pliku `settings.json` Claude Code, którego nie umie odczytać;
  przed pierwszą zmianą w sesji zostawia kopię `.claudian-bak`.

## Lista zmian

Od `1.0.0` Claudian Plus ma własne numery wersji. Wcześniejsze wydania miały numery `2.2.6-plus.N`.

**1.6.1** (2026-12-23):
- Przewijanie w trakcie odpowiedzi: widok jedzie za tekstem, aż Twoje pytanie dojdzie do górnej krawędzi,
  potem stoi i czytasz w swoim tempie. Strzałka w dół po prawej włącza podążanie do końca odpowiedzi.
- Niewysłany tekst, obrazki i długie wklejki zostają przy swojej rozmowie i wracają po jej otwarciu, także
  po zamknięciu karty (do zamknięcia Obsidiana).
- Zamknięcie albo przeładowanie Obsidiana kończy procesy Claude Code, także te z zadaniami w tle.
- Agent w tle nie wisi już jako „działa” po przerwaniu tury.
- Obrazek w odpowiedzi nie zawiesza rozmowy, a link z aliasem nie rozwala tabeli.
- Auto-archiwizacja pomija rozmowy należące do projektów.
- Kliknięcie linku w trakcie rozmowy głosowej nie powinno już jej rozłączać.

**1.6.0** (2026-12-21):
- Rozmowa głosowa z Claude: przycisk słuchawki zaczyna i kończy rozmowę na bieżącej sesji (też `/voice call`
  i `/voice hangup`). Obie strony rozmowy widać na czacie na żywo i po ponownym otwarciu sesji.
- Rozmowę prowadzi sam Claude Code w osobnym terminalu. W trybie YOLO terminal jest ukryty, w pozostałych
  widoczny, bo tam odpowiada się na pytania o zgodę. Zamknięcie Obsidiana kończy ukrytą rozmowę.
- Wymaga Windows, aktualnego Claude Code (`claude update`), logowania kontem Claude i mikrofonu. Funkcja
  Claude Code jest w fazie beta. Dźwięk przetwarza Anthropic, nie wtyczka; głosy są wbudowane w usługę.
- Rozmowa może zacząć się po angielsku: powiedz „mów po polsku” albo ustaw język mówiony na claude.ai.

**1.5.0** (2026-12-20):
- Więcej miejsca na listę sesji: New / Search / Archive to ikony w jednym rzędzie na górze, a stan rozmowy
  mieści się w jednym wierszu (tytuł · kontekst % · agenci · pliki) z cienką linią postępu.
- Kliknięcie w wiersz stanu otwiera szczegóły (kontekst, agenci w tle, zmienione pliki) jako nakładkę,
  lista nie zjeżdża w dół. Zamyka ją kliknięcie obok albo Escape.
- Pinned i Projekty zwijają się kliknięciem w nagłówek; stan jest zapamiętany dla vaulta.

**1.4.0** (2026-12-20):
- Tytuły sesji znowu działają: tytuł AI po 1., 3. i 15. turze w formie „Temat - czynność”; domyślny model
  tytułów to `claude-haiku-5-5` (Haiku 4.5 wycofany). Naprawiony wyścig z zapisem końca tury, przez który
  żaden tytuł nie powstawał. Ręczna zmiana nazwy blokuje automat, ↻ go zdejmuje; „Regenerate title”
  w menu każdej sesji. Błąd generowania zostaje w metadanych sesji.
- Lista sesji w grupach czasowych (Dziś / Wczoraj / Ten tydzień / Wcześniej), pod tytułem godzina i projekt,
  kolory stanów: pracuje, czeka, padła.
- Przypięte sesje i projekty jako pigułki; pigułka projektu filtruje listę. Projekt dostaje kolor
  („Kolor…” w menu pigułki, 8 barw) widoczny jako kreska przy jego sesjach.
- Pasek stanu na górze listy: tytuł bieżącej rozmowy, kontekst %, agenci w tle, zmienione pliki;
  po rozwinięciu pasek kontekstu, agenci z czasem pracy i pliki z +/− (klik otwiera plik).

**1.3.2** (2026-12-13):
- Linia CLI „stop hook problem · ctrl+o to see” nie straszy już ostrzeżeniem. Claude Code wysyła ją także
  przy celowej blokadzie hooka JSON-em `decision: block` (kod wyjścia 0), a Ctrl+O w Obsidianie nie działa.
  Teraz to informacja „Hook zablokował”, tak jak blokada kodem 2.

**1.3.1** (2026-12-08):
- Hook, który blokuje celowo (kod wyjścia 2, np. hook Stop odsyłający uwagę modelowi), pokazuje się jako
  informacja „Hook zablokował”, a nie ostrzeżenie „Hook padł”. Prawdziwe awarie zostają ostrzeżeniem.

**1.3.0** (2026-12-06):
- Pigułka zadań w tle obok przełącznika konta: ile zadań pracuje w tle i ile wybudzeń jest zaplanowanych.
  Po kliknięciu karty z czasem, tokenami, liczbą narzędzi, jednolinijkowym postępem i podagentami;
  zatrzymanie jednego zadania albo wszystkich. Zaplanowane wybudzenia (`/loop`, cron) z czytelnym opisem
  harmonogramu. Zakończone zadania widać jeszcze przez 2 minuty.
- Agenci w tle piszą jednolinijkowy postęp (`agentProgressSummaries`; pisze go mały, szybki model).

**1.2.0** (2026-12-06):
- Padnięty hook widać w rozmowie: nazwa, kod wyjścia i treść błędu (dotąd we wtyczce był niewidoczny,
  pokazywał go tylko terminal).
- W rozmowie pojawiają się komunikaty samego Claude Code: ostrzeżenia i uwagi pętli sesji, pilne
  powiadomienia.
- Podczas kompresji kontekstu wskaźnik mówi, że trwa kompresja, zamiast losowego tekstu; nieudana
  kompresja pokazuje przyczynę.
- Gdy model odmówi i tura przejdzie na model zapasowy, rozmowa mówi, z którego na który.
- Lista komend `/` odświeża się w trakcie sesji, więc widać skille z serwerów MCP (`serwer:skill`).
- Trwały dymek, gdy Claude Code nie zapisał rozmowy z powodu pełnego dysku.
- Claude Agent SDK `0.3.322` → `0.3.337`.

**1.1.0** (2026-11-28):
- Podgląd obrazka z przybliżaniem i przesuwaniem (kółko myszy, szczypanie, podwójny klik, przeciąganie,
  `+` / `-` / `0`, strzałki); podgląd otwierają też obrazki w odpowiedziach (port z upstream `2.3.48`).
- Zadania pomocnicze (tytuły, podpowiedzi) nie mogą już wywoływać narzędzi MCP (port z upstream `2.3.48`).
- Claude Agent SDK `0.3.226` → `0.3.322`.
- Przełącznik kont: gdy Claude Code odmówi tury z powodu limitu planu, wtyczka przełącza na wolne konto
  i wznawia turę; agenci w tle czekają na reset zamiast kończyć się błędem.
- Telegram: własna komenda głosu w `~/.claudian-plus/glos.json` (`{tekst}`, `{wav}`) zamiast wbudowanych
  głosów Pipera; przełącznik „poza domem” dociera do kart w trakcie pracy i z agentami w tle.
- Obrazki ze zdalnych adresów w odpowiedziach są pokazywane jako link i nie ładują się same.
- Most Telegrama: utrata blokady pokazuje komunikat i ponawia próbę co 30 s.
- W bundlu tylko dostawca Claude (`main.js` 3,4 → 3,1 MB).

**1.0.0** (2026-11-11) — ten sam kod co `2.2.6-plus.10`, z nowym numerem: poprawki bezpieczeństwa
opisane wyżej, nowsze `zod` i `@modelcontextprotocol/sdk`, usunięty Collab (`main.js` 5,7 → 3,4 MB).

Przed 1.0:
- `plus.9` — czytanie innych rozmów (`list_sessions`, `read_session`) i wzmianki `@` o rozmowach
- `plus.8` — projekty na liście sesji
- `plus.7` — panel modelu i myślenia
- `plus.6` — zwijanie przerwanych tur
- `plus.5` — menu trybów uprawnień (Auto / Ręczny / Akceptuj edycje / YOLO / Plan)
- `plus.4` — pasek limitów od razu pokazuje wyczerpanie, karta „wznowię o”
- `plus.3` — zadania w tle przeżywają pulę procesów
- `plus.2` — przełącznik kont w paczce
- `plus.1` — pierwsze wydanie: ustawienia „Dodatki”, Telegram z głosówkami, lokalna transkrypcja

## Wymagania

- Obsidian desktop (Windows, macOS, Linux), wersja 1.13.0 lub nowsza
- [Claude Code CLI](https://docs.claude.com/en/docs/claude-code) zainstalowany i zalogowany
- Płatne konto Claude (Pro, Max lub wyższe)
- Node 24 tylko do budowania ze źródeł (gotowa paczka go nie wymaga)
- Głosówki: Windows x64
- Rozmowa głosowa: Windows, aktualny Claude Code zalogowany kontem Claude, mikrofon
- Przełącznik kont: Node.js 20.11+ w PATH, Windows (Linux nietestowany, macOS nie)

Dodatki Claudian Plus są testowane tylko na Windows; funkcje głosowe wymagają Windows x64.

## Licencja

MIT — jak oryginał. Patrz [`LICENSE`](LICENSE). Kod zewnętrzny w `src/vendor/` ma własne licencje
w swoich folderach. Narzędzia głosu nie są częścią paczki — pobiera je instalator, każde na
własnej licencji (tabela wyżej).
