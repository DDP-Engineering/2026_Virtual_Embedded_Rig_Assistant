(* Symbolic I/O: map in the target PLC configuration. No addresses assigned. *)
VAR_GLOBAL
    DI_StartPressed    : BOOL;
    DI_StopHealthy     : BOOL;
    DI_EStopHealthy    : BOOL;
    DI_TransferBlocked : BOOL;
    DI_CV1RunFb        : BOOL;
    DI_CV2RunFb        : BOOL;
    DI_CV1OverloadOK   : BOOL;
    DI_CV2OverloadOK   : BOOL;
    DO_CV1Contactor    : BOOL;
    DO_CV2Contactor    : BOOL;

    HMI_AutoMode       : BOOL;
    HMI_FaultReset     : BOOL;
    HMI_FaultActive    : BOOL;
    HMI_EStopFault     : BOOL;
    HMI_JamFault       : BOOL;
    HMI_CV1OLFault     : BOOL;
    HMI_CV2OLFault     : BOOL;
    HMI_CV2FbLost      : BOOL;
    HMI_WaitingForCV2  : BOOL;
END_VAR
