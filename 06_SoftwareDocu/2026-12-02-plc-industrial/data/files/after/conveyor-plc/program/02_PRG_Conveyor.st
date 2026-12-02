PROGRAM PRG_Conveyor
VAR
    tTransferJam : TON;
    xStartPrev   : BOOL := TRUE;
    xResetPrev   : BOOL := TRUE;
    xStartEdge   : BOOL;
    xResetEdge   : BOOL;
    xRunRequest  : BOOL := FALSE;
    xRunAuto     : BOOL := FALSE;
    xCV2Proven   : BOOL := FALSE;
END_VAR

(* Call once per cyclic task. All application state must be non-retained. *)
xStartEdge := DI_StartPressed AND NOT xStartPrev;
xResetEdge := HMI_FaultReset AND NOT xResetPrev;
xStartPrev := DI_StartPressed;
xResetPrev := HMI_FaultReset;

tTransferJam(IN := DI_TransferBlocked, PT := T#2s);

(* Reset only while stopped, with commands released and causes clear.
   Reset never starts the line; a Start coincident with Reset is ignored. *)
IF xResetEdge AND NOT DI_StartPressed AND NOT xRunRequest
    AND DI_EStopHealthy AND NOT DI_TransferBlocked
    AND DI_CV1OverloadOK AND DI_CV2OverloadOK
    AND NOT DI_CV1RunFb AND NOT DI_CV2RunFb THEN
    HMI_EStopFault := FALSE;
    HMI_JamFault := FALSE;
    HMI_CV1OLFault := FALSE;
    HMI_CV2OLFault := FALSE;
    HMI_CV2FbLost := FALSE;
END_IF;

(* Set faults before computing either output. *)
IF NOT DI_EStopHealthy THEN
    HMI_EStopFault := TRUE;
END_IF;
IF tTransferJam.Q THEN
    HMI_JamFault := TRUE;
END_IF;
IF NOT DI_CV1OverloadOK THEN
    HMI_CV1OLFault := TRUE;
END_IF;
IF NOT DI_CV2OverloadOK THEN
    HMI_CV2OLFault := TRUE;
END_IF;
(* Do not flag expected feedback dropout on a commanded stop. *)
IF xRunRequest AND xCV2Proven AND NOT DI_CV2RunFb
    AND DI_StopHealthy AND DI_EStopHealthy AND NOT HMI_JamFault
    AND DI_CV1OverloadOK AND DI_CV2OverloadOK
    AND (HMI_AutoMode = xRunAuto) THEN
    HMI_CV2FbLost := TRUE;
END_IF;
HMI_FaultActive := HMI_EStopFault OR HMI_JamFault OR HMI_CV1OLFault
    OR HMI_CV2OLFault OR HMI_CV2FbLost;

(* Stop and mode change take precedence over Start. *)
IF NOT DI_StopHealthy OR HMI_FaultActive THEN
    xRunRequest := FALSE;
ELSIF xRunRequest AND (HMI_AutoMode <> xRunAuto) THEN
    xRunRequest := FALSE;
ELSIF xStartEdge AND NOT HMI_FaultReset AND NOT xRunRequest
    AND NOT DI_CV1RunFb AND NOT DI_CV2RunFb THEN
    xRunAuto := HMI_AutoMode;
    xRunRequest := TRUE;
END_IF;

DO_CV2Contactor := xRunRequest;
IF NOT DO_CV2Contactor THEN
    xCV2Proven := FALSE;
ELSIF DI_CV2RunFb THEN
    xCV2Proven := TRUE;
END_IF;

(* CV1 is enabled only in Auto, with CV2 commanded and feedback present. *)
DO_CV1Contactor := DO_CV2Contactor AND xRunAuto AND DI_CV2RunFb;
HMI_WaitingForCV2 := DO_CV2Contactor AND NOT DI_CV2RunFb;
END_PROGRAM
