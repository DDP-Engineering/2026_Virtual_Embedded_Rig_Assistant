# Settings

**Settings** at the bottom of the sidebar opens the application settings. They apply to all workbenches; settings of one workbench are under **Edit workbench** (see [Workbenches](workbenches.md)). Changes on a page are kept as a draft until you press **Save** at the top right; **Cancel** drops them. Appearance changes show on screen at once, before you save. If you leave a page with unsaved changes, VERA asks whether to discard them or stay. **Back to workbenches** returns to your work.

| Page | What it sets |
|---|---|
| **Providers** | AI model access; see [Providers and models](providers.md) |
| **Web access** | Web search and reading for the agent |
| **Appearance and language** | Language, theme and text sizes |
| **Commands** | The shell for agent commands and new terminals |
| **Roles** | Your own roles for the agent, next to the locked built-in roles |
| **Keyboard shortcuts** | Your own key combinations |
| **Updates** | How VERA updates itself |
| **Data & privacy** | Delegated Full Access, memory, desktop notifications and background operation |
| **About** | Version, runtime, license and third-party components |
| **Dictation** | Local Whisper models and spoken language |
| **Import chats** | Local Claude Code and Codex conversations |

## Import chats

Open **Import chats** to list conversations from the local Claude Code projects and Codex session folders. Use **Choose folder** for a different source location. Select the conversations and a destination workbench, then choose **Import selected**. The source files are read-only during discovery and import.

VERA imports visible user and assistant messages as separate sessions. A repeated import into the same workbench reports the conversation as already imported. After you send a new message in an imported session, its visible history can become context for the selected provider.

Select Claude Code’s `projects` folder or the Codex profile folder when choosing a source manually. VERA reads plain JSONL transcripts. For a rewound Claude chat, VERA imports the branch that Claude Code resumes; if that branch is incomplete, the row says so. A chat that is still being written fails with that reason: import it again when it ends.

## Data & privacy

### Notifications

**Notification sound** is Off by default. **Classic** includes 16 sounds, such as Bell and Ping. Use **Import sounds** to add local PCM WAV clips to **Cinema**. Each clip must last 0.3–5 seconds and be at most 4 MiB. VERA copies the clips into the current profile.

Select a sound from **Classic** or **Cinema** and use **Preview sound** to hear it before saving. VERA plays the saved sound when it presents a desktop notification, including when its window is in the tray.

**Turn completion** offers **Never**, **In background** (the default) and **Always**. VERA is in the background when its window is minimized, hidden or unfocused.

**Approval requests in background** is on by default. Review and answer requests in VERA. Pending requests appear in the sidebar and chat transcript.

**Question notifications** is on by default. It alerts you when a session needs an answer while VERA is in the background. The workbench’s recommended-answer timeout is independent. Clicking a current alert opens the session and focuses the pending question. You can also answer from Activity or the chat.

Click a notification banner while VERA is running to open its session. VERA asks before discarding unsaved edits.

On Windows, desktop alerts require an installed copy of VERA. The portable ZIP uses the session indicators, approval cards and question cards in VERA; there, the Notifications settings and sounds are unavailable and the page says so. On Linux, desktop alerts require a desktop notification service. Where desktop alerts are supported, the operating system controls whether they appear while VERA is running. If alerts are missing, check VERA’s system notification settings and Do Not Disturb. The in-app session indicators, approval cards and question cards remain available.

### Delegated tasks

Change **Allow Full Access for delegated tasks**, then select **Save**. VERA asks for confirmation before enabling Full Access. See [Permissions](permissions.md) for permission modes.

### Background operation

**Keep this computer awake** prevents the computer from sleeping automatically while VERA is running. The screen can still turn off. Closing a laptop lid follows the operating system’s power settings.

**Minimize to tray on close** keeps VERA and its running sessions in the background when you close the window on Windows or Linux. Use **Open VERA** in the tray menu or launch VERA again to reopen the same window. Use **Quit VERA** in the tray menu to exit completely. When closing the window or quitting VERA would stop a running turn or program, or a waiting approval, VERA asks first. A Linux desktop that shows no tray icons, such as GNOME without an extension for them, cannot keep VERA in the background; closing the window then ends it.

**Start VERA at sign-in** opens VERA in the tray, without its window, when you sign in to the computer. [Scheduled tasks](scheduled-tasks.md) then run after a restart too. Turning it on also turns on **Minimize to tray on close**, and turning that off also turns this off. If the desktop shows no tray, VERA opens its window. If you turn the start off in the settings of Windows, the option shows it as off. It is available in the installed VERA and in the AppImage, not in the portable ZIP. Uninstalling VERA ends it.

These options are off by default and take effect when you select **Save**.

## Appearance and language

- **Interface language**: **System**, **English**, **Română**, **Deutsch** or **Français**. **System** uses your operating system's language when it is one of these four, and English otherwise. Dates and numbers follow the interface language, and Help is shown in it too.
- **Theme**: **Light**, **Dark**, **Soft CRT**, **Ivory Terminal**, **Sage Terminal**, **DOS Classic**, **Cobalt ’89**, **Program Desk ’92**, **Field Console**, **Silverline Light**, **Silverline Dark**, **Glacier**, **Night Orbit** or **System**. Soft CRT uses a muted green palette for the app and terminal.
- Three separate text sizes, each from **Extra small** to **Largest**, with a preview:
  - **Interface text size**: menus, labels, buttons and the layout around them.
  - **Conversation text size**: the messages of a session.
  - **Code and output text size**: code blocks, tool output and file contents.
- **Restore default text sizes** sets all three back to their defaults.

## Keyboard shortcuts

The page lists every command with its key combination. You can add, change or remove combinations; **Restore default** and **Restore all defaults** undo your changes. Combinations use Ctrl, optionally with Alt or Shift, and a letter, digit, comma or slash; VERA refuses combinations that are reserved or already assigned. The default list is on [Keyboard shortcuts](shortcuts.md).

## Updates

- **Update mode**: **Off**, **Notify** or **Download automatically**. With **Notify**, VERA tells you about a new version and downloads it only when you select **Download update**.
- **Channel**: **Stable** or **Beta (includes stable)**.
- **Check now** checks at once, also when the mode is **Off**. Otherwise VERA checks at start and every six hours, or at the **Update check interval** in [Advanced settings](advanced-settings.md).

When an update is downloaded, select **Restart to update**. VERA waits until all running turns and pending approvals have finished. Every update is verified before it is installed, and VERA never installs an older version.

The portable version only announces updates: open the download link, then replace the application folder. A Linux `.deb` installation is updated by apt. Add the VERA repository once:

1. Install its signing key: `wget -qO- https://github.com/DDP-Engineering/2026_Virtual_Embedded_Rig_Assistant/releases/latest/download/vera-archive-keyring.gpg | sudo tee /usr/share/keyrings/vera-archive-keyring.gpg > /dev/null`
2. Add the repository: `echo "deb [signed-by=/usr/share/keyrings/vera-archive-keyring.gpg] https://github.com/DDP-Engineering/2026_Virtual_Embedded_Rig_Assistant/releases/latest/download/ /" | sudo tee /etc/apt/sources.list.d/vera.list`
3. Update VERA with the system: `sudo apt update && sudo apt upgrade`

Without the repository, select **Open download link** on the **Updates** page and install the downloaded file with `sudo apt install ./VERA-<v>-linux-amd64.deb`.

**Off** also stops the daily plugin catalog check; **Check for updates** on the **Plugins** page still works.

## Web access

Web access lets the agent search the public web, read public pages and download files from the internet or your local network, such as a device's web server. Reading a page goes through the search provider, so it reaches only public pages; downloads and the Interactive Browser connect from your computer and also reach the devices on your network. It is enabled by default, with Exa in anonymous mode.

1. Check or clear **Enable web access**.
2. Choose the **Search provider**: Exa, Tavily or Brave.
3. Choose the **Access mode**: **Anonymous — no account required**, or **Use my API key** and enter the key. Brave always needs a key and only searches; it cannot read pages.
4. Select **Save**, then **Test connection**.

Only the search text and the addresses the agent asks for leave your computer; VERA does not upload project files for a search. Anonymous use is subject to the provider's limits. Web results are treated as untrusted content, and the agent cites them with their public links. Click a citation to open its public link in your browser.

Turning web access off also stops searches and downloads in progress. Individual workbenches can disable the web tools under **Edit workbench** → **Tools**.

### Interactive Browser

In **Settings → Web access**, select **Install browser runtime** to download and verify Chromium. An interrupted download continues where it stopped. You can cancel during installation or remove the installed runtime. Enable **Interactive Browser in VERA** and **Allow Interactive Browser in this workbench**. Both switches start off. Without network, select **Install from file…** and pick the browser runtime archive of a VERA delivery (see [Offline installation](offline-install.md)).

In Chat, enter the exact origin, such as `https://example.com` or a device on your network such as `http://192.168.1.20:8080`, under **Origin** and select **Grant access**. Include the scheme and any non-default port. Each chat owns its grants and browser window. Grant extra origins for redirects or resources individually.

Ask the agent to open and read a page or follow a link. Chat displays activity and the current authorized page. **Show browser** brings the tab forward. **Stop browsing** stops the active turn and cancels its outstanding browser operation. **Revoke access** and **Close browser** both release the temporary browser session and its grants. Closing the window, switching either setting off or removing the runtime also revokes access. Use the managed download tool for supported files.

If a failed navigation closes the browser, grant access again before retrying.

## About

**About** shows the application version, platform, architecture, whether VERA runs as a portable version, the system locale, the runtime versions, the license and the list of third-party components with their licenses.

## Roles

Settings → Roles works like a theme chooser. Pick a role in **Role** to see what it contains:

- **Name**
- **Description**, shown as the tooltip and to the agent when it chooses a role for delegated work
- **Identity**, which completes “You are VERA, …”, for example “a firmware auditor”
- **Instructions**, one per line, at most 30

Built-in roles show a lock: they cannot be changed or deleted, so **Edit** and **Delete** stay off for them.

- **Clone** copies the selected role, its instructions included, into a new role you can change; you can define up to 50 roles. An unchanged copy of a built-in role works exactly like the original.
- **Based on** gives your role the rules a built-in role adds beyond its instructions; Electronics assistant adds its rules on citing sources and never guessing values.
- Expand **Prompt preview** to read the system prompt of the selected role, or of the unsaved role while you edit, with the active workbench.
- **Save**, at the top right, keeps it in VERA's settings on this computer, for every workbench. Your roles appear after the built-in roles in **Role** next to the message box and in the workbench settings.
- **Edit** changes one of your roles, its name included, from the next request of every session that uses it.
- **Delete** asks first; workbenches that used the role switch to Electronics assistant and sessions that used it switch to their workbench's role.

## Shell commands

In Settings → Commands, choose Automatic, PowerShell 7, Windows PowerShell, Cmd, Bash or Custom, then Save. Installed variants are detected from executable search paths and standard installation folders; unavailable variants are disabled. Custom accepts an executable name or absolute path. Automatic prefers PowerShell 7, Windows PowerShell, then Cmd on Windows; Linux prefers Bash, then sh. PowerShell uses noninteractive UTF-8 commands without profiles. Bash uses `-lc`; login profiles may adjust the environment. On Windows, Bash means native Bash such as Git Bash; the old WSL launcher is not selected. Cmd commands use `/d /s /c`, accept one line with `&` or `&&` to join commands, and built-in output uses the Windows code page. Use PowerShell or Bash when UTF-8 output is required. The setting applies to future agent commands and newly opened terminals; existing terminals keep their current shell. An explicitly selected unavailable shell reports an error.

## Dictation

Choose **Whisper Small** (recommended) or **Whisper Base** (compact). The page shows the download size and installation status for each model. Choose **Download** and follow the progress. **Cancel** discards the partial download; one that the network interrupts continues where it stopped. If VERA reports a failed download or damaged files, choose **Retry**. Free disk space if the download needs more room. Without network, select **Install from file…** on the model and pick its archive from a VERA delivery.

Choose **Use model** after installation. VERA remembers your selection across restarts. **Remove** deletes that model’s files and clears the selection if it was active. If removal fails, close apps using the model files and choose **Retry**. Models are stored in VERA’s application data and shared across workbenches.

Under **Spoken language**, choose **Automatic detection** or select the language you plan to speak.

Choose **Push-to-talk** (the default) to hold the microphone button or its shortcut while you speak. Choose **Press to start or stop** to start and end recording with separate presses. Select **Add shortcut** in the Dictation tab to assign an app-local chord. The editor rejects reserved combinations and shortcuts already in use. You can use the microphone button with the shortcut unassigned.
