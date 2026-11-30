# TASK-9594f4e3 diagrams

Illustrates `## Design` in `TASK-9594f4e3.md`. The Design text is authoritative.

Node classes from the Design: added - the vision-camera package (manifest, `camera_tool.py`, `vision_camera/*`), the
registry kind `camera` and its key function, the scripted enumeration and the view renderer; changed - shared
`lab-resources.ts` (schema union and `labResourceKeys`); unchanged - program tools, ResourceLeases, ProgramRunner,
the provisioner, OpenCV and the operating system's camera stack.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    agent["agent run_program"] --> tools["program-tools / claimedResources"]
    tools --> registry["lab-resources.ts: kind camera, camera:usb keys"]:::changed
    tools --> runner["ProgramRunner + ResourceLeases"]
    runner --> helper["camera_tool.py / vision_camera.cli"]:::added
    helper --> devices["devices.py: enumerate, select by identity"]:::added
    helper --> capture["capture.py: inspect, capture, release"]:::added
    helper --> calib["calibration.py: calibrate, validate, undistort"]:::added
    helper --> target["target.py: chessboard SVG"]:::added
    devices --> enum["cv2_enumerate_cameras"]
    capture --> cv["OpenCV VideoCapture (DirectShow / V4L2)"]
    calib --> cvcal["OpenCV calibration"]
    helper --> results[("vision-results/run-id: result.json, report.md, frames")]:::added
    fake["tests: fake enumeration + rendered views"]:::added -.-> enum
```

## Sequence

```mermaid
sequenceDiagram
    participant A as Agent
    participant G as ApprovalGate
    participant R as ProgramRunner
    participant H as camera capture
    participant C as Camera (OpenCV)
    A->>G: run_program camera capture --camera cam1
    G-->>A: approval card (device-read or device-write, cam1 usb:VVVV:PPPP)
    A->>R: approved request
    R->>R: lease camera:usb:vvvv:pppp (BUSY if held)
    R->>H: spawn with VERA_RUN_CONTROL, VERA_REGISTRY_SHA256
    H->>H: registry hash check, enumerate, select one device
    H->>C: open, set controls, read back
    loop frames (bounded, frame timeout)
        H->>C: read
        H->>H: PNG + SHA-256 + quality flags
    end
    H->>C: restore controls, release
    H->>R: state.json released, physical
    R-->>A: exit code, result.json
```

## State

```mermaid
stateDiagram-v2
    [*] --> opening
    opening --> released: camera-unavailable (blocked)
    opening --> configuring: manual setting requested
    opening --> capturing
    configuring --> capturing
    capturing --> restoring: frames done / stop / timeout / error
    restoring --> released
    released --> [*]
```
