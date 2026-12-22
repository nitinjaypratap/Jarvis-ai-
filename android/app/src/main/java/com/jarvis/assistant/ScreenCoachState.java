package com.jarvis.assistant;

import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.json.JSONObject;

/**
 * Process-wide single source of truth for JARVIS Screen Coach & Action Agent status so
 * Notification actions, Screencasting Guide UI, Settings → Screen Coach, Floating Dock,
 * and ScreenCoachService remain synchronized without leaking Activity references.
 */
public final class ScreenCoachState {

    public enum Status {
        OFF,
        ACTIVE,
        PAUSED
    }

    public interface Listener {
        void onStateChanged(Snapshot snapshot);
    }

    public static final class Snapshot {
        public final Status status;
        public final boolean privacyPaused;
        public final int overlayDurationSec;
        public final boolean hasProjection;
        public final boolean overlayVisible;
        public final String lastReply;
        public final String lastError;
        public final String lastModelUsed;
        public final String controlMode;
        public final boolean agentActive;
        public final boolean agentPaused;
        public final String agentGoal;
        public final int agentStep;
        public final int agentMaxSteps;
        public final String agentStatusText;
        public final String pendingApprovalReason;
        public final String agentPhase;
        public final String agentOutcome;
        public final String agentPlanSummary;
        public final int agentProgressPercent;
        public final int routeLevel;
        public final long routingLatencyMs;
        public final long aiLatencyMs;
        public final long screenAnalysisLatencyMs;
        public final long actionLatencyMs;
        public final int apiCallCount;
        public final int failedActionCount;
        public final long taskDurationMs;
        public final long updatedAtMs;

        Snapshot(
            Status status,
            boolean privacyPaused,
            int overlayDurationSec,
            boolean hasProjection,
            boolean overlayVisible,
            String lastReply,
            String lastError,
            String lastModelUsed,
            String controlMode,
            boolean agentActive,
            boolean agentPaused,
            String agentGoal,
            int agentStep,
            int agentMaxSteps,
            String agentStatusText,
            String pendingApprovalReason,
            String agentPhase,
            String agentOutcome,
            String agentPlanSummary,
            int agentProgressPercent,
            int routeLevel,
            long routingLatencyMs,
            long aiLatencyMs,
            long screenAnalysisLatencyMs,
            long actionLatencyMs,
            int apiCallCount,
            int failedActionCount,
            long taskDurationMs,
            long updatedAtMs
        ) {
            this.status = status;
            this.privacyPaused = privacyPaused;
            this.overlayDurationSec = overlayDurationSec;
            this.hasProjection = hasProjection;
            this.overlayVisible = overlayVisible;
            this.lastReply = lastReply != null ? lastReply : "";
            this.lastError = lastError != null ? lastError : "";
            this.lastModelUsed = lastModelUsed != null ? lastModelUsed : "";
            this.controlMode = SettingsRepository.CONTROL_MODE_AUTO.equals(controlMode)
                ? SettingsRepository.CONTROL_MODE_AUTO
                : SettingsRepository.CONTROL_MODE_GUIDE;
            this.agentActive = agentActive;
            this.agentPaused = agentPaused;
            this.agentGoal = agentGoal != null ? agentGoal : "";
            this.agentStep = agentStep;
            this.agentMaxSteps = agentMaxSteps;
            this.agentStatusText = agentStatusText != null ? agentStatusText : "";
            this.pendingApprovalReason = pendingApprovalReason != null ? pendingApprovalReason : "";
            this.agentPhase = agentPhase != null ? agentPhase : ActionAgentModels.PHASE_IDLE;
            this.agentOutcome = agentOutcome != null ? agentOutcome : "";
            this.agentPlanSummary = agentPlanSummary != null ? agentPlanSummary : "";
            this.agentProgressPercent = Math.max(0, Math.min(100, agentProgressPercent));
            this.routeLevel = routeLevel;
            this.routingLatencyMs = Math.max(0L, routingLatencyMs);
            this.aiLatencyMs = Math.max(0L, aiLatencyMs);
            this.screenAnalysisLatencyMs = Math.max(0L, screenAnalysisLatencyMs);
            this.actionLatencyMs = Math.max(0L, actionLatencyMs);
            this.apiCallCount = Math.max(0, apiCallCount);
            this.failedActionCount = Math.max(0, failedActionCount);
            this.taskDurationMs = Math.max(0L, taskDurationMs);
            this.updatedAtMs = updatedAtMs;
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("status", status.name().toLowerCase());
                obj.put("privacyPaused", privacyPaused);
                obj.put("overlayDurationSec", overlayDurationSec);
                obj.put("hasProjection", hasProjection);
                obj.put("overlayVisible", overlayVisible);
                obj.put("lastReply", lastReply);
                obj.put("lastError", lastError);
                obj.put("lastModelUsed", lastModelUsed);
                obj.put("controlMode", controlMode);
                obj.put("agentActive", agentActive);
                obj.put("agentPaused", agentPaused);
                obj.put("agentGoal", agentGoal);
                obj.put("agentStep", agentStep);
                obj.put("agentMaxSteps", agentMaxSteps);
                obj.put("agentStatusText", agentStatusText);
                obj.put("pendingApprovalReason", pendingApprovalReason);
                obj.put("agentPhase", agentPhase);
                obj.put("agentOutcome", agentOutcome);
                obj.put("agentPlanSummary", agentPlanSummary);
                obj.put("agentProgressPercent", agentProgressPercent);
                obj.put("routeLevel", routeLevel);
                obj.put("routingLatencyMs", routingLatencyMs);
                obj.put("aiLatencyMs", aiLatencyMs);
                obj.put("screenAnalysisLatencyMs", screenAnalysisLatencyMs);
                obj.put("actionLatencyMs", actionLatencyMs);
                obj.put("apiCallCount", apiCallCount);
                obj.put("failedActionCount", failedActionCount);
                obj.put("taskDurationMs", taskDurationMs);
                obj.put("updatedAtMs", updatedAtMs);
            } catch (Exception ignored) {
                // Return partial JSON on unexpected org.json issue
            }
            return obj;
        }
    }

    private static volatile ScreenCoachState instance;

    private final List<Listener> listeners = new CopyOnWriteArrayList<>();

    private Status status = Status.OFF;
    private boolean privacyPaused = false;
    private int overlayDurationSec = SettingsRepository.DEFAULT_SCREEN_COACH_OVERLAY_SEC;
    private boolean hasProjection = false;
    private boolean overlayVisible = false;
    private String lastReply = "";
    private String lastError = "";
    private String lastModelUsed = "";
    private String controlMode = SettingsRepository.CONTROL_MODE_GUIDE;
    private boolean agentActive = false;
    private boolean agentPaused = false;
    private String agentGoal = "";
    private int agentStep = 0;
    private int agentMaxSteps = ActionAgentModels.DEFAULT_MAX_STEPS;
    private String agentStatusText = "";
    private String pendingApprovalReason = "";
    private String agentPhase = ActionAgentModels.PHASE_IDLE;
    private String agentOutcome = "";
    private String agentPlanSummary = "";
    private int agentProgressPercent = 0;
    private int routeLevel = 0;
    private long routingLatencyMs = 0L;
    private long aiLatencyMs = 0L;
    private long screenAnalysisLatencyMs = 0L;
    private long actionLatencyMs = 0L;
    private int apiCallCount = 0;
    private int failedActionCount = 0;
    private long taskDurationMs = 0L;
    private long updatedAtMs = System.currentTimeMillis();

    private ScreenCoachState() {}

    public static ScreenCoachState getInstance() {
        if (instance == null) {
            synchronized (ScreenCoachState.class) {
                if (instance == null) {
                    instance = new ScreenCoachState();
                }
            }
        }
        return instance;
    }

    public void addListener(Listener listener) {
        if (listener != null && !listeners.contains(listener)) {
            listeners.add(listener);
        }
    }

    public void removeListener(Listener listener) {
        if (listener != null) {
            listeners.remove(listener);
        }
    }

    public synchronized Snapshot getSnapshot() {
        return new Snapshot(
            status,
            privacyPaused,
            overlayDurationSec,
            hasProjection,
            overlayVisible,
            lastReply,
            lastError,
            lastModelUsed,
            controlMode,
            agentActive,
            agentPaused,
            agentGoal,
            agentStep,
            agentMaxSteps,
            agentStatusText,
            pendingApprovalReason,
            agentPhase,
            agentOutcome,
            agentPlanSummary,
            agentProgressPercent,
            routeLevel,
            routingLatencyMs,
            aiLatencyMs,
            screenAnalysisLatencyMs,
            actionLatencyMs,
            apiCallCount,
            failedActionCount,
            taskDurationMs,
            updatedAtMs
        );
    }

    public void updateFromService(
        Status nextStatus,
        boolean nextPrivacyPaused,
        boolean nextHasProjection,
        boolean nextOverlayVisible
    ) {
        Snapshot snap;
        synchronized (this) {
            this.status = nextStatus != null ? nextStatus : Status.OFF;
            this.privacyPaused = nextPrivacyPaused;
            this.hasProjection = nextHasProjection;
            this.overlayVisible = nextOverlayVisible;
            this.updatedAtMs = System.currentTimeMillis();
            snap = getSnapshot();
        }
        notifyListeners(snap);
    }

    public void setPrivacyPaused(boolean paused) {
        Snapshot snap;
        synchronized (this) {
            this.privacyPaused = paused;
            if (this.hasProjection) {
                this.status = paused ? Status.PAUSED : Status.ACTIVE;
            }
            this.updatedAtMs = System.currentTimeMillis();
            snap = getSnapshot();
        }
        notifyListeners(snap);
    }

    public void setOverlayDurationSec(int seconds) {
        int normalized = (seconds == 0 || seconds == 3 || seconds == 5 || seconds == 8)
            ? seconds
            : SettingsRepository.DEFAULT_SCREEN_COACH_OVERLAY_SEC;
        Snapshot snap;
        synchronized (this) {
            this.overlayDurationSec = normalized;
            this.updatedAtMs = System.currentTimeMillis();
            snap = getSnapshot();
        }
        notifyListeners(snap);
    }

    public void setControlMode(String mode) {
        String normalized = SettingsRepository.CONTROL_MODE_AUTO.equalsIgnoreCase(mode != null ? mode.trim() : "")
            ? SettingsRepository.CONTROL_MODE_AUTO
            : SettingsRepository.CONTROL_MODE_GUIDE;
        Snapshot snap;
        synchronized (this) {
            this.controlMode = normalized;
            this.updatedAtMs = System.currentTimeMillis();
            snap = getSnapshot();
        }
        notifyListeners(snap);
    }

    public void updateAgentState(
        boolean active,
        boolean paused,
        String goal,
        int step,
        int maxSteps,
        String statusText,
        String approvalReason
    ) {
        String derivedPhase = paused
            ? ActionAgentModels.PHASE_PAUSED
            : (active ? ActionAgentModels.PHASE_EXECUTING : this.agentPhase);
        int derivedPct = maxSteps > 0
            ? Math.max(0, Math.min(100, Math.round((Math.max(0, step) * 100f) / maxSteps)))
            : 0;
        updateAgentProgress(
            active,
            paused,
            goal,
            step,
            maxSteps,
            statusText,
            approvalReason,
            derivedPhase,
            this.agentOutcome,
            this.agentPlanSummary,
            derivedPct
        );
    }

    public void updateAgentProgress(
        boolean active,
        boolean paused,
        String goal,
        int step,
        int maxSteps,
        String statusText,
        String approvalReason,
        String phase,
        String outcome,
        String planSummary,
        int progressPercent
    ) {
        Snapshot snap;
        synchronized (this) {
            this.agentActive = active;
            this.agentPaused = paused;
            this.agentGoal = goal != null ? goal : "";
            this.agentStep = Math.max(0, step);
            this.agentMaxSteps = Math.max(1, maxSteps);
            this.agentStatusText = statusText != null ? statusText : "";
            this.pendingApprovalReason = approvalReason != null ? approvalReason : "";
            this.agentPhase = phase != null ? phase : ActionAgentModels.PHASE_IDLE;
            this.agentOutcome = outcome != null ? outcome : "";
            this.agentPlanSummary = planSummary != null ? planSummary : "";
            this.agentProgressPercent = Math.max(0, Math.min(100, progressPercent));
            this.updatedAtMs = System.currentTimeMillis();
            snap = getSnapshot();
        }
        notifyListeners(snap);
    }

    public void updateAgentMetrics(
        int routeLevel,
        long routingLatencyMs,
        long aiLatencyMs,
        long screenAnalysisLatencyMs,
        long actionLatencyMs,
        int apiCallCount,
        int failedActionCount,
        long taskDurationMs
    ) {
        Snapshot snap;
        synchronized (this) {
            this.routeLevel = routeLevel;
            this.routingLatencyMs = Math.max(0L, routingLatencyMs);
            this.aiLatencyMs = Math.max(0L, aiLatencyMs);
            this.screenAnalysisLatencyMs = Math.max(0L, screenAnalysisLatencyMs);
            this.actionLatencyMs = Math.max(0L, actionLatencyMs);
            this.apiCallCount = Math.max(0, apiCallCount);
            this.failedActionCount = Math.max(0, failedActionCount);
            this.taskDurationMs = Math.max(0L, taskDurationMs);
            this.updatedAtMs = System.currentTimeMillis();
            snap = getSnapshot();
        }
        notifyListeners(snap);
    }

    public void setLastReply(String reply, String modelUsed) {
        Snapshot snap;
        synchronized (this) {
            this.lastReply = reply != null ? reply : "";
            this.lastModelUsed = modelUsed != null ? modelUsed : "";
            this.lastError = "";
            this.updatedAtMs = System.currentTimeMillis();
            snap = getSnapshot();
        }
        notifyListeners(snap);
    }

    public void setLastError(String error) {
        Snapshot snap;
        synchronized (this) {
            this.lastError = error != null ? error : "";
            this.updatedAtMs = System.currentTimeMillis();
            snap = getSnapshot();
        }
        notifyListeners(snap);
    }

    public void resetOff() {
        Snapshot snap;
        synchronized (this) {
            this.status = Status.OFF;
            this.hasProjection = false;
            this.overlayVisible = false;
            this.agentActive = false;
            this.agentPaused = false;
            this.agentGoal = "";
            this.agentStep = 0;
            this.agentStatusText = "";
            this.pendingApprovalReason = "";
            this.agentPhase = ActionAgentModels.PHASE_IDLE;
            this.agentOutcome = "";
            this.agentPlanSummary = "";
            this.agentProgressPercent = 0;
            this.updatedAtMs = System.currentTimeMillis();
            snap = getSnapshot();
        }
        notifyListeners(snap);
    }

    private void notifyListeners(Snapshot snapshot) {
        for (Listener listener : listeners) {
            try {
                listener.onStateChanged(snapshot);
            } catch (Exception ignored) {
                // Keep broadcasting to remaining listeners
            }
        }
    }
}
