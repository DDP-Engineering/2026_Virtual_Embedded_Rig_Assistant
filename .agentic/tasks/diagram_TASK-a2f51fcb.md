# TASK-a2f51fcb diagrams

Illustrates `## Design` in `TASK-a2f51fcb.md`. The Design text is authoritative.

Node classes: added = credentialGet, loginService, loginPanel, terminalLogins, terminalOp, loginEnv, loginSchemas;
changed = sessionService, programTools, settingsPage, cliSessionHost, desktopIndex; unchanged = credentialFile,
memoryStore.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    loginSchemas["shared login-credentials.ts / terminal-logins.ts"]:::added
    loginPanel["renderer LoginCredentialsPanel (Settings > Logins)"]:::added
    settingsPage["renderer settings.tsx / settings-sections.ts"]:::changed
    terminalLogins["CLI terminal-logins.ts (/logins, /settings row)"]:::added
    desktopIndex["desktop main index.ts (IPC, terminal host, session host)"]:::changed
    terminalOp["desktop terminalLogins op (profile-terminal)"]:::added
    loginService["desktop LoginCredentialService"]:::added
    credentialFile[("CredentialFile login:<ref>")]
    loginEnv["CLI loginCredentialsFromEnvironment"]:::added
    memoryStore[("CLI memory store login:<ref>")]
    cliSessionHost["CLI session-host.ts"]:::changed
    sessionService["core SessionService (storedCredentials)"]:::changed
    credentialGet["core credential_get tool"]:::added
    programTools["core program-tools.ts (no official-tier check)"]:::changed
    settingsPage --> loginPanel
    loginPanel -- "loginCredentials.* IPC" --> desktopIndex
    terminalLogins -- "op logins" --> terminalOp
    terminalOp --> loginService
    desktopIndex --> loginService
    loginService --> credentialFile
    loginSchemas -.-> loginPanel
    loginSchemas -.-> terminalLogins
    loginSchemas -.-> loginService
    desktopIndex -- "storedCredentials" --> sessionService
    loginEnv --> memoryStore
    cliSessionHost --> loginEnv
    cliSessionHost -- "storedCredentials" --> sessionService
    sessionService --> credentialGet
    credentialGet -- "list/read login, mqtt, wokwi, codesys" --> credentialFile
    credentialGet -- "list/read" --> memoryStore
    programTools -- "stdin hand-off, every tier" --> credentialFile
```

## Sequence

```mermaid
sequenceDiagram
    participant U as User
    participant R as Renderer Settings
    participant M as Desktop main LoginCredentialService
    participant S as CredentialFile
    participant A as Agent (model)
    participant T as credential_get
    U->>R: Add login bench-pi (user, password, host)
    R->>M: loginCredentials.save
    M->>S: modify login:bench-pi
    M-->>R: {status: saved}
    A->>T: credential_get {}
    T->>S: list + read login:*, mqtt:*, wokwi:*, codesys:*
    T-->>A: [{scope, ref, username, host, note}] (no passwords)
    A->>T: credential_get {ref: bench-pi}
    T->>S: read login:bench-pi
    T-->>A: {username, password, host, note}
    Note over A,T: read tool: no approval in any permission mode
```

## State

Not drawn: the change adds no lifecycle or status field; a login is either stored or not.
