# Retro Light design

## Structure

```mermaid
flowchart LR
  classDef changed fill:#faeeda,stroke:#854f0b
  picker[AppearanceSettings]:::changed --> settings[Settings schema]:::changed
  picker --> preview[usePreferences]
  preview --> css[Theme tokens]:::changed
  css --> term[TerminalTab]:::changed
  settings --> chrome[window-chrome]:::changed
```

## Sequence

```mermaid
sequenceDiagram
  actor User
  participant Appearance
  participant Renderer
  participant Main
  User->>Appearance: Select theme
  Appearance->>Renderer: Preview palette
  User->>Appearance: Save
  Appearance->>Main: Persist confirmed theme and apply chrome
```

## State

Not drawn: the existing theme draft and confirmed settings lifecycle is unchanged.
