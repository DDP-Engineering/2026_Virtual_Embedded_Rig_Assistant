# TASK-e561a690 diagrams

Illustrates `## Design` in `TASK-e561a690.md`. The Design text is authoritative.

## Structure

Added: `BranchButton` with `BranchingContext`, `BranchOrigin`. Changed: `App`, `SessionWorkspace`, `Transcript`,
`transcript-projection.ts`, `Composer`, `composer-drafts.ts`, `ipc.ts`, `main/index.ts`, `buildSessionMarkdown`, the mock.
Unchanged: `SessionService.branch`, `useImageDrafts`.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    app["App.createBranch"]:::changed ==> workspace["SessionWorkspace"]:::changed
    workspace --> transcript["Transcript"]:::changed
    transcript --> projection["transcript-projection.ts"]:::changed
    transcript ==> button["BranchButton, BranchingContext"]:::added
    transcript ==> origin["BranchOrigin"]:::added
    button ==> app
    origin ==> app
    app ==> drafts["composer-drafts.ts"]:::changed
    app --> images["useImageDrafts"]
    drafts --> composer["Composer"]:::changed
    app ==> contract["ipc.ts: session.branch"]:::changed
    contract ==> main["main/index.ts"]:::changed
    contract ==> mock["mocks/"]:::changed
    main ==> service["SessionService.branch"]
    export["buildSessionMarkdown"]:::changed
```

## Sequence

```mermaid
sequenceDiagram
    participant User
    participant BranchButton
    participant Transcript
    participant App
    participant Main as main/index.ts
    participant SessionService
    User->>BranchButton: activate
    BranchButton->>Transcript: create(beforeTurnId, takeMessage)
    Transcript->>Transcript: read the reading place
    Transcript->>App: createBranch
    App->>Main: session.branch
    Main->>SessionService: branch
    SessionService-->>Main: session and the message left out
    Main-->>App: session, draft
    alt error
        App-->>User: error in the navigation, the original stays open
    else
        App->>App: fill the draft, attach the images
        App->>App: leaveEditor
        App-->>User: the branch, with the focus in its message box
        App-->>Transcript: opened
        Transcript->>Transcript: store the place for the next visit
    end
```

## State

Not drawn: no status or lifecycle changes.
