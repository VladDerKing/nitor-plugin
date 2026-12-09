<div align="center">

# Nitor Plugin

**A compact Equicord / Vencord userplugin that reacts to Discord gift links on the gateway.**

Zero polling. Zero token handling. Reuses the client's own internal action.

<br />

[![License: MIT](https://img.shields.io/badge/License-MIT-3da639?style=flat-square)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Equicord%20%7C%20Vencord-5865f2?style=flat-square&logo=discord&logoColor=white)](https://github.com/Equicord/Equicord)
[![Node](https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://typescriptlang.org)
[![Open Source](https://img.shields.io/badge/Open%20Source-Yes-3ecf8e?style=flat-square&logo=opensourceinitiative&logoColor=white)](#license)

</div>

> [!WARNING]
> **Research / educational project.** Client modifications and automated interaction with
> service endpoints can conflict with the Discord Terms of Service. The plugin exists to
> document how a Vencord-style userplugin listens to gateway events and invokes a built-in
> client action. Use on accounts you own, understand the service terms you operate under,
> and accept any consequences of running it.

---

## What it is

A userplugin for the [Equicord](https://github.com/Equicord/Equicord) and
[Vencord](https://github.com/vencord/vencord) client mod frameworks. It subscribes to
Discord's `MESSAGE_CREATE` flux event, extracts `discord.gift/<code>` links from new
messages, and hands each code to the client's own internal gift-redeem action — the same
action that fires when you click Accept yourself.

The plugin never reads, stores or transmits your account token. Everything happens inside
the already-authenticated client.

---

## Build and install

You need [git](https://git-scm.com/downloads), [Node.js](https://nodejs.org) 22+ and
[`pnpm`](https://pnpm.io) (`npm i -g pnpm`). Userplugins only run inside a self-built
client, so the installer clones Equicord next to this folder, places the plugin, builds and
optionally patches your Discord install.

Clone this repository, then run the installer **from inside the clone**.

**Windows**

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

Or double-click `install.bat`.

**Linux / macOS**

```bash
chmod +x install.sh
./install.sh
```

Restart Discord and enable the plugin under **Settings → Plugins**.

### Installer flags

| `install.ps1` | `install.sh` | What it does |
| --- | --- | --- |
| `-ClientPath C:\Equicord` | `--client-path ~/Equicord` | Use an existing client checkout instead of cloning |
| `-Client Vencord` | `--client Vencord` | Clone Vencord instead of Equicord |
| `-SkipInject` | `--skip-inject` | Build only, never touch the installed Discord |
| `-SkipBuild` | `--skip-build` | Copy the source files only |

The installer copies only the plugin source files, never screenshots or docs, so nothing
extra ends up in your client build.

<details>
<summary>Manual install</summary>

```bash
git clone https://github.com/Equicord/Equicord
cd Equicord
pnpm install
mkdir -p src/userplugins/NitorPlugin
# copy index.tsx settings.tsx giftActions.ts giftCode.ts diagnostics.ts webhook.ts native.ts types.ts into it
pnpm build
pnpm inject
```

</details>

---

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `Check wiring` | button | Reports whether the client still exposes the redeem action, the gift lookup endpoint and the desktop webhook helper. Local checks only, sends nothing |
| `ignoreOwnGiftLinks` | off | Skip gift links you posted yourself |
| `verifyBeforeRedeem` | off | Resolve the code first and skip invalid or already-claimed gifts. One extra request, slightly slower |
| `redeemDelayMs` | `1000` | Minimum milliseconds between two redeem attempts. The first attempt is always immediate. `0` disables |
| `maxQueueSize` | `25` | Codes allowed to wait in the queue. Extras are dropped instead of piling up |
| `allowedGuildIds` / `blockedGuildIds` | empty | Restrict which servers react |
| `allowedChannelIds` / `blockedChannelIds` | empty | Restrict which channels react |
| `allowedUserIds` / `blockedUserIds` | empty | Restrict which posters trigger a reaction |
| `webhookUrl` | empty | Discord webhook URL (`https://discord.com/api/webhooks/...`) that receives one embed per attempt. Other hosts are rejected |

Filter rules:

- An empty list means "allow everything", so a configuration gap never silently disables the plugin.
- A blocklist hit always wins over an allowlist hit.
- Filling in `allowedGuildIds` also stops DM codes, because a DM has no server ID.

---

## How it works

1. Subscribes to the client's `MESSAGE_CREATE` flux event. No polling.
2. Ignores messages older than the moment the plugin started, your own messages (optional) and anything your filters reject.
3. Pulls every `discord.gift/<code>` link out of the message body, skipping codes already seen this session.
4. Queues the codes and processes them one at a time, with `redeemDelayMs` between attempts.
5. Reports each attempt to your webhook, if configured.

The plugin pulls Discord's built-in `redeemGiftCode` action from webpack and calls it, so
the request uses the same authenticated client path as the native UI. There is no manual
token handling anywhere in the code — a `grep` of the source confirms this.

---

## Project layout

```
.
├── index.tsx          plugin entry, flux subscription, filters
├── settings.tsx       settings panel
├── giftActions.ts     binding to the client's redeem action
├── giftCode.ts        link extraction and dedupe
├── diagnostics.ts     "Check wiring" button
├── webhook.ts         optional webhook reporter
├── native.ts          desktop-side helpers
└── types.ts           shared types
```

---

## License

Released under the **MIT License** — see [LICENSE](LICENSE). Free to use, modify and
redistribute, including commercially.

---

## Disclaimer

Discord is a trademark of Discord Inc. and is named here descriptively only. This project
is not affiliated with, endorsed by or connected to Discord Inc., Equicord or Vencord. The
project is published for study and research. You are responsible for your own use and for
compliance with any applicable service terms, laws and regulations.

<!--
Topics / keywords:
equicord, vencord, discord-client-mod, userplugin, discord-gateway, websocket,
typescript, react, electron, flux-events, research, educational, open-source, mit
-->