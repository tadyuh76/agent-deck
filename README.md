<p align="center">
  <img src="docs/icon.png" width="128" alt="">
</p>

<h1 align="center">Agent Deck</h1>

<p align="center">
  Six AI coding chats side by side in one Mac app, on your Claude, ChatGPT, Antigravity, Copilot, Gemini, GLM, Kimi and other subscriptions, with every conversation one click away.
</p>

<p align="center">
  <img src="docs/deck.png" alt="An Agent Deck window: the conversation list on the left and six chat panels on different subscriptions">
</p>

## Install

Paste this into Terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/tadyuh76/agent-deck/main/install.sh | zsh
```

It asks a few things:

- which AI subscriptions you use, and the accounts for each
- the folder where new chats start
- whether chats may run commands without asking each time
- the model and effort Claude and Codex chats start with (Enter keeps the usual one)

Then it signs each account in, through the browser or with a key from the subscription's site, and builds everything on your Mac. The first install takes about 5–10 minutes.

It installs anything missing along the way: Homebrew, Node, tmux, Go, git, iTerm2, and the tool each of your subscriptions runs in (Claude Code, Codex, Antigravity CLI, Copilot CLI, Gemini CLI and so on). Node and Go come from their official downloads and tmux is built on your Mac in about three minutes, so nothing waits on Homebrew compiling from source, even on a macOS version it no longer packages for.

**Mac** (macOS 14 or later): the app above is built from iTerm2, which runs only on the Mac.

**Windows (preview)**: a desktop app of its own runs the same deck in WSL, for Claude Code accounts. Double-click `install-windows.cmd`; see [docs/windows.md](docs/windows.md).

## Subscriptions

| Subscription | Plans | Signs in with | Moves to another account at its limit | Limits shown |
| --- | --- | --- | :---: | --- |
| **Claude** · Anthropic | Pro, Max, Team, Enterprise | browser | ✓ | 5-hour, weekly |
| **Codex** · OpenAI | ChatGPT Plus, Pro, Business, Enterprise | browser | ✓ | 5-hour, weekly |
| **Antigravity** · Google | Google AI Pro, Ultra, or free | browser | ✓ | 5-hour, weekly |
| **Copilot** · GitHub | Pro, Pro+, Max, Business, Enterprise | device code | ✓ | |
| **Gemini** · Google | Gemini Code Assist Standard, Enterprise | browser | ✓ | |
| **GLM** · Z.ai | GLM Coding Plan | key | ✓ | 5-hour |
| **Kimi** · Moonshot AI | Kimi Code membership | key | ✓ | |
| **MiniMax** | M Plan | key | ✓ | |
| **Qwen** · Alibaba Cloud | Model Studio Coding Plan | key | ✓ | |
| **Synthetic** | subscription packs | key | ✓ | |
| **Cursor** | Plus, Premium, Super, Ultra | key | | |
| **OpenCode** | Go, Zen, or any provider it signs in to | browser or key | | |
| **Droid** · Factory | Pro, Plus, Max | key | | |
| **Kiro** · Amazon | Pro, Pro+, Pro Max, Power | key | | |
| **Vibe** · Mistral | Le Chat Pro, Team | key | | |
| **Amp** | Individual, or credits | key | | |

- **GLM, Kimi, MiniMax, Qwen and Synthetic run inside Claude Code**, pointed at the plan's own server. Their chats work like Claude chats: named on their own, listed, and moved between accounts.
- **A chat only moves to another account of the same subscription**, and carries on there with its full history.
- **Each Antigravity account is a pool of Google accounts** through the [Antigravity account switcher](https://github.com/muriel-gasparini/antigravity-account-switcher). Sign in as many as you like; when one runs out, the request in flight moves to the next, without restarting the chat. Add another Antigravity account to keep a Google account apart, such as one on Ultra.
- **Keys stay on your Mac**, each in its account's own folder.
- **Use accounts you are entitled to.** Some plans forbid sharing an account or scripted use.

## What you get

- **One app in your Dock, one window.** Click it to bring your decks back. Each deck is a tab of the window; right-click the Dock icon, or press `⌘N`, for a new one.
- **Six chats at once.** Each deck has six panels, each a live chat on any of your accounts, titled *account · project · chat name*.
- **Every conversation in one list.** The left side groups chats into *Needs you*, *Working* and *Recent*, with recent ones grouped by project. Double-click one to open it in a free panel, or to jump to the panel that already has it. Press `⌃⌘S` to hide it and give the panels the whole window, and again to bring it back.
- **Several accounts on several subscriptions.** Each account's usage shows as bars where its subscription reports it.
- **Auto-continue.** When a chat reaches an account's limit, it carries on by itself in the account of the same subscription with the most room left. Switch it off to choose the account yourself: press `a` in an empty panel, `Ctrl+B` then `a` in a chat, or right-click the Dock icon.
- **Your model and effort.** New Claude and Codex chats start with the model and effort you chose. Any chat can still switch with `/model`.
- **Your chats on your phone.** Read, answer and start chats from your phone, wherever it is. See [On your phone](#on-your-phone).
- **Nothing stops when you close it.** Closing a deck window or quitting the app only closes the view; every chat keeps running, and each panel shows its chat again when the deck reopens.

<p align="center">
  <img src="docs/accounts.png" width="560" alt="The account menu of an empty panel, listing accounts on several subscriptions with their usage">
  <br>
  <sub>Every account, on every subscription, in one menu.</sub>
</p>

## Using it

- **Start a chat:** in an empty panel, press an account's number (`1`–`9`, `0`), or pick it with `↑` `↓` and press Enter. Press `f` first to start in another folder. An account that is signed out signs in right there first.
- **A deck for a project:** in a terminal tab of the app (`⌘T`), type `agd run my-app` and that tab becomes a deck whose new chats start in that folder, found in your default folder or from where you are. Run elsewhere, it opens the deck as a new tab of the app.
- **Add an account:** in an empty panel, press `+` (or pick *Add account*), choose its subscription, name it, and sign in.
- **Open a chat:** double-click it in the list on the left, or select it and press Enter.
- **Resume from any folder:** `/resume` in a Claude chat opens a conversation from any project right in that panel, in its own folder.
- **Resume from any account:** `/resume` in a Codex chat finds the chats of all your Codex accounts. Press `→` to include other folders.
- **Panels are panes:** drag the dividers to resize, `⌘⇧↩` to zoom one, `⌘⌥` + arrows to move between them.
- **Copy text:** drag over it and let go; it is on the clipboard.
- **Shortcuts:** press `Ctrl+B`, then:

  | Key | Does |
  | --- | --- |
  | `r` / `d` | recent list / project tree |
  | `g` | jump to the panels |
  | `n` | account menu in this panel (`r` there returns to the chat) |
  | `s` | move this chat to another account |
  | `a` | auto-continue on or off |
  | `l` | hide or show the list |
  | `z` | zoom this panel |
  | `w` | another deck |

## On your phone

Your whole deck in a small app on your phone, over [Tailscale](https://tailscale.com/download), a free private network between your own devices.

1. Install Tailscale on your Mac and sign in.
2. In a terminal tab, run `agd phone`.
3. Install Tailscale on your phone with the same account, then scan the code.
4. Add the page to your home screen to open it like an app and get notifications.

- **Everything a panel does:** read a chat as it works, reply, send files of any kind, answer its questions, stop it, move it to another account, or start a new one.
- **Told when it matters:** while you are away from the Mac, a notification says when a chat needs you or has finished.
- **Model and effort:** tap a chat's title to change either for that chat only, or pick both when you start one.
- **Terminal:** it takes your phone's size while you use it there, and the Mac's again when you type on the Mac.
- **Files:** tap any file a chat names to open it, code at the right line. You can also look through Desktop and Downloads and save a copy. Nothing can be changed from the phone, and keys, password files and sign-in files never open.
- **Only your phone gets in:** nothing is opened to the internet. It takes your Tailscale account, that phone, and a code that works once.
- **Your Mac has to be awake:** chats run on it, so they pause while it sleeps. See [Keep the Mac awake](#keep-the-mac-awake).

`agd phone list` shows the connected phones, `agd phone remove <name>` disconnects one, and `agd phone off` turns it all off.

## Keep the Mac awake

Off unless you turn it on. In a terminal tab:

- `agd awake` keeps the Mac working, even with the lid closed, so your chats carry on. The screen still turns off.
- `agd sleep` lets it sleep as usual again.
- `agd status` shows which one is on.

It stays on until you run `agd sleep`, also after a restart once you open the deck. On battery it lets the Mac sleep at 10% or less. A closed Mac that is awake uses battery and gets warm, so run `agd sleep` before putting it in a bag.

## Accounts, folder, updates

```sh
# Add another account, on any subscription
curl -fsSL https://raw.githubusercontent.com/tadyuh76/agent-deck/main/install.sh | zsh -s -- --add-account

# Sign in the accounts that are not signed in yet
curl -fsSL https://raw.githubusercontent.com/tadyuh76/agent-deck/main/install.sh | zsh -s -- --sign-in

# Change the model and effort new Claude and Codex chats start with
curl -fsSL https://raw.githubusercontent.com/tadyuh76/agent-deck/main/install.sh | zsh -s -- --models

# Change the folder where new chats start
curl -fsSL https://raw.githubusercontent.com/tadyuh76/agent-deck/main/install.sh | zsh -s -- --folder ~/Code

# Update: run the install line again. The chat engine also updates itself each morning.
curl -fsSL https://raw.githubusercontent.com/tadyuh76/agent-deck/main/install.sh | zsh

# Uninstall (your accounts and conversations stay)
curl -fsSL https://raw.githubusercontent.com/tadyuh76/agent-deck/main/install.sh | zsh -s -- --uninstall
```

Your first Claude account uses Claude Code's usual folder (`~/.claude`). Every other account gets a folder of its own for its sign-in or key, so accounts never mix.

## How it is made

- **The app** is your own installed iTerm2, copied under the name Agent Deck with a small add-on that arranges the deck windows. It is built on your Mac during setup; nothing prebuilt is downloaded. Your own iTerm2, its windows and its settings are left alone.
- **The chats** run in [agent-deck](https://github.com/asheshgoplani/agent-deck) with this project's changes, built from source, each in its subscription's own tool. Each morning it picks up new agent-deck releases and applies the changes again.
- Problems are written to `~/Library/Logs/Agent Deck.log`.

## Credits

Built on [agent-deck](https://github.com/asheshgoplani/agent-deck) by Ashesh Goplani (MIT), [iTerm2](https://iterm2.com) by George Nachman (GPL-2.0) and, for Antigravity, the [Antigravity account switcher](https://github.com/muriel-gasparini/antigravity-account-switcher) by Muriel Gasparini (MIT). Agent Deck is an independent project, not made by or affiliated with Anthropic, OpenAI, GitHub, Google, Z.ai, Moonshot AI, MiniMax, Alibaba Cloud, iTerm2, agent-deck or any other company named here.

## License

[MIT](LICENSE)
