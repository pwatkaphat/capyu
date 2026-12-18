# <img src="assets/capyu.svg" width="42" alt=""> CapyU

[![Capy in four poses](docs/capy-pet.png)](docs/capy-pet.md)

**[Ask Capy](docs/ask-capy.png)** is available in the footer and the pet’s right-click menu. Ask for a service by name or use the quota, reset or error shortcuts. Answers use the latest local provider data and preset rules. Closing the dialog clears the conversation. Read aloud requires an installed local voice in the app language. Win + H uses Windows dictation. ChatGPT / Voice opens the ChatGPT website in your browser without transferring the question or account data from CapyU. Select Voice there to begin.

[ภาษาไทย](README.th.md) · **English**

A free, 100% local **Windows 11** tray + taskbar widget that shows how much of your AI and dev-service quota is used — Claude, ChatGPT/Codex, Gemini, OpenRouter, DeepSeek, Vercel, GitHub, Supabase, ElevenLabs, Kimi, SiliconFlow, the OpenAI / Anthropic API cost reports, or any JSON endpoint.

No server, no account, no fees. CapyU only makes **read-only** calls to each provider straight from your PC, using the credentials your own CLIs already saved. Secrets you type in are encrypted with Windows DPAPI (`%APPDATA%\CapyU\secrets.bin`).

![CapyU popup (mock data)](docs/screenshots/popup-dark.png) ![Light theme + collapsed cards](docs/screenshots/popup-light-collapsed.png)

*Screenshots use made-up demo data.*

## Background CLI commands in v1.12.3

Automatic quota checks stay enabled by default. CapyU requests hidden windows and closes CLI input immediately. If a terminal still appears, turn off **Settings → General → Allow background CLI commands**. This blocks new provider commands even during manual refresh and after restart. It lets existing commands finish.

API and local file reads still work. To allow only Gemini, turn on **Allow Gemini quota checks via agy only** after disabling background commands. Claude CLI renewal, GitHub CLI authentication and PowerShell access to Supabase credentials require the switch. Some services may need a manually supplied token. Enable the switch and refresh to resume.

## Using v1.12.0

Open ⚙ and choose **History · Weekly · Wallet · Options**.

- **History** charts local daily peak percentages or the last numeric value for non-percent meters over 7, 30 or 90 days. Hover for values. Daily tracking starts with this version. Gaps indicate missing samples.
- **Weekly** compares averages for the previous seven days and the latest seven including today, excluding missing days. History follows the card. Add a new card for a separate account history.
- **Wallet** treats enabled cards' billing amounts as monthly. Use ✎ to enter ฿700 or $20 and set a manual THB per USD rate to include dollars. Plain numbers count as THB. The annual estimate is 12 times the monthly sum.
- **Options** supports overnight quiet hours, a one-hour pause, taskbar selection and Capy outfits. The scarf and crown unlock after three and seven days with successful reads. JSON backups include general and display preferences only. Accounts, connections, credentials and history stay on the device.
- **Main view** shows last successful refresh per card and an allowance through local midnight proportional to remaining cycle time. When an AI quota falls to 10% or less, Capy suggests an alternative with at least 30% left using fresh Claude, ChatGPT or Gemini AGY CLI data. No automatic switching or prompt forwarding.

Run `npm test` for offline provider and regression tests. Run `npm run test:ui` for the mock Electron popup, taskbar and pet.

## Download

Grab `CapyU-<version>.exe` from [Releases](../../releases/latest) and double-click it. It unpacks once to `%LOCALAPPDATA%\CapyU`. The exe is **not code-signed**, so SmartScreen may warn: *More info → Run anyway*. Check it against the `.sha256` file if you like.

## Features

- **Will it run out? When does it reset?** Every meter that has a % and a reset time says either *"Likely runs out today 14:30 (in 53 m) — 1 h 19 m before reset"* or *"Should last until reset"*, plus the exact reset time. It is projected from your burn rate in the current quota window (blended with the last ~hour), so it **works from the very first launch — no history needed**, which is what you want on a free plan. Shown on cards, in the forecast view, the popup bubble and the pet. If a meter's window length is unknown, CapyU shows only the reset time instead of guessing.
- **Alerts** (Windows notifications): remaining quota at **30 / 20 / 10 / 5 / 3 / 1 %**, **"will run out before it resets"** (once per cycle, when it is about an hour away), and **payment reminders 5 / 3 / 1 days before** a due date. All adjustable or off in ⚙.
- **Taskbar strip**: compact % for every service on the taskbar. Drag `⋮` to move it, left-click opens the popup, right-click opens the menu.
- **Capy pet 🐹**: an illustrated capybara that waves on hover, naps when idle, floats on your desktop, changes mood with your usage (chill / worried / panic), talks in a speech bubble, and can be dragged anywhere. Click = open CapyU, double-click = pat, right-click = menu with sizes 80, 112 and 144 px. Show/hide it in ⚙, the tray menu, or its own menu.
- **Next-month plan estimate** (⚙ → 📈): from the usage history stored on your PC (numbers only, never tokens) it estimates which tier fits (Claude Pro / Max 5x / 20x, ChatGPT Plus / Pro, Google AI Pro / Ultra), projected pay-as-you-go API spend, a sensible budget, and top-ups for prepaid services. It is an **estimate** — low-confidence data never triggers an upgrade/downgrade suggestion. Prices are approximate list prices; override them in `config.json` → `planPrices`, e.g. `{"claude":{"max5":90}}`.
- **Light and dark** Fluent theme following Windows' app mode (the taskbar strip stays dark). **Collapsible cards**, custom names, reordering, several accounts of the same service.
- **Thai / English / 中文** UI, auto-detected from Windows (change in ⚙).
- Popup: drag it by its header; 📌 pins it where you put it.

## Setting up each service

| Service | What to do | What it shows |
|---|---|---|
| **Claude** | A: install Claude Code and run `claude` once to log in (CapyU reads `~/.claude/.credentials.json`). B: `✎` → paste the claude.ai `sessionKey` cookie | 5-hour window, weekly, Opus/Sonnet, extra usage |
| **ChatGPT / Codex** | Install the Codex CLI and run `codex login` (reads `~/.codex/auth.json`) | Codex 5-hour + weekly limits, code review |
| **Gemini** | Reads live quota from `agy usage --json` with a five-minute cache. Manual refresh skips the cache. Select `api` in `✎` for Gemini Code Assist / Gemini API | Used / remaining for the Gemini model group, 5-hour and weekly, with reset times |
| **OpenRouter** | API key | Key limit / credits, daily and monthly spend, balance |
| **DeepSeek** · **Kimi** · **SiliconFlow** | API key (+ optional starting balance to show a %) | Remaining credit |
| **Vercel** | Reads (and refreshes) the Vercel CLI login, or paste an access token | Usage / spend this billing cycle vs. your plan quota |
| **GitHub** | Reads the `gh` CLI (with the `user` scope it uses billing; otherwise it estimates Actions minutes from workflow runs) or a classic PAT | Actions minutes, Copilot premium requests / API rate limit |
| **Supabase** | Reads the Supabase CLI login or a token | DB size per project, storage, 30-day MAU vs. the Free quota |
| **ElevenLabs** | API key with `user_read` | Character quota + reset date |
| **OpenAI API** · **Anthropic API** *(pay-as-you-go)* | **Admin** API key (a normal key will not work) + optional monthly budget | Spend this month from the cost reports (read-only, free) |
| **Custom** | A URL returning JSON + the paths of the numbers | Anything |

Notes:
- Claude, ChatGPT and Gemini use the same internal endpoints their own CLIs use. If a vendor changes them, that card shows an error; the others keep working.
- ChatGPT web-chat limits and the Gemini app have no API, so only the Codex / Gemini-CLI limits are shown.
- **Free plans:** Vercel Hobby, GitHub Free, Supabase Free, ElevenLabs Free and prepaid-credit services work today. Claude free (no Claude Code login), ChatGPT/Codex free and OpenRouter's free-model daily request limit are **not verified** on real free accounts — reports welcome.
- The pay-as-you-go cards were written from the docs and tested with mocks; compare them with the provider's dashboard once.
- CapyU never spends your tokens or money: every refresh is a read-only, free call.

## Develop

```bash
npm install
npm start            # run in Electron (dev)
npm test             # offline unit tests (providers, alerts, forecast, run-out ETA, i18n)
node native/build.js --pack          # small native build -> dist/CapyU-<version>.exe (WebView2 + bundled node)
npx electron-builder --win portable --x64    # Electron portable build
node tools/make_mock.js && python -m http.server   # then open /tools/preview/index.html?l=en (mock data, no real accounts)
```

- Add a service: create `src/providers/<name>.js` exporting `{ type, name, color, glyph, iconUrls, fields, fetch(settings, secrets) }` and register it in `src/providers/index.js`. `fetch` returns `{ plan, meters: [{ label, pct 0-100|null, detail, resetsAt, windowMs? }], note }`; set `windowMs` when you know the quota window so the run-out ETA works.
- UI strings in the code are Thai; `src/renderer/i18n.js` translates at the edges — add an en/zh row for every new Thai string.
- See `CLAUDE.md` for architecture notes.

MIT licensed.
