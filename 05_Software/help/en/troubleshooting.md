# Troubleshooting

## The agent does not answer

- Open **Settings** → **Providers** and select **Test** on the connection the session uses. The failing step tells you where to look; see [Providers and models](providers.md).
- **Cannot reach …**: the local server is not running, or the address or network is wrong.
- **Authentication failed**: enter the key again, or sign in with ChatGPT again.
- **The context limit was reached**: shorten the input, start a new session, or correct the context window of a custom connection.
- A turn that hangs can always be ended with **Stop**.

## VERA is behind a proxy

VERA has no proxy setting of its own.

- The desktop app uses the proxy settings and the certificate store of the operating system for model connections, web search and reading, and downloads over HTTPS. A proxy that asks for a user name and password is not supported. Downloads over plain HTTP and the interactive browser connect directly.
- `vera-cli` uses the `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY` environment variables and also trusts the certificate store of the operating system. Name local model servers in `NO_PROXY`, for example `localhost,127.0.0.1`.
- Python packages of plugins also trust the certificate store of the operating system, but do not use its proxy settings. They use the address in `plugins.proxy` of `settings.json` or, without it, the proxy environment variables. To install them from your company's package index, enter its address in `plugins.index`.

## The workbench is read-only

The message **This workbench is open read-only because another process or lock owns it.** means another VERA process has the workbench open. Close it, then open the workbench again. A workbench on a network share is not supported; move it to a local disk.

## The agent does not find something in the documents

1. Open the **Files** tab and look at the document's status.
2. **Needs OCR**: the PDF is a scan without text. Use a PDF with a text layer.
3. **Failed** or **Unsupported**: the reason is shown on the document and in **Properties**. Legacy `.doc`, `.ppt` and `.xls` files are not indexed.
4. The document is not marked at all: it is outside the indexed folders. Add its folder under **Edit workbench** → **Documents & RAG**, and check that neither `.vera/.veraignore` nor, with **Use .gitignore** checked, a `.gitignore` file excludes it.
5. Select **Reindex**. If indexing stopped, select **Restart indexing**.

See [Documents and search](documents-and-search.md).

## A citation could not be verified

The cited file changed or was removed after the answer, or the agent cited something it did not read. Ask the agent to look again.

## The agent does not use a plugin

- Is the plugin enabled for this workbench? Check **Edit workbench** → **Plugins**.
- Does its **Status** show **Ready**? Otherwise select **Check dependencies**, install what is missing, and complete its **Configuration**.
- In **Read-only** mode only safe commands run; commands rated **Blocked** never run. See [Permissions](permissions.md).
- **Not trusted on this machine** or **The plugin's files changed since it was reviewed; install it again.**: review and install the plugin again.
- A program does not behave as expected: open the **Runs** tab and select **Open log**.

See [Plugins](plugins.md).

## The plugin catalog is not shown

When the catalog cannot be reached or its signature does not match, the **Plugins** page shows the plugins bundled with VERA instead. Check the network and the **Catalog URL** under **Catalog settings**, or use **Use default**.

## Updates

- **Update deferred until all turns and approvals finish.**: finish or stop the running sessions.
- **The update feed could not be reached.**: check the network, then **Check now**.
- Portable and Linux `.deb` installations do not install updates themselves; see [Settings](settings.md).

## VERA closes right after starting

If `settings.json` is invalid, VERA shows its path and the affected settings in a startup dialog. Correct the file or move it aside to recreate the defaults, then set up your providers and preferences again.

## Logs

VERA writes one log file per day, `vera-YYYY-MM-DD.log`, in the `logs` folder of its data folder, and keeps the newest seven, or the number set as **Log retention** in [Advanced settings](advanced-settings.md). Program output of plugins is not in these logs but in `.vera/runs/` of the workbench.

The daily log always has one line when an agent turn or a program or command run starts and ends, with its identifiers, result, duration and exit code, and **Extended logging** in [Advanced settings](advanced-settings.md) adds detailed `diag.` lines. Neither holds messages or program output. An error line quotes the first line of the error as it was raised, with any address, token or password in it; to show someone else what happened, export a diagnostic capture (below), which replaces secrets and credentials.

## Diagnostic capture

A diagnostic capture collects, for a short time, the evidence needed to understand what happened in one workbench: which model requests, tool calls, approvals and runs took place, in its direct and delegated sessions, and how each ended.

1. Turn on **Show advanced settings** in **Settings** → **Advanced**.
2. Open **Edit workbench** → **Advanced**, choose a **Duration** from 15 minutes to 4 hours and select **Start capture**. The editor and a dot next to the workbench in the sidebar show that it runs and until when.
3. Reproduce the problem.
4. Select **Stop capture**, then **Export…**. Check the runs whose output end you want to include: each one is first shown exactly as the export will carry it, with secrets replaced. Use **Select all** or **Deselect all** to change the selection at once. Select **Export ZIP** and choose where to save it.

A capture changes no setting, no permission mode and no **Detail level**. It records only the chosen workbench; failures of the whole application, such as the window no longer responding, are added and marked as global. It stops by itself at the end of its duration, when its 32 MiB limit is reached, or when VERA closes; a capture cut by a crash is shown as interrupted. The editor marks a capture as incomplete when something was lost.

The ZIP holds `manifest.json` (interval, VERA version, the sources and what was left out, cut, masked or lost), `summary.md` and `timeline.jsonl`. `summary.md` lists tool errors, non-zero process exits, timeouts, global errors and approval outcomes separately. For each tool call it shows separately what the program did, what VERA recorded and what the model received; what VERA could not observe is written as `unknown`. It holds identifiers, times and results, never prompts, messages, documents, keys or program output, except the output ends you checked. Stored secrets, tokens, keys and passwords are replaced, and the workbench, VERA data and home folders become `<workbench>`, `<userData>` and `~`. The export stays on your computer; VERA sends nothing. Log files that plugins write themselves are not collected.

## Where VERA keeps its data

Application data is in one folder:

| Installation | Folder |
|---|---|
| Windows | `%APPDATA%\VERA\` |
| Linux | `~/.config/VERA/` |
| Portable | `data` beside `vera.exe` |

| Item | Content |
|---|---|
| `settings.json` | Preferences, provider connections without keys, recent workbenches |
| `credentials.json` | Keys and sign-in tokens, encrypted where the system allows |
| `scheduled-tasks.json` | [Scheduled tasks](scheduled-tasks.md) and the history of their runs |
| `logs/` | Daily log files |
| `plugins/` | Installed plugins and the programs VERA installed for them |
| `window-state.json` | Window size and position |

Everything that belongs to one project, such as sessions, the document index, artifacts, downloads and run logs, is in the workbench's own `.vera/` folder; see [Workbenches](workbenches.md).
