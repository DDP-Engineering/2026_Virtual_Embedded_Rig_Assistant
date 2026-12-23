# VERA help

VERA, the Virtual Embedded Rig Assistant, is a desktop workbench for embedded engineers. You open a project folder as a workbench, and VERA indexes its datasheets, manuals and notes on your computer. An AI agent answers your questions about the project and cites the pages it used; a citation opens the document at that place. Through plugins, the agent can also run the tools of your bench, such as flashing tools, serial monitors or debuggers, always under the permission mode you choose.

## Open help

- Select **Help**, the question mark in the top bar, next to **Toggle right panel**.
- Press F1 to open the help page of the screen you are on.

Help shows the list of pages and the selected page. Links between pages open the linked page inside Help.

Help is installed with VERA, so it works without network. It is shown in the interface language. When a page is not available in that language, the English page is shown instead.

## Ask the agent

The agent can read these help pages too. In any session, ask for example "How do I enable a plugin in VERA?" or "How do I export a session in VERA?", and it looks up the answer in help.

Select a help citation in chat to open the page in the language the agent read.

## Plugin help

Each installed plugin has its own help page: what the plugin does, what it needs and how to ask the agent to use it. You find it in Help, in the page list, and on the plugin's card on the **Plugins** page.

## Pages

| Page | What it covers |
|---|---|
| [Getting started](getting-started.md) | First start, a provider, a first workbench, a first question |
| [Workbenches](workbenches.md) | Create, open, pin and edit workbenches; read-only workbenches; the `.vera/` folder |
| [Chat and sessions](chat-and-sessions.md) | Sessions, steering a running turn, archive, export, detail levels, reasoning |
| [Permissions](permissions.md) | Read-only, Ask, Auto-edit and Bypass; approvals, changes and risk levels |
| [Documents and search](documents-and-search.md) | Indexing, search, citations, the document viewer, downloads |
| [Providers and models](providers.md) | OpenAI, ChatGPT subscription, LM Studio, Ollama and other endpoints |
| [Plugins](plugins.md) | Catalog, install, review and trust, dependencies, configuration, packs |
| [Scheduled tasks](scheduled-tasks.md) | Prompts that VERA runs by itself: times, missed runs, approvals, results |
| [Settings](settings.md) | Appearance, language, updates, web access, keyboard shortcuts |
| [Advanced settings](advanced-settings.md) | Limits you can tune per application, workbench or session |
| [Keyboard shortcuts](shortcuts.md) | All keyboard shortcuts of VERA |
| [Offline installation](offline-install.md) | Installing VERA and plugins on a computer without network |
| [Troubleshooting](troubleshooting.md) | Common problems, logs and where VERA keeps its data |

## About VERA

The version, runtime versions, license and third-party components are in **Settings** → **About**.
