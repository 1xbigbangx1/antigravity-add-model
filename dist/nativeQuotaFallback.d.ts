export interface FallbackModelRef {
    name: string;
    displayName?: string;
    provider?: string;
    apiUrl?: string;
    enabled?: boolean;
}
export interface NativeFallbackSettings {
    version: 1;
    enabled: boolean;
    singleModelName: string;
    orchestration: {
        plannerModelName: string;
        executorModelName: string;
    };
    recoveryPolicy: 'automatic' | 'manual';
}
export interface NativeFallbackContext {
    conversationId: string;
    rootConversationId?: string;
    mode: 'single' | 'orchestrator';
    role: 'single' | 'planner' | 'executor' | 'subagent';
    originalModel: string;
}
export interface NativeFallbackState {
    conversationId: string;
    mode: 'single' | 'orchestrator';
    originalModel: string;
    activatedAt: number;
    retryAt: number;
    nativeSelection?: {
        modelValue: number;
        plannerValue?: number | string;
        reserveValue?: number;
    };
    usedModels?: Partial<Record<NativeFallbackContext['role'], string>>;
}
export declare function eligibleFallbackModel(model: FallbackModelRef): boolean;
/** Reserves stay empty until the user chooses one; nothing is preselected. */
export declare function defaultFallbackSettings(): NativeFallbackSettings;
export declare function validateFallbackSettings(value: unknown, models: FallbackModelRef[], allowUnavailable?: boolean): NativeFallbackSettings;
export declare function quotaResetDelay(status: number, body: string, retryAfter?: string | string[], now?: number): number | undefined;
export declare class NativeFallbackManager {
    readonly directory: string;
    private readonly now;
    readonly settingsFile: string;
    readonly stateFile: string;
    private readonly probes;
    private readonly contexts;
    private readonly selections;
    constructor(directory: string, now?: () => number);
    registerContext(value: unknown): void;
    /**
     * Conversation identity comes from native request labels. Planner/executor roles use the
     * structured `exit_plan_mode` and `enter_plan_mode` capabilities; prompt text is never used.
     * A renderer-registered context is authoritative; without one the proxy infers the mode
     * from the same structured tools and fails closed on ambiguous hand-off capabilities.
     */
    contextForRequest(body: Record<string, unknown>, originalModel: string): NativeFallbackContext | undefined;
    settings(models: FallbackModelRef[]): NativeFallbackSettings;
    save(value: unknown, models: FallbackModelRef[]): NativeFallbackSettings;
    states(): NativeFallbackState[];
    private key;
    /** A missing, disabled or replaced reserve is not an error: callers keep the original response. */
    private target;
    route(context: NativeFallbackContext, models: FallbackModelRef[]): FallbackModelRef | undefined;
    activate(context: NativeFallbackContext, status: number, body: string, models: FallbackModelRef[], retryAfter?: string | string[]): FallbackModelRef | undefined;
    activatePreflight(value: unknown, models: FallbackModelRef[]): void;
    officialSuccess(context: NativeFallbackContext): void;
    officialFailure(context: NativeFallbackContext): void;
    deferRecovery(conversationId: string): void;
    markNativeReserve(conversationId: string, reserveValue: number): void;
    recordUse(context: NativeFallbackContext, name: string): void;
    reset(conversationId?: string): void;
}
export declare function getNativeFallbackManager(directory: string): NativeFallbackManager;
//# sourceMappingURL=nativeQuotaFallback.d.ts.map