(* Symbolic I/O only. Map and normalize in the target PLC project. *)
VAR_GLOBAL
    DI_StartPB, DI_StopOK, DI_SafetyOK, DI_JamBlocked : BOOL;
    DI_CV1Running, DI_CV2Running, DI_CV1Trip, DI_CV2Trip : BOOL;
    DO_CV1Contactor, DO_CV2Contactor : BOOL;
END_VAR
