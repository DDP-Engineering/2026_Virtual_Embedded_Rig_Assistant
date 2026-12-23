# TASK-a6d72f07 diagrams

Illustrates `## Design` in `TASK-a6d72f07.md`. The Design text is authoritative.

## Structure

Added: `sign-in-entry.ts`, `background-start.ts`, `start-at-sign-in-setting.tsx`, `installer.nsh`. Changed: `main/index.ts`,
`privacy-settings.tsx`, `update-backend.ts`, `package.mjs`. Unchanged: `DesktopTray`, `TaskScheduler`, the system.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    page["privacy-settings.tsx"]:::changed ==> option["start-at-sign-in-setting.tsx"]:::added
    option == "app.settings.startAtSignIn.*" ==> main["main/index.ts"]:::changed
    main ==> entry["sign-in-entry.ts"]:::added
    main ==> back["background-start.ts"]:::added
    entry ==> system[("login item, autostart folder")]
    updater["update-backend.ts"]:::changed == "moved" ==> entry
    pack["package.mjs"]:::changed ==> nsh["installer.nsh"]:::added
    nsh ==> system
    system == "--background" ==> main
    main --> tray["DesktopTray"]
    main --> scheduler["TaskScheduler"]
```

## Sequence

```mermaid
sequenceDiagram
    participant System
    participant Main as main/index.ts
    participant Back as background-start.ts
    participant Tray as DesktopTray
    participant Scheduler as TaskScheduler
    System->>Main: start with --background
    Main->>Main: createWindow(state, hidden)
    Main->>Back: waitForTray()
    Main->>Scheduler: start()
    alt the desktop has a tray
        Back-->>Main: true
        Main->>Tray: show(language)
    else no tray in 20 seconds, or the icon fails
        Back-->>Main: false
        Main->>Main: revealWindow(window)
    end
```

## State

```mermaid
stateDiagram-v2
    [*] --> Off
    Off --> On: saved as on, the tray option is on too
    On --> Off: saved as off, or the tray option is turned off
    On --> Off: removed or disabled in the system settings
    On --> Off: uninstalled
    On --> On: update, also with another AppImage name
```
