# Token-chan

English · [Русский](README.ru.md) · [Español](README.es.md) · [日本語](README.ja.md) · [中文](README.zh.md)

<p align="center">
  <img src="docs/token-chan.gif" width="560" alt="Token-chan: an animated pink neko girl drawn in terminal character cells">
</p>
<p align="center"><sub>Drawn by the plugin's own code, frame by frame, the way a terminal shows her.</sub></p>

A plugin for Claude Code: a kawaii neko girl who lives above the prompt and
helps you spend fewer tokens. She says when a session gets heavy or the prompt
cache has gone cold, compacts the conversation before the cache expires where
Claude Code does not do it itself, and shows what compacting saved you, with a
chart.

She is drawn in the terminal's own character cells and animated. **She speaks
five languages: English by default, and Russian, Spanish, Japanese and
Chinese.** To switch, open «≡ Menu» → «☼ Settings» and press «Language: EN»
until it shows the language you want, or type `/token-chan lang ru` (or
`lang es`, `lang ja`, `lang zh`, or `lang en` to come back). She remembers the
choice across sessions.

## Install

At the prompt of a Claude Code session:

```
/plugin install token-chan --marketplace Zeddo/token-chan
```

Answer `y` to add the marketplace, then pick where to install her: for you in
every project, or for one project. From a shell, the same in one line:

```
claude plugin install token-chan --marketplace Zeddo/token-chan
```

You need:

- **Claude Code 2.1.275 or later.**
- **Python 3**, only for the statistics over days, the Tools, Skills and All
  sessions pages and the spending line of the chart. Everything else works
  without it.
- **For Japanese or Chinese, a terminal font with CJK characters.** Most
  systems have one already; she measures those characters as two cells wide,
  as terminals draw them.

**Her picture.** She picks how to draw herself by the terminal: six dots a
cell (sextant characters) in WezTerm, Windows Terminal, Alacritty, kitty,
Ghostty and foot; half blocks in the classic Windows console, Tabby, VS Code
and any terminal she does not know. If you see boxes instead of a girl, type
`/token-chan blocks`; `/token-chan fine` asks for the dots, and
`/token-chan auto` lets her choose again. Where the terminal's cells are
shorter than WezTerm's (Windows Terminal, Alacritty), she takes a row or two
more, so she keeps her shape.

**Terminals.** She is checked on Windows in WezTerm, Windows Terminal,
Alacritty, the classic console, Tabby and VS Code. Others are not checked yet:
if she looks wrong in yours, please
[open an issue](https://github.com/Zeddo/token-chan/issues) with a screenshot
and the terminal's name. Wishes and bugs go there too.

**The desktop app.** In the Claude desktop app (the Code tab) she is a
picture that moves by itself: she bobs, blinks, flicks an ear, sways her tail,
her hair shimmers and hearts float up beside her, in each of her skins. Where
the system asks for less motion she holds still. On the phone she shows her
words alone.

### Update

New versions come out here on GitHub. Third-party marketplaces like this one
do not update by themselves by default.

**To have her update by herself**, turn auto-update on once: in a session,
type `/plugin`, open the **Marketplaces** tab, select `token-chan` and turn
auto-update on. Then a new version arrives within about ten minutes after your
first message in a session, and takes effect after `/reload-plugins` or the
next start of Claude Code
([Keep plugins updated](https://code.claude.com/docs/en/plugins/install.md#keep-plugins-updated)).

**To update by hand**, in a shell:

```
claude plugin marketplace update token-chan
claude plugin update token-chan@token-chan
```

Then restart Claude Code.

## How to use her

She comes by herself when there is something to say, and folds away after a
few seconds, counting the last ones aloud. `/token-chan` calls her at any time
with the next tip.

Under her message is a row of buttons. **Click a button, or type its digit into
an empty prompt.** The hint under the buttons says which digits work right now.

- **1 is always «≡ Menu» and 2 is always «× Hide»**, in any language. What the
  message itself offers comes after them: «⇣ Compact», «♡ Agent» (make an
  agent), «Tip →» (next tip), «It's needed, hush» (this session must be long,
  stop telling me).

### The menu

«≡ Menu» opens her menu in place of her message, beside her picture:

```
── ♡ menu › settings ───────────
  ≡ Statistics ▸
▶ ☼ Settings ▾
  │ Skin: neko  ◀
  │ Size: full
  │ Ticker: ↓
  │ Nag: normal
  │ Language: EN
  │ Cache: compact
  × Hide
↑ ↓ choose · Enter open · Esc back
```

- **The line on top shows where you are**, for example
  `── ♡ menu › statistics › 30 days`.
- **«◀» marks where you are.** With the prompt empty, ↑ and ↓ move it, Enter
  opens a branch or presses the row, and Esc or ← goes one step up: from a
  leaf to its branch, from there back to her message. While Claude is
  answering, Esc stays Claude Code's and stops the answer; ← still goes up.
  You can also click into her band (or press ctrl+x tab) and walk it with the
  same keys.
- **Every row is a button**: click it in the terminal, the desktop app or VS
  Code. The hint row's «↑», «↓», «Enter open» and «Esc back» are buttons too.
  In the desktop app, VS Code and on the phone a «← Back» button stands under
  the menu.
- **Only the branch you are in is open**, so the menu stays about as tall as
  her picture. A branch longer than that scrolls: «↑» or «↓» at the edge of the
  list says there is more.
- **A statistic** (Session, 7, 14 or 30 days, ♡ Saved, Tools, Skills, All
  sessions) opens in place of the menu with the way on top. «← Back» (digit
  1), Esc or ← returns to the menu where you were; its hint row says so:
  `↑ digits 1–2 in an empty prompt · Esc/← back`. If no message of hers is
  behind it (you opened the statistic with a command), leaving the menu closes
  her.
- `/token-chan menu` opens the menu at once, and `/token-chan settings` opens
  it on the settings.

```
♡ menu
├ ≡ Statistics
│ ├ Session · 7 · 14 · 30 days
│ ├ ♡ Saved (the chart)
│ └ Tools · Skills · All sessions (30 days)
├ ☼ Settings
│ └ skin · size · ticker · nag · language · cache
└ × Hide
```

### Settings

Every setting is a row of «☼ Settings»; each press (Enter or a click) steps it
to the next value right there in the menu, and she remembers it across
sessions. With «◀» on «Nag» or «Cache», a note beside it says what the value
means.

| Row | What it changes |
| --- | --- |
| «Skin» | colours: `neko` pink and white, `term` green phosphor, `sakura` night blue, `cyber` neon, `theme` your Claude Code theme |
| «Size» | full picture, or `mini`: she peeks over the edge beside a few rows |
| «Ticker» | her message line by line (↓) or as one running row (→) |
| «Nag» | from how big a session she warns: strict 100k, normal 150k, soft 250k tokens |
| «Language» | her language, in turn: English (`EN`), Russian (`RU`, «Язык»), Spanish (`ES`, «Idioma»), Japanese (`JA`, «言語») or Chinese (`ZH`, «语言») |
| «Cache» | while you are away: `compact` the conversation (the default), or keep the cache `warm` with her pings, which cost a little each |

What she has already said stays as it was; the menu switches at once, and her
next message comes in the new language.

## What she does

- **Heavy session.** From 150k tokens of context (see «Nag») she says so, at
  most once in 45 minutes, and offers to have an agent made for the routine
  work.
- **Cold cache.** After a pause longer than the prompt cache lives, with 80k
  tokens or more in the context, she says what the next message will cost and
  suggests `/compact` or a new session.
- **Daily tip.** Once a day, one of six tips in turn: `/clear` between tasks,
  `/compact`, pauses and the cache, subagents, a cheaper model, agents and bots.
- **A word to the model.** From 100k tokens Claude is told to spare the context
  too: delegate heavy reading, never read large files whole.
- **Compacting before the cache goes cold.** You walk away from a conversation
  of 100k tokens or more, and the one-hour prompt cache is about to expire;
  once it has, the next message pays for the whole conversation again. Claude
  Code compacts a long conversation itself while you are away (its idle
  compaction: on by default, from 200k tokens or what
  `CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS` says), and she leaves that to it; if
  a minute before the cache expires it still has not, she does it herself.
  Where it will not (idle compaction or auto-compact turned off, a
  conversation between her 100k and its threshold, or a Claude Code older
  than 2.1.314 that does not fetch its feature flags: `DISABLE_TELEMETRY`,
  `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, Bedrock, Vertex and the like),
  she compacts the conversation herself three minutes before the cache
  expires, while reading it is still cheap. When you are back she says who
  compacted it, with the size before and after. Never while Claude answers,
  an agent works or a question waits on you; once per pause, never by both of
  them; never on the five-minute cache. Her own compacting, off for one
  session: `/token-chan nocompact`; Claude Code's has its own switch, «Idle
  compaction» in `/config`.
- **Keeping the cache warm instead (off by default).** With «Cache: warm» in
  the settings, or `/token-chan warm`, she keeps the cache from going cold
  while you are away: 12 minutes before it would expire she sends the
  conversation a short ping of her own, asking for a one-word reply. It is a
  real request on the conversation: it reads the cached conversation at the
  cheap price, and the cache lives on for another hour. At most three pings
  in a row (about three hours); after that the conversation is compacted as
  above. Never while Claude answers, an agent works or a question waits on
  you. Each ping costs money or plan limits (reading the conversation from the
  cache: about $0.03 for 150k tokens on Opus 5.5) and adds a short exchange to
  the conversation. When you are back she says how many pings there were,
  what they cost and what writing the conversation again would have cost;
  «♡ Saved» counts the difference, and pings you did not come back in time for
  as pure cost. Off again: `/token-chan nowarm`.
- **A «⇣ Compact» button** on her heavy-session and cold-cache warnings. Pressed
  while Claude answers, it compacts as soon as the answer is done.
- **What every summary keeps.** Whoever compacts (your `/compact`, Claude Code
  at its threshold or while you are away, the summary it writes ahead of time
  included, or she herself), the summary is told to keep your decisions and
  why, file paths, open tasks and the next step, what you asked to remember or
  avoid, exact figures and commands. Your own words after `/compact` come
  first.
- **What compacting saved.** «≡ Menu» → Statistics → «♡ Saved» (or
  `/token-chan saved`):
  dollars and tokens saved by compacting before the cache went cold, hers (her
  «⇣ Compact» included) and Claude Code's while you were away, and by her
  pings, less what they cost, for the session, today, 7 and 30 days and in
  all; also a row «Savings» in the
  session's and the days' statistics. An estimate at API prices
  (`tools/prices.json`, checked against Anthropic's price list), not a bill.
- **A chart of it.** Above that table, a line chart in braille dots of the last
  30 days as running totals: in grey what you would have spent without
  compacting, in her colour what you did spend; the dotted gap between the
  lines is what compacting saved. On a phone it is left out.
- **What the tools put into the chat.** «≡ Menu» → Statistics → «Tools» (or
  `/token-chan tools`; `/token-chan tools 7` for 7 days): over 30 days, the
  tools whose results filled the conversation most, with their calls, `~`
  tokens and the share of calls that failed; a tool failing one call in ten
  is marked. An MCP tool goes under its server's name. Below, one line on what
  to do about the biggest.
- **What the skills did.** «Skills» (`/token-chan skills`): the skills that
  worked most, how many times each was run (by you or by Claude), the steps and
  ≈ $ of the work done while it was on; how many skills Claude Code lists to
  the model at every start and what that list costs; how many of them were not
  run once in the window.
- **How all the sessions went.** «All sessions» (`/token-chan sessions`):
  sessions and ≈ $ (and a day), how much of the context was read cheaply from
  the cache and how much each of your messages reads, Claude's steps per
  message, cold caches written again and what that cost, compactions by kind
  (automatic, while you were away, yours) and what they dropped, the helpers'
  (subagents') share of the cost and their busiest type, the models by cost,
  and the trend against the 30 days before. Below, one line on what costs most.
- **What is estimated there.** The journals keep no tokens per tool, so a
  `~` before tokens means result characters divided by 3.5, and a picture
  counts as 5000 characters. The skills listing's tokens are its characters
  divided by 3.5 too. A skill's steps and ≈ $ are the responses Claude Code
  marks as that skill's work. Every ≈ $ is at API prices, not a bill. Where
  the window has nothing of the kind, the page says there is nothing yet.
- **Neko mimi mode.** After a compaction she shows her paws and kneads.

## Commands

| Command | What it does |
| --- | --- |
| `/token-chan` | the next tip |
| `/token-chan menu` | her menu, open at once |
| `/token-chan settings` | her menu, open on the settings |
| `/token-chan stats` | this session's statistics |
| `/token-chan days 30` | statistics over the last days, from the session journals |
| `/token-chan saved` | what compacting saved, hers and Claude Code's while you were away |
| `/token-chan tools`, `skills`, `sessions` | what the tools put into the chat, what the skills did, how all the sessions went: over 30 days, or the days given (`/token-chan tools 7`) |
| `/token-chan chart`, `/token-chan chart 14` | the savings chart over 30 days or the days given (2 to 365) |
| `/token-chan nocompact`, `/token-chan autocompact` | stop or resume her own compacting before the cache goes cold, this session |
| `/token-chan warm`, `/token-chan nowarm` | while you are away, keep the cache warm with her pings (each costs a little), or compact as before (the default); remembered across sessions |
| `/token-chan limit 200 100` | warn of a heavy session from 200k tokens, of a cold cache from 100k |
| `/token-chan lang ru`, `lang es`, `lang ja`, `lang zh`, `lang en` | her language, remembered across sessions; `/token-chan lang` alone says which she speaks |
| `/token-chan neko`, `term`, `sakura`, `cyber`, `theme` | skin |
| `/token-chan mini`, `/token-chan full` | size |
| `/token-chan fine`, `/token-chan blocks`, `/token-chan auto` | drawing style: six dots a cell, half blocks, or picked by the terminal (the default) |
| `/token-chan hide` | hide her |
| `/token-chan big`, `/token-chan stale` | examples of the two warnings |
| `/token-chan tour` | every stage of hers in turn, with made-up figures |
| `/token-chan nyan` | neko mimi mode |
| `/token-chan photo` | checks whether the terminal draws real images |

## Privacy

She sends nothing anywhere: no account, no e-mail, no analytics. The session's
figures come from Claude Code itself. The days' figures come from the session
journals on your own computer, read by `tools/scan.py` and kept in `data/`
inside the plugin's folder. The scan keeps only names (of tools, skills,
helper types and models), counts, sizes and times; never the text of a
message, a file's contents, paths or session titles, and a session's id only
as a short hash. Her settings and savings stay in Claude Code's local store.

## Tests

```
claude plugin test token-chan
```

- `tests/compact.test.ts` runs compaction on a mocked clock: no hour of
  waiting. It checks that she leaves a conversation to Claude Code where its
  idle compaction will act and compacts it herself a minute before the end if
  it did not, compacts it herself where it will not (turned off, below its
  threshold, or an older Claude Code without its feature flags), that the two
  never both compact, that Claude Code's idle compaction keeps her list and is
  counted in «♡ Saved», the prices by model, and her pings: off by default,
  once per cache window and at most three in a row, never while busy, and
  counted as they cost and saved.
- `tests/chart.test.ts` checks the braille chart and draws it above
  «♡ Saved» on each surface.
- `tests/navigation.test.ts` walks her menu: the digits of her message, the
  menu opening where it was left, ↑ ↓ Enter and Esc (through the hint row's
  buttons, as the test kit cannot press keys), the accordion, settings that
  step in place, a statistic and back with the cursor kept, the window with
  its «↑»/«↓» marks, a narrow window and the mini size, clicks on the desktop
  and the phone, the `menu` and `settings` commands, and that an older
  version's page, cursor and map setting are ignored.
- `tests/i18n.test.ts` checks her five languages: English by default, the
  switch by command and by button, every word in all five, and that every
  translation fits her band's widths; in Japanese and Chinese it draws the
  band at 80 and 160 columns, walks her message, menu, statistics and
  settings, and checks that nothing runs past the window.
- `tests/width.test.ts` checks how text is measured: a Japanese or Chinese
  character takes two cells, nothing is cut in half, and her icons (×, ☼ and
  the menu's ▶ ▸ ▾) take one cell each.
- `tests/terminal.test.ts` checks how she knows the terminal by its
  environment, which drawing she picks in each, that your own choice wins and
  `auto` hands it back, that in shorter cells she keeps her proportions and
  never runs past the window, and that her menu is as tall as her picture.
- `tests/portrait.test.ts` checks her picture in the desktop app: every tip,
  size and skin fits what the app takes, each moving part (eyes, ear, paws,
  tail, hair, what floats up) is there and holds still when less motion is
  asked for, and her band draws the picture on the desktop alone.
- `tests/pages.test.ts` checks the Tools, Skills and All sessions pages on a
  made-up `ledger.json`: their figures, that every row fits the band in all
  five languages, the way there through the menu and back, the commands, and
  that a `ledger.json` from before the new scan makes the pages say there is
  nothing yet.

The scanner checks itself on a made-up journal in a temporary folder (no
journal of yours is read):

```
python tools/scan.py --self-test
```

The three older test files (compact, chart, navigation) run her in Russian,
the language they were written in.

## Credits

The colour wave comes from
[rainbow-spinner](https://github.com/Wizard1209/rainbow-spinner): the same
stepping through a ring of colours, here in pastel pink and white.

## Licence

MIT
