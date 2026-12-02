PROGRAM PRG_ConveyorLine
VAR
    JamTimer          : TON;
    State             : E_LineState := LINE_IDLE;
    AutoNow           : BOOL;
    AutoPrevious      : BOOL := FALSE;
    ModeChanged       : BOOL;
    StartReleased     : BOOL := FALSE;
    ResetReleased     : BOOL := FALSE;
    StartPressed      : BOOL;
    ResetPressed      : BOOL;
    ControlsOK        : BOOL;
    ResetAccepted     : BOOL;
    FaultActive       : BOOL;
    JamLatched        : BOOL := FALSE;
    CV1TripLatched    : BOOL := FALSE;
    CV2TripLatched    : BOOL := FALSE;
    CV2LostLatched    : BOOL := FALSE;
END_VAR

(* Standard control only: DI_SafetyOK is status from an independent safety system. *)
(* Require an observed release before accepting a press, including at startup. *)
AutoNow := HMI_AutoSelect;
ModeChanged := AutoNow <> AutoPrevious;
StartPressed := DI_StartPB AND StartReleased;
ResetPressed := HMI_FaultReset AND ResetReleased;

ControlsOK := DI_SafetyOK AND DI_StopOK;

(* Monitor continuously, including while idle. *)
JamTimer(IN := DI_JamBlocked, PT := T#2s);

IF JamTimer.Q THEN
    JamLatched := TRUE;
END_IF;

IF DI_CV1Trip THEN
    CV1TripLatched := TRUE;
END_IF;

IF DI_CV2Trip THEN
    CV2TripLatched := TRUE;
END_IF;

(* Fault on loss of proven CV2 feedback while still requesting a run. *)
IF (State = LINE_RUN) AND NOT DI_CV2Running
    AND ControlsOK AND NOT ModeChanged
    AND (AutoNow OR DI_StartPB) THEN
    CV2LostLatched := TRUE;
END_IF;

ResetAccepted := ResetPressed AND ControlsOK
    AND (State = LINE_IDLE)
    AND NOT DI_JamBlocked AND NOT DI_CV1Trip AND NOT DI_CV2Trip
    AND NOT DI_CV1Running AND NOT DI_CV2Running;

IF ResetAccepted THEN
    JamLatched := FALSE;
    CV1TripLatched := FALSE;
    CV2TripLatched := FALSE;
    CV2LostLatched := FALSE;
END_IF;

FaultActive := JamLatched OR CV1TripLatched
    OR CV2TripLatched OR CV2LostLatched;

(* Stop, fault, and mode change take precedence over Start. *)
IF NOT ControlsOK OR FaultActive OR ModeChanged OR ResetAccepted
    OR ((NOT AutoNow) AND (NOT DI_StartPB)) THEN
    State := LINE_IDLE;
ELSE
    CASE State OF
        LINE_IDLE:
            (* Reject a new start if either feedback is already on. *)
            IF StartPressed AND NOT DI_CV1Running AND NOT DI_CV2Running THEN
                State := LINE_START_CV2;
            END_IF;

        LINE_START_CV2:
            IF DI_CV2Running THEN
                State := LINE_RUN;
            END_IF;

        LINE_RUN:
            IF NOT DI_CV2Running THEN
                State := LINE_IDLE;
            END_IF;

        ELSE
            State := LINE_IDLE;
    END_CASE;
END_IF;

(* Single point of assignment; CV1 always depends on current CV2 feedback. *)
DO_CV2Contactor := ControlsOK AND NOT FaultActive
    AND ((State = LINE_START_CV2) OR (State = LINE_RUN));

DO_CV1Contactor := DO_CV2Contactor
    AND (State = LINE_RUN) AND DI_CV2Running;

HMI_LineState := State;
HMI_JamFault := JamLatched;
HMI_CV1Overload := CV1TripLatched;
HMI_CV2Overload := CV2TripLatched;
HMI_CV2FeedbackLost := CV2LostLatched;

StartReleased := NOT DI_StartPB;
ResetReleased := NOT HMI_FaultReset;
AutoPrevious := AutoNow;
END_PROGRAM
