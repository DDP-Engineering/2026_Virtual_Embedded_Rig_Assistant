# Terminal session flow

```mermaid
flowchart LR
 T[Terminal] <-->|Authenticated session requests and masked events| H[VERA Electron profile owner]
 H --> S[Workbench session service]
 H --> V[Protected credential store]
 S --> G[Configured provider gateway]
 S --> P[Workbench tools, plugins and skills]
```
