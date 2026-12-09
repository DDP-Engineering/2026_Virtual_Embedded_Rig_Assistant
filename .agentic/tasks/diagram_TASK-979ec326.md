# TASK-979ec326 diagrams

## Structure

Changed: AppearanceSettings, settings schema, themes.css, terminal-tab, window-chrome. Reused: usePreferences.

```mermaid
flowchart LR
  classDef changed fill:#faeeda,stroke:#854f0b
  form[AppearanceSettings]:::changed --> pref[usePreferences]
  pref --> css[themes.css]:::changed
  css --> term[terminal-tab]:::changed
  form --> schema[settings schema]:::changed
  schema --> native[window-chrome]:::changed
```

## Sequence

```mermaid
sequenceDiagram
  actor User
  participant AppearanceSettings
  participant usePreferences
  participant Main
  User->>AppearanceSettings: Select Soft CRT
  AppearanceSettings->>usePreferences: Draft theme
  User->>AppearanceSettings: Save
  AppearanceSettings->>Main: Persist theme and apply native chrome
```

## State

Not drawn: the existing settings draft and confirmation states are unchanged.
