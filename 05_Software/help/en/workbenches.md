# Workbenches

A workbench is a project folder that VERA works in: sources, datasheets, schematics, logs and notes. VERA keeps its own data for the folder in a `.vera/` subfolder and does not move or convert your other files. Each workbench has its own sessions, document index, instructions and enabled plugins.

## Create a workbench

1. Select **New Workbench** in the sidebar.
2. Under **General**, select **Choose folder** and pick the folder. **Workbench name** is filled in from the folder name; change it if you like.
3. Under **Documents & RAG**, check the documentation folders VERA found, or select **Add folder…**. The preview line shows how many documents will be indexed. **Advanced: include and exclude patterns** lets you edit the patterns directly.
4. Optionally adjust the other sections (see the table below).
5. Select **Create a workbench** at the top right.

If the folder already is a workbench, VERA offers **Open this workbench** instead. An existing `.vera/WORKBENCH.md` is kept unchanged. Otherwise, if the folder root holds `AGENTS.md`, `CLAUDE.md`, `QWEN.md`, `GEMINI.md` or `.github/copilot-instructions.md`, the first of them in that order fills **Instructions**; edit the text before **Create a workbench**. Later changes to that file are not copied.

Use a folder on a local disk. Network shares are not supported.

## Open, recent and pinned workbenches

- **Open Workbench** opens a folder that already contains `.vera/workbench.yaml`. For any other folder it continues in **New Workbench** with that folder chosen.
- The sidebar lists your recent workbenches. Pinned workbenches stay at the top.
- Each row has a **Workbench actions** menu: **Pin** or **Unpin**, **Move up**, **Move down**, **Edit workbench**, **Open in Explorer**, **Close workbench** and **Remove from list**.
- **Remove from list** only removes the entry; no file is deleted.
- If a folder was moved or deleted, its entry shows **Folder missing**. Remove it from the list, or open the folder at its new place.
- **Show sessions** and **Hide sessions** expand or collapse the sessions of a workbench in the sidebar.
- When VERA starts, it reopens the workbench that was open when it last closed, on its last session. After **Close workbench**, VERA starts without a workbench.

Select a workbench name to see its **Workbench overview**: the conversation model, the permission mode, the indexed and excluded sources and the sessions.

## Edit a workbench

Select **Edit workbench** on the overview or in the row menu. Change the sections, then select **Save** at the top right; **Cancel** discards your changes. If you leave with unsaved changes, VERA asks first.

| Section | What it sets |
|---|---|
| **General** | Name and description |
| **Interface** | **Right panel tabs** visibility |
| **Documents & RAG** | Which folders and files are indexed |
| **Agent and chat** | Default model, default permission mode, **Detail level**, **Memory** |
| **Instructions** | The text of `.vera/WORKBENCH.md`, which the agent reads in every session |
| **Tools** | General VERA tools: files, search, documents, planning, skills/help, terminal and generic execution |
| **Skills** | Workbench and user skills: enable, create and edit them |
| **Indexing** | Embedding settings and the defaults of the agent's document search |
| **Plugins** | Enabled plugins, their specialized tool allowances and programs, and shared electrical / automation tools |

Keep the instructions short and factual: the board, the MCU, the toolchain, conventions. By default, the agent receives the first 16 KiB of the file. Set **Workbench instructions limit (KiB)** in **Edit workbench > Advanced** to change the limit for this workbench. VERA saves the full text and warns when only a prefix fits.

Above the text, the **Prompt** row sets what VERA adds to your request. **Core** is always on: the rules the tools, permissions and safety need, with no role or function. **Environment context** follows (see below), then **Role**, a drop-down where you choose one role or **No role**: **System architect**, **Electronics assistant**, **Component procurement**, **Simulation and analysis**, **PCB layout designer**, **Embedded developer**, **Software developer**, **Debugger**, **Automation designer**, **Tester**, **Compliance engineer**, **Manufacturing engineer**, **Design reviewer** and **Technical writer**. Hover over a role to read what it adds. The role names VERA's function and adds its own rules; with a role, the agent also inspects files before editing, verifies its edits and answers in your language. With **No role**, the agent follows your request as written; citations it does give still work. A new workbench starts with Electronics assistant. The choice is the default role of new sessions; each session can change its own role with **Role** next to the message box. A session keeps its role, also after a restart, and sessions that already ran before roles existed keep the rules they had. Expand **Prompt preview** to read and copy the system prompt your current choices produce. Your own roles from Settings → Roles follow the built-in roles. A workbench whose role is not defined on this computer, for example one created on another computer, shows **Missing role** and uses Electronics assistant until you choose another role or define that role.

**Environment context**, between Core and Role, gives new sessions the machine they work on. At its first request a session records the operating system name, version and build, the CPU model and core count, the total RAM, the workbench and additional folders, the Git branch, commit and whether tracked files have uncommitted changes, and the serial ports with their description, manufacturer and USB IDs. The agent receives this block with every request of that session, unchanged, also after a restart; a new session records it again. A part that cannot be read within 5 seconds is shown as unavailable. Each message you send also carries your local date, time and time zone for the agent; the chat shows your text only. All of this goes to the model provider you chose. It is on by default; turn it off for a workbench whose machine details should not reach the model provider. The setting applies to new sessions; with **Prompt preview** open, turning it on adds the block with this machine's current values.

## Skills

Skills are reusable agent instructions. Open **Edit workbench > Skills** or **Skills** in the session’s **Instructions and skills** tab. Choose which skills to make available and select **Save**. **Cancel** discards your activation changes.

Select **Create skill**, enter a name using lowercase letters (a–z), digits and hyphens (1–64 characters), then choose **This workbench** or **All my workbenches**. The latter stores the skill in your current VERA user profile; it is not shared automatically with other users or installations. **Create and edit** opens a template: complete its description and procedure, then **Save**. **Cancel** abandons unfinished edits, not the already created skill.

Workbench and user skills offer **Edit instructions**. Official and plugin skills offer read-only **View instructions**. **Refresh list** reads the list again; **Retry** appears only after a failed operation and retries that operation. In a read-only workbench you can refresh and view instructions but cannot change skills. **Close** or Escape closes the dialog; Escape first abandons an open creation or instruction form.

## Right panel tabs

Open **Edit workbench > Interface > Right panel tabs**. Tabs appear in this order. A check mark shows which tabs are enabled for a new workbench.

1. **Files** ✓
2. **Changes and artifacts** ✓
3. **Plan** ✓
4. **Bookmarks**
5. **Runs**
6. **Terminal** ✓
7. **Instructions and skills**

**Restore defaults** resets the draft to the default selection. **Save** applies it and **Cancel** discards it.

Switching workbenches selects **Files** if it is visible, or the first available tab otherwise.

Saving updates every session of this workbench immediately, including after reopening or restarting VERA. Other workbenches keep their own selection. Hiding the active tab selects the first remaining tab in the normal order. Hiding every tab closes the right panel and removes its usual open button. **Right panel tabs** remains available on the main page, and **Edit workbench** stays accessible from the overview and sidebar menu.

Arrow keys, Home and End visit only visible tabs. The terminal shortcut never reveals a hidden tab; it offers a link to these workbench settings instead. Hiding tabs only changes presentation: stored instructions, files, changes, artifacts, plans and history remain intact, agent tools still work, and running terminals and programs continue. Close is always available while the panel is displayed and is not a configurable tab.

## Read-only workbenches

A workbench opens read-only when another VERA process already has it open, for example a second VERA installation. You can read sessions, browse and open files, and export sessions, but you cannot send messages or save settings. Close the other instance and open the workbench again to work in it.

## The .vera folder

| Item | Content |
|---|---|
| `workbench.yaml` | The workbench configuration; edit it through **Edit workbench** |
| `WORKBENCH.md` | The instructions for the agent |
| `.veraignore` | Optional rules for files that the agent and the index must not see |
| `skills/` | Skills of this workbench |
| `plugins/` | Plugin packages shared with the project |
| `vera.db` | Sessions, approvals, changes and the document index |
| `artifacts/`, `downloads/`, `runs/` | Session artifacts, downloaded files, program run logs |

`.vera/` contains a `.gitignore` that keeps only the configuration, instructions, `.veraignore` and skills under version control. The agent cannot change `workbench.yaml` or `.vera/plugins`, in any permission mode.

`.veraignore` uses the same pattern syntax as `.gitignore`. The folders `.vera`, `.git` and `node_modules` are always ignored.

## Additional folders

In **Edit workbench > General > Additional folders**, choose **Add folder** and select an absolute folder, for example a sibling repository. **Save** grants access; **Cancel** discards the selection. The overview lists the saved folders. Remove a folder and Save to revoke access immediately, including pending operations. Read-only workbenches cannot change these grants.

The ordinary read, list, glob, grep, write and edit tools and shell working directories can use these folders with the same Ask or Auto-edit approvals as the workbench. Give outside paths as absolute paths; relative paths still start at the main workbench. Outside sources use absolute identities without local document citations. Ignore rules still apply, and VERA application data is refused even through links. Adding folders does not index them: indexes, logs, artifacts and generated data stay in the main workbench. Commands retain OS account permissions and are not sandboxed.

## Memory

At the end of **Edit workbench > Agent and chat**, under **Memory**, choose whether the agent uses memory in this workbench, then Save or Cancel at the top right. See [Chat and sessions](chat-and-sessions.md) for agent memory.
