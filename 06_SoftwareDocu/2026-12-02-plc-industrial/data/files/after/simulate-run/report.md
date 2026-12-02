# PLC test run: Conveyor commissioning - software logic tests

Simulated scan of the generated Structured Text: no vendor compiler, runtime, I/O or CPU timing; a pass is not a timing test on a real PLC.

Times are simulated scan time (scans x cycle); measuredMs is the host time the simulation took.

- Status: **pass**: 8 passed, 0 failed, 0 skipped, 0 incomplete
- Backend: simulator 0.1.1, time model simulated-scan
- Application: `conveyor-plc` program sha256 `ac3ea204188e8383fac914b80429c11204d677ad285041abb33eadb0cfb7ff6b`, io sha256 `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`
- Prepared plan: `electrical-automation-results/20261202T073007Z-plctest-prepare-4466` sha256 `f25e692d1b38a1181ecb6d40098fa35142079389e8fe7cb9ab5996849bf72c73`

## Scenarios

| Scenario | Requirements | Verdict | Detail |
|---|---|---|---|
| start-sequence | START-SEQUENCE | passed |  |
| cv2-feedback-loss | CV2-FEEDBACK-LOSS | passed |  |
| jam-sustained | JAM-SUSTAINED | passed |  |
| jam-short | JAM-SHORT | passed |  |
| cv1-overload-reset | OVERLOAD-TRIP, OVERLOAD-RESET | passed |  |
| cv2-overload-trip | OVERLOAD-TRIP | passed |  |
| stop-permissive | STOP-PERMISSIVE | passed |  |
| safety-status-permissive | SAFETY-STATUS-PERMISSIVE | passed |  |

## Requirement trace

| Requirement | Scenarios | Verdict |
|---|---|---|
| START-SEQUENCE | start-sequence | passed |
| CV2-FEEDBACK-LOSS | cv2-feedback-loss | passed |
| JAM-SUSTAINED | jam-sustained | passed |
| JAM-SHORT | jam-short | passed |
| OVERLOAD-TRIP | cv1-overload-reset, cv2-overload-trip | passed |
| OVERLOAD-RESET | cv1-overload-reset | passed |
| STOP-PERMISSIVE | stop-permissive | passed |
| SAFETY-STATUS-PERMISSIVE | safety-status-permissive | passed |
