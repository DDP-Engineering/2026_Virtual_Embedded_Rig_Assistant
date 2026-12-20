# Getting started

This page takes you from the first start to a first answer with citations. It takes a few minutes, plus the time VERA needs to index your documents.

## What you need

- VERA installed on Windows x64 or Linux x64. Without network, see [Offline installation](offline-install.md).
- Access to an AI model: an OpenAI API key, a ChatGPT subscription, or a local model server such as LM Studio or Ollama.
- A project folder on a local disk, ideally with its documentation (datasheets, reference manuals, schematics as PDF, notes in Markdown).

## First start

VERA opens on **Home**, which lists your **Workbenches** and offers **Create a workbench**. The sidebar holds **New Workbench**, **Open Workbench** and **Plugins**; **Settings** is at the bottom of the sidebar.

To change the interface language first, open **Settings** → **Appearance and language** and choose an **Interface language**.

## Step 1: connect a provider

1. Open **Settings** → **Providers**.
2. Choose one of these:
   - ChatGPT subscription: select **Add provider**, choose **ChatGPT subscription** as **Provider**, select **Sign in with ChatGPT** and finish the sign-in in your browser.
   - API key or local server: select **Add provider**, choose the **Provider** (**OpenAI API**, LM Studio, Ollama or **Other compatible provider**), fill in the fields and select **Save**.
3. Select **Test** next to the connection. All four steps (**Reachability**, **Authentication and model**, **Tool calling**, **Streaming**) should show **Pass**.

Details are in [Providers and models](providers.md).

## Step 2: create a workbench

1. Select **New Workbench**.
2. Select **Choose folder** and pick your project folder. The name is filled in from the folder name.
3. Under **Documents & RAG**, check the documentation folders VERA found, or use **Add folder…**.
4. Select **Create a workbench**.

VERA opens a session with the message box focused and starts indexing in the background. You can already chat; the **Files** toolbar shows indexing activity and **Workbench overview** shows detailed progress. See [Workbenches](workbenches.md) and [Documents and search](documents-and-search.md).

## Step 3: ask a first question

1. Use the session that opened with the workbench. To start another conversation, select **New session**.
2. In the controls of the message box, pick a **Model**. Leave the permission mode at **Ask** for now.
3. Type a question about your project, for example "What is the maximum SPI clock of the sensor, and which pins does it use?", and press Enter.

The agent searches your documents, reads the relevant pages and answers. Citation chips in the answer name the source; select one to open the document at the cited page, heading or line.

If the agent wants to change a file or run a program, it asks first with an approval card. See [Permissions](permissions.md).

## Next steps

- Run the headless CLI from a terminal. On Windows, open the VERA installation or extracted ZIP folder and run `./vera-cli.cmd --help`. With the Linux deb, run `vera-cli --help`. For AppImage, extract it with `--appimage-extract` and run `./squashfs-root/vera-cli --help`.
- Let the agent work with your bench tools: [Plugins](plugins.md).
- Learn how sessions, steering and export work: [Chat and sessions](chat-and-sessions.md).
- Adjust text sizes, theme and updates: [Settings](settings.md).

## Try the offline terminal preview

In a terminal, run `.\vera-cli.cmd chat --lang en` from the VERA folder on Windows, or `vera-cli chat --lang en` on an installed Linux system (`./vera-cli` in the extracted package). Enter sends your text and plays a fixed sample. While it streams, try typing a second draft or resizing the window. Shift+Enter or Ctrl+J adds a line, Esc stops the sample and Ctrl+C exits. Drafts and replies exist only during the preview.

## Chat with a model in the terminal

Open an existing VERA workbench with the installed launcher. Replace the folder, server address and model ID in the example.

```text
vera-cli chat --workbench "./board" --provider custom --base-url http://localhost:1234/v1 --model MODEL_ID --lang en
```

Enter sends each message to the same session. Esc cancels the active turn, including a turn waiting for a decision. Ctrl+C closes chat. To continue later, pass the displayed ID with `--session` and select the same workbench.

Run `vera-cli chat --workbench "./board"` to use the same profile, model, tools, plugins and skills as VERA Desktop. Add `--model <provider/model>` to select a model for this session. For a ChatGPT subscription, add `--provider chatgpt`. VERA uses the saved sign-in or opens your browser when needed. If the callback fails, paste the final redirect URL into the waiting terminal and press Enter. Input is hidden. Esc or Ctrl+C cancels sign-in.

Type `/` to list commands and enter the first letters to filter them. Use ↑/↓ to select, Tab to complete the name, Enter to run it and Esc to keep editing.

From a workbench or one of its subfolders, run `vera-cli` to open a session. Use `/help` for commands, `/status` for the workbench, session and model, and `/model` or `/reasoning` to select with the arrow keys and Enter.

Use `/providers` to connect ChatGPT, OpenAI, a hosted provider, LM Studio or an OpenAI-compatible server. Select a connection to edit, test, choose enabled models or disconnect. A test sends requests to that provider. Space toggles a model and Enter saves the selection for the profile. For a first local connection, use `/providers add lmstudio`, enter a name and the server URL, then choose a model and review its token limits. Ctrl+U clears a field. Enter API keys and redirect URLs only in the hidden prompt. Without protected storage the prompt shows Unencrypted and the key is saved without encryption.

Use `/workbench` to open a recent workbench or enter its folder. `/new` starts a session and `/resume` lists active conversations in this workbench. You can also use `/resume <id>`. Use `/rename` for the title and confirm `/archive` with Enter. Esc cancels. Finish the current turn and any pending decisions before switching.

Manage plugins, tools and skills in the open workbench with `/plugins`, `/tools` and `/skills`. Type to filter, select with ↑/↓ and press Enter for details and actions. Enter applies the chosen action, F5 refreshes the list and Esc goes back. Changes affect subsequent turns. You can also use `list`, `info <id>`, `enable <id>` or `disable <id>` after each command. `/skills show <name>` displays the skill text locally.

In `/tools`, press Space to check or uncheck the selected tool. VERA saves the change to the workbench immediately.

In `/plugins`, press F3 for the catalog or F4 for a folder or ZIP. Use `/plugins review <absolute path>` to inspect a package or `/plugins install <absolute path>` to install it in your profile. `/plugins install catalog <id>` selects a catalog package. `/plugins trust <id>` trusts the reviewed workbench copy on this computer. Check the SHA-256, source, program definitions and rules with ↑/↓. Type `yes` and press Enter to confirm or Esc to cancel. Enable plugins separately. `/plugins provision <id>` sets up programs. `/plugins configure <id>` shows declared settings. Select a secret and press Enter to set or replace a profile credential. Enter secrets only at the hidden prompt. Without protected storage, credentials are saved without encryption.

`/settings` opens shared profile preferences. Choose Language, press Enter, select a language and confirm with Enter. Restart the terminal to apply. An explicit `--lang` takes priority.

`/logins` opens the logins the agent can read, the same as **Settings → Logins**. Select a login to edit it, or **Add login**. The password field is hidden; leave it empty to keep the stored password. **Remove login** asks before it deletes. `/settings` lists it as **Logins**.

Open Web access to choose a provider and authentication. Enter a key in the masked field. Test connection uses the saved web access switch. Esc stops a test or goes back. Set Interactive browser for the profile and workbench separately. Install the browser in Desktop. Save applies edits and replaces a stored key. Cancel discards them. Confirmed key removal takes effect immediately. If secure storage is unavailable, the key is saved without encryption.

`/advanced` opens workbench limits and advanced settings. Both commands accept `profile`, `workbench` or `session`. Use ←/→ or start with `/settings profile`, `/settings workbench` or `/settings session`. Type to filter, move with ↑/↓ and press Enter to edit and again to save. Del removes an override, F5 refreshes and Esc goes back. Model and permission defaults apply to new sessions. Use `/permissions` for this session. Review the warning before enabling Bypass.

The line below your draft shows model, reasoning when available, context use and permission mode. `/status` shows the full details. `~` marks an estimate, `—` an unknown value. The percentages divide request size by the full window or the input budget.

Open `/statusline` or select `statusline` in `/settings`. Use ←/→ to select a scope, 1/2/3 for layouts and ↑/↓ to select a field. Space toggles a field, +/− moves it. Del previews a reset, Enter saves and Esc cancels. VERA checks your local session, workbench and profile preferences in that order, then uses Compact.

Use `/context` to inspect context and input budget use. `~` marks estimates. Confirm `/compact` to summarize earlier history without changing the transcript. VERA shows the reason when known if compaction is unavailable.

Use `/export` to choose Markdown or JSON. Enter the absolute path of a new `.md` or `.json` file outside `.vera` and the VERA profile. Check the destination; the export contains the session as stored. Enter confirms either action and Esc cancels before it starts.

The header shows your installed version and release highlights. Open `/changelog` for the bundled notes and `/hotkeys` for shortcuts. An available update appears when checks are enabled. Page Up and Page Down scroll the conversation, including recent messages after resuming. Ctrl+End follows new output again. Use `/reload` to refresh workbench settings, plugins and skills in place. `/login` and `/logout` open the ChatGPT confirmation in the shared profile. `/quit` also exits.

Use `/import` with the absolute path of a local VERA JSON export outside the profile and `.vera` (up to 8 MiB and 20,000 events). Review the file, digest, message count and destination workbench. Esc cancels. Enter creates a separate session from user and assistant text. VERA skips attachments, operations and permissions. Later messages can send this history to the selected provider. Only import trusted conversations.

When VERA asks for a decision, press F2 to review the request. Enter `approve` or `deny`; when a confirmation word is shown, type `approve` followed by that word. For a question, enter the choice number, a written answer, or `/cancel`. Esc returns to your draft. Use `/exit` or Ctrl+C to close the terminal. With `/text 2` the reply is the literal text `2`.
