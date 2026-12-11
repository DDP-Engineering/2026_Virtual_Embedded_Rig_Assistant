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

To use your ChatGPT subscription, run `vera-cli chat --workbench "./board" --provider chatgpt` and complete sign-in in your browser. If the browser cannot return to VERA, paste its final redirect URL into the waiting terminal and press Enter. The input is hidden. Esc or Ctrl+C cancels sign-in. VERA selects the first model listed for your account; use `--model <id>` to select another listed model. Sign-in lasts until you close this TUI. Sign in again to resume a saved session.
