package com.jarvis.assistant;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Deterministic Multi-Step Task Planner for JARVIS Phase 6.
 * Structures tasks as GOAL -> PLAN -> ACTION -> OBSERVATION -> VERIFICATION -> RESULT
 * so common multi-step flows (like "Open YouTube and search latest AI news" or
 * "Chrome mein Python search karo") complete locally with 0 Gemini calls when UI nodes
 * are available, replanning or escalating to Gemini Hydrogen only on failure/unexpected UI.
 */
public final class ScreenAgentPlanner {

    private ScreenAgentPlanner() {}

    public enum StepKind {
        OPEN_APP,
        OPEN_SEARCH_UI,
        TYPE_QUERY_AND_SUBMIT,
        VERIFY_SEARCH_RESULTS,
        CLICK_NAMED_CONTROL,
        SCROLL,
        GLOBAL_NAV,
        VERIFY_PACKAGE
    }

    public static final class PlanStep {
        public final StepKind kind;
        public final String label;
        public final String targetApp;
        public final String query;
        public final String expectedPackagePrefix;
        public int attempts = 0;

        public PlanStep(
            StepKind kind,
            String label,
            String targetApp,
            String query,
            String expectedPackagePrefix
        ) {
            this.kind = kind;
            this.label = label != null ? label : "";
            this.targetApp = targetApp != null ? targetApp : "";
            this.query = query != null ? query : "";
            this.expectedPackagePrefix = expectedPackagePrefix != null ? expectedPackagePrefix : "";
        }
    }

    public static final class ExecutionPlan {
        public final String goal;
        public final int routeLevel;
        public final List<PlanStep> steps;
        public int currentIndex = 0;

        public ExecutionPlan(String goal, int routeLevel, List<PlanStep> steps) {
            this.goal = goal != null ? goal : "";
            this.routeLevel = routeLevel;
            this.steps = steps != null ? steps : new ArrayList<>();
        }

        public PlanStep currentStep() {
            if (currentIndex < 0 || currentIndex >= steps.size()) return null;
            return steps.get(currentIndex);
        }

        public int totalSteps() {
            return Math.max(1, steps.size());
        }

        public int displayStepNumber() {
            return Math.min(totalSteps(), currentIndex + 1);
        }

        public int progressPercent() {
            if (steps.isEmpty()) return 100;
            return Math.max(0, Math.min(100, Math.round((currentIndex * 100f) / steps.size())));
        }

        public String summaryText() {
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < steps.size(); i++) {
                if (i > 0) sb.append(" → ");
                sb.append(steps.get(i).label);
            }
            return sb.toString();
        }
    }

    public static ExecutionPlan buildPlan(ScreenAgentRouter.RouteDecision route) {
        if (route == null) return null;
        List<PlanStep> steps = new ArrayList<>();
        String pkgPrefix = ScreenAgentRouter.expectedPackagePrefix(route.targetApp);

        switch (route.intentKind) {
            case OPEN_APP:
                steps.add(new PlanStep(
                    StepKind.OPEN_APP,
                    "Open " + route.targetApp,
                    route.targetApp,
                    "",
                    pkgPrefix
                ));
                steps.add(new PlanStep(
                    StepKind.VERIFY_PACKAGE,
                    "Verify " + route.targetApp,
                    route.targetApp,
                    "",
                    pkgPrefix
                ));
                return new ExecutionPlan(route.normalizedGoal, route.level, steps);

            case OPEN_APP_AND_SEARCH:
                steps.add(new PlanStep(
                    StepKind.OPEN_APP,
                    "Open " + route.targetApp,
                    route.targetApp,
                    route.query,
                    pkgPrefix
                ));
                steps.add(new PlanStep(
                    StepKind.OPEN_SEARCH_UI,
                    "Open search bar",
                    route.targetApp,
                    route.query,
                    pkgPrefix
                ));
                if (!route.query.isEmpty()) {
                    steps.add(new PlanStep(
                        StepKind.TYPE_QUERY_AND_SUBMIT,
                        "Search \"" + truncate(route.query, 24) + "\"",
                        route.targetApp,
                        route.query,
                        pkgPrefix
                    ));
                    steps.add(new PlanStep(
                        StepKind.VERIFY_SEARCH_RESULTS,
                        "Verify search results",
                        route.targetApp,
                        route.query,
                        pkgPrefix
                    ));
                }
                return new ExecutionPlan(route.normalizedGoal, route.level, steps);

            case SEARCH_CURRENT_APP:
                steps.add(new PlanStep(
                    StepKind.OPEN_SEARCH_UI,
                    "Locate search input",
                    "",
                    route.query,
                    ""
                ));
                steps.add(new PlanStep(
                    StepKind.TYPE_QUERY_AND_SUBMIT,
                    "Search \"" + truncate(route.query, 24) + "\"",
                    "",
                    route.query,
                    ""
                ));
                steps.add(new PlanStep(
                    StepKind.VERIFY_SEARCH_RESULTS,
                    "Verify search results",
                    "",
                    route.query,
                    ""
                ));
                return new ExecutionPlan(route.normalizedGoal, route.level, steps);

            case CLICK_NAMED_CONTROL:
                steps.add(new PlanStep(
                    StepKind.CLICK_NAMED_CONTROL,
                    "Tap \"" + truncate(route.targetLabel, 24) + "\"",
                    "",
                    route.targetLabel,
                    ""
                ));
                return new ExecutionPlan(route.normalizedGoal, route.level, steps);

            case SCROLL:
                steps.add(new PlanStep(
                    StepKind.SCROLL,
                    "Scroll " + route.direction.toLowerCase(Locale.US),
                    "",
                    route.direction,
                    ""
                ));
                return new ExecutionPlan(route.normalizedGoal, route.level, steps);

            case GO_HOME:
                steps.add(new PlanStep(StepKind.GLOBAL_NAV, "Go Home", "", ActionAgentModels.ACTION_HOME, ""));
                return new ExecutionPlan(route.normalizedGoal, route.level, steps);

            case GO_BACK:
                steps.add(new PlanStep(StepKind.GLOBAL_NAV, "Go Back", "", ActionAgentModels.ACTION_BACK, ""));
                return new ExecutionPlan(route.normalizedGoal, route.level, steps);

            case OPEN_RECENTS:
                steps.add(new PlanStep(StepKind.GLOBAL_NAV, "Open Recents", "", ActionAgentModels.ACTION_RECENTS, ""));
                return new ExecutionPlan(route.normalizedGoal, route.level, steps);

            default:
                return null;
        }
    }

    private static String truncate(String s, int max) {
        if (s == null) return "";
        String clean = s.trim();
        return clean.length() <= max ? clean : clean.substring(0, Math.max(0, max - 1)).trim() + "…";
    }
}
