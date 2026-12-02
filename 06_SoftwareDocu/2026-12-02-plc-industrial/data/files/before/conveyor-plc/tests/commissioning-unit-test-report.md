# Conveyor PLC — offline commissioning unit-test report

**Overall: PASS (8/8 passed)**

Run UTC: 2026-12-02T07:16:47+00:00

Method: the Python subset interpreter parses and executes the four checked-in ST units. Each test starts with fresh state in AUTO and stimulates only symbolic DI/HMI inputs. The test clock advances by 10 ms per scan; modeled TON timing starts at the first scan that sees IN true. This is not a measurement of PLC task or field timing.

| Test | Acceptance criterion | Result |
|---|---|---|
| test_01_start_sequence | CV2 commands first; CV1 waits for CV2 running feedback | PASS |
| test_02_cv2_feedback_loss | CV2 feedback loss drops both commands and latches the fault | PASS |
| test_03_persistent_jam | Persistent jam: clear through 1990 ms, trip at modeled 2000 ms and still tripped at 2010 ms | PASS |
| test_04_short_jam | Two 1990 ms interruptions do not trip or accumulate time | PASS |
| test_05_cv1_overload_and_reset | CV1 overload latch, rejected resets, accepted fresh reset, and restart | PASS |
| test_06_cv2_overload_and_reset | CV2 overload latch, rejected resets, accepted fresh reset, and restart | PASS |
| test_07_stop_permissive | Stop status inhibits start and drops commands; restoration with held Start does not restart | PASS |
| test_08_safety_status_permissive | Safety status inhibits start and drops commands; restoration with held Start does not restart | PASS |

## Scope limits

No vendor compiler or PLC runtime was used. No field I/O was accessed or forced. The permissive test checks only the standard-control response to DI_SafetyOK; it does not validate the independent safety system. Field wiring/polarity, actual stop and reaction times, feedback proving the required physical condition, and safety validation remain commissioning checks. Manual-mode behavior is outside this run.

## Tested source (SHA-256)

- `program/E_LineState.st`: `38ae2b6c2058c76bbf4d066a4902cbfc3dfbee089e97c658c17b78337f5689ae`
- `program/GVL_IO.st`: `b2eaf10c98f2c39380d768a803bd6a501e35ad966735dae877a81a005514976f`
- `program/GVL_HMI.st`: `125fce52a16684e89a4c382c7c8a375c9ef06c761b566ff1a01b48e4409d9d55`
- `program/PRG_ConveyorLine.st`: `838c18c2c42ba3043e84eaa9116a461f7ec3f89a9c7713839e08e19d96ba1394`

- `tests/test_conveyor.py`: `65c1636c4ad384a758be0530d30854738aadf5ba4c452b2bbc11abd038bff66d`

## Runner output

```text
test_01_start_sequence (__main__.ConveyorTests.test_01_start_sequence) ... ok
test_02_cv2_feedback_loss (__main__.ConveyorTests.test_02_cv2_feedback_loss) ... ok
test_03_persistent_jam (__main__.ConveyorTests.test_03_persistent_jam) ... ok
test_04_short_jam (__main__.ConveyorTests.test_04_short_jam) ... ok
test_05_cv1_overload_and_reset (__main__.ConveyorTests.test_05_cv1_overload_and_reset) ... ok
test_06_cv2_overload_and_reset (__main__.ConveyorTests.test_06_cv2_overload_and_reset) ... ok
test_07_stop_permissive (__main__.ConveyorTests.test_07_stop_permissive) ... ok
test_08_safety_status_permissive (__main__.ConveyorTests.test_08_safety_status_permissive) ... ok

----------------------------------------------------------------------
Ran 8 tests in 0.016s

OK
```
