# Terminal subscription sign-in

```mermaid
flowchart LR
  CLI[Terminal chat] --> Host[CLI session host]
  Host --> Login[Shared subscription login]
  Desktop --> Login
  Login --> Provider[pi-ai OAuth provider]
  Host --> Store[Memory credentials]
  Host --> Gateway[Core gateway]
```

```mermaid
sequenceDiagram
  participant CLI
  participant Browser
  participant Provider
  participant Gateway
  CLI->>Provider: Start OAuth with installation ID
  Provider-->>CLI: Authorization URL
  CLI->>Browser: Open validated URL
  Browser->>Provider: Complete the loopback callback
  Provider-->>CLI: Store subscription credentials in memory
  CLI->>Gateway: Fetch account models and open session
```

```mermaid
stateDiagram-v2
  [*] --> Authorizing
  Authorizing --> Closed: cancellation, timeout or failure
  Authorizing --> Catalog: browser authorization complete
  Catalog --> Closed: no matching model
  Catalog --> Chat: subscription model available
  Chat --> Chat: next prompt
  Chat --> Closed: exit
```
