package com.jarvis.assistant;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 3-Level Fast Command Router (English, Hindi, Hinglish) for JARVIS Phase 6.
 * Routes direct commands (Level 1) and deterministic UI automation (Level 2) locally
 * with 0 Gemini API calls, escalating only unfamiliar/visual/complex tasks to Level 3
 * (Gemini Hydrogen).
 */
public final class ScreenAgentRouter {

    private ScreenAgentRouter() {}

    public static final int LEVEL_1_DIRECT = 1;
    public static final int LEVEL_2_UI_AUTOMATION = 2;
    public static final int LEVEL_3_AI_REASONING = 3;

    public enum IntentKind {
        STOP_AUTOMATION,
        PAUSE_AUTOMATION,
        RESUME_AUTOMATION,
        OPEN_APP,
        GO_HOME,
        GO_BACK,
        OPEN_RECENTS,
        SCROLL,
        OPEN_APP_AND_SEARCH,
        SEARCH_CURRENT_APP,
        CLICK_NAMED_CONTROL,
        DESCRIBE_SCREEN,
        AI_REASONING
    }

    public static final class RouteDecision {
        public final int level;
        public final IntentKind intentKind;
        public final String targetApp;
        public final String query;
        public final String direction;
        public final String targetLabel;
        public final boolean requiresScreenshot;
        public final boolean simpleReasoning;
        public final String normalizedGoal;
        public final String reason;

        public RouteDecision(
            int level,
            IntentKind intentKind,
            String targetApp,
            String query,
            String direction,
            String targetLabel,
            boolean requiresScreenshot,
            boolean simpleReasoning,
            String normalizedGoal,
            String reason
        ) {
            this.level = level;
            this.intentKind = intentKind;
            this.targetApp = targetApp != null ? targetApp : "";
            this.query = query != null ? query : "";
            this.direction = direction != null ? direction : "DOWN";
            this.targetLabel = targetLabel != null ? targetLabel : "";
            this.requiresScreenshot = requiresScreenshot;
            this.simpleReasoning = simpleReasoning;
            this.normalizedGoal = normalizedGoal != null ? normalizedGoal : "";
            this.reason = reason != null ? reason : "";
        }

        public String levelLabel() {
            if (level == LEVEL_1_DIRECT) return "L1 Direct";
            if (level == LEVEL_2_UI_AUTOMATION) return "L2 UI Auto";
            return "L3 Hydrogen";
        }
    }

    private static final Map<String, String> APP_CANONICAL_NAMES = new LinkedHashMap<>();
    static {
        APP_CANONICAL_NAMES.put("youtube", "youtube");
        APP_CANONICAL_NAMES.put("यूट्यूब", "youtube");
        APP_CANONICAL_NAMES.put("yt", "youtube");
        APP_CANONICAL_NAMES.put("whatsapp", "whatsapp");
        APP_CANONICAL_NAMES.put("व्हाट्सएप", "whatsapp");
        APP_CANONICAL_NAMES.put("whats app", "whatsapp");
        APP_CANONICAL_NAMES.put("chrome", "chrome");
        APP_CANONICAL_NAMES.put("क्रोम", "chrome");
        APP_CANONICAL_NAMES.put("google chrome", "chrome");
        APP_CANONICAL_NAMES.put("browser", "chrome");
        APP_CANONICAL_NAMES.put("settings", "settings");
        APP_CANONICAL_NAMES.put("setting", "settings");
        APP_CANONICAL_NAMES.put("सेटिंग्स", "settings");
        APP_CANONICAL_NAMES.put("सेटिंग", "settings");
        APP_CANONICAL_NAMES.put("gmail", "gmail");
        APP_CANONICAL_NAMES.put("mail", "gmail");
        APP_CANONICAL_NAMES.put("maps", "maps");
        APP_CANONICAL_NAMES.put("google maps", "maps");
        APP_CANONICAL_NAMES.put("play store", "play store");
        APP_CANONICAL_NAMES.put("playstore", "play store");
        APP_CANONICAL_NAMES.put("telegram", "telegram");
        APP_CANONICAL_NAMES.put("instagram", "instagram");
        APP_CANONICAL_NAMES.put("insta", "instagram");
        APP_CANONICAL_NAMES.put("spotify", "spotify");
        APP_CANONICAL_NAMES.put("camera", "camera");
        APP_CANONICAL_NAMES.put("कैमरा", "camera");
        APP_CANONICAL_NAMES.put("calculator", "calculator");
        APP_CANONICAL_NAMES.put("calc", "calculator");
        APP_CANONICAL_NAMES.put("clock", "clock");
        APP_CANONICAL_NAMES.put("calendar", "calendar");
        APP_CANONICAL_NAMES.put("contacts", "contacts");
    }

    private static final List<String> WAKE_PREFIXES = Arrays.asList(
        "hey jarvis",
        "ok jarvis",
        "okay jarvis",
        "jarvis",
        "जार्विस"
    );

    private static final Pattern OPEN_AND_SEARCH_EN = Pattern.compile(
        "^(?:open|launch|start)\\s+([a-z0-9 ]+?)\\s+(?:and|&|then|to)\\s+(?:search(?:\\s+for)?|find|look\\s+up)\\s+(.+)$",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern OPEN_AND_SEARCH_HI = Pattern.compile(
        "^([a-z0-9 \\u0900-\\u097F]+?)\\s+(?:khol(?:o|e|ke|kar)?|open\\s+kar(?:o|ke)?)\\s+(?:aur|and|phir)?\\s*(.+?)\\s+(?:search\\s+karo|search\\s+kar|dhundo|khojo|search)$",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern IN_APP_SEARCH_HI = Pattern.compile(
        "^([a-z0-9 \\u0900-\\u097F]+?)\\s+(?:mein|me|par|pe|in)\\s+(.+?)\\s+(?:search\\s+karo|search\\s+kar|dhundo|khojo|खोजो|सर्च\\s+करो)$",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern IN_APP_SEARCH_EN = Pattern.compile(
        "^(?:search(?:\\s+for)?|find)\\s+(.+?)\\s+(?:in|on)\\s+([a-z0-9 ]+)$",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern SEARCH_APP_QUERY_EN = Pattern.compile(
        "^(?:search)\\s+(youtube|chrome|play\\s*store|maps|gmail|spotify|instagram|whatsapp)\\s+(?:for\\s+)?(.+)$",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern SEARCH_CURRENT_EN = Pattern.compile(
        "^(?:search(?:\\s+for)?|find)\\s+(.+)$",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern SEARCH_CURRENT_HI = Pattern.compile(
        "^(.+?)\\s+(?:search\\s+karo|search\\s+kar|dhundo|khojo|सर्च\\s+करो)$",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern CLICK_TARGET_HI = Pattern.compile(
        "^(.+?)\\s+(?:button\\s+)?(?:dabao|daba\\s+do|click\\s+karo|tap\\s+karo|press\\s+karo|दबाओ|टैप\\s+करो|क्लिक\\s+करो)$",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern CLICK_TARGET_EN = Pattern.compile(
        "^(?:tap|click|press|hit|select)\\s+(?:the\\s+|on\\s+)?(.+?)(?:\\s+button)?$",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern OPEN_APP_EN = Pattern.compile(
        "^(?:open|launch|start)\\s+([a-z0-9 ]+?)(?:\\s+app)?$",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern OPEN_APP_HI = Pattern.compile(
        "^([a-z0-9 \\u0900-\\u097F]+?)\\s+(?:kholo|khol\\s+do|khol|open\\s+karo|chalu\\s+karo|खोलो|खोल\\s+दो)$",
        Pattern.CASE_INSENSITIVE
    );

    public static RouteDecision route(String rawCommand) {
        String original = rawCommand == null ? "" : rawCommand.trim();
        String cleaned = stripWakeWordAndPunctuation(original);
        String lower = cleaned.toLowerCase(Locale.US);

        if (cleaned.isEmpty()) {
            return new RouteDecision(
                LEVEL_3_AI_REASONING,
                IntentKind.DESCRIBE_SCREEN,
                "", "", "", "",
                true, true,
                "Explain what is on this screen.",
                "Empty prompt escalated to screen description."
            );
        }

        // ---- Control commands (always Level 1, instant, 0 API calls) ----
        if (matchesStopCommand(lower)) {
            return new RouteDecision(
                LEVEL_1_DIRECT,
                IntentKind.STOP_AUTOMATION,
                "", "", "", "",
                false, true,
                cleaned,
                "Direct stop command."
            );
        }
        if (matchesPauseCommand(lower)) {
            return new RouteDecision(
                LEVEL_1_DIRECT,
                IntentKind.PAUSE_AUTOMATION,
                "", "", "", "",
                false, true,
                cleaned,
                "Direct pause command."
            );
        }
        if (matchesResumeCommand(lower)) {
            return new RouteDecision(
                LEVEL_1_DIRECT,
                IntentKind.RESUME_AUTOMATION,
                "", "", "", "",
                false, true,
                cleaned,
                "Direct resume command."
            );
        }

        // ---- Global navigation & scrolling (Level 1, 0 API calls) ----
        if (matchesHomeCommand(lower)) {
            return new RouteDecision(
                LEVEL_1_DIRECT,
                IntentKind.GO_HOME,
                "", "", "", "",
                false, true,
                cleaned,
                "Direct Home navigation."
            );
        }
        if (matchesBackCommand(lower)) {
            return new RouteDecision(
                LEVEL_1_DIRECT,
                IntentKind.GO_BACK,
                "", "", "", "",
                false, true,
                cleaned,
                "Direct Back navigation."
            );
        }
        if (matchesRecentsCommand(lower)) {
            return new RouteDecision(
                LEVEL_1_DIRECT,
                IntentKind.OPEN_RECENTS,
                "", "", "", "",
                false, true,
                cleaned,
                "Direct Recents navigation."
            );
        }
        String scrollDir = detectScrollDirection(lower);
        if (scrollDir != null) {
            return new RouteDecision(
                LEVEL_1_DIRECT,
                IntentKind.SCROLL,
                "", "", scrollDir, "",
                false, true,
                cleaned,
                "Direct scroll " + scrollDir.toLowerCase(Locale.US) + "."
            );
        }

        // ---- Level 2: Open App + Search (English, Hindi, Hinglish) ----
        Matcher mOpenSearchEn = OPEN_AND_SEARCH_EN.matcher(cleaned);
        if (mOpenSearchEn.matches()) {
            String app = canonicalizeApp(mOpenSearchEn.group(1));
            String q = cleanQuery(mOpenSearchEn.group(2));
            if (!app.isEmpty() && !q.isEmpty()) {
                return new RouteDecision(
                    LEVEL_2_UI_AUTOMATION,
                    IntentKind.OPEN_APP_AND_SEARCH,
                    app, q, "", "",
                    false, true,
                    cleaned,
                    "Deterministic open-and-search plan (0 Gemini calls)."
                );
            }
        }

        Matcher mOpenSearchHi = OPEN_AND_SEARCH_HI.matcher(cleaned);
        if (mOpenSearchHi.matches()) {
            String app = canonicalizeApp(mOpenSearchHi.group(1));
            String q = cleanQuery(mOpenSearchHi.group(2));
            if (!app.isEmpty() && !q.isEmpty()) {
                return new RouteDecision(
                    LEVEL_2_UI_AUTOMATION,
                    IntentKind.OPEN_APP_AND_SEARCH,
                    app, q, "", "",
                    false, true,
                    cleaned,
                    "Deterministic Hinglish open-and-search plan."
                );
            }
        }

        Matcher mInAppHi = IN_APP_SEARCH_HI.matcher(cleaned);
        if (mInAppHi.matches()) {
            String app = canonicalizeApp(mInAppHi.group(1));
            String q = cleanQuery(mInAppHi.group(2));
            if (!app.isEmpty() && !q.isEmpty()) {
                return new RouteDecision(
                    LEVEL_2_UI_AUTOMATION,
                    IntentKind.OPEN_APP_AND_SEARCH,
                    app, q, "", "",
                    false, true,
                    cleaned,
                    "Deterministic in-app Hinglish search plan."
                );
            }
        }

        Matcher mInAppEn = IN_APP_SEARCH_EN.matcher(cleaned);
        if (mInAppEn.matches()) {
            String q = cleanQuery(mInAppEn.group(1));
            String app = canonicalizeApp(mInAppEn.group(2));
            if (!app.isEmpty() && !q.isEmpty()) {
                return new RouteDecision(
                    LEVEL_2_UI_AUTOMATION,
                    IntentKind.OPEN_APP_AND_SEARCH,
                    app, q, "", "",
                    false, true,
                    cleaned,
                    "Deterministic in-app English search plan."
                );
            }
        }

        Matcher mSearchAppQuery = SEARCH_APP_QUERY_EN.matcher(cleaned);
        if (mSearchAppQuery.matches()) {
            String app = canonicalizeApp(mSearchAppQuery.group(1));
            String q = cleanQuery(mSearchAppQuery.group(2));
            if (!app.isEmpty() && !q.isEmpty()) {
                return new RouteDecision(
                    LEVEL_2_UI_AUTOMATION,
                    IntentKind.OPEN_APP_AND_SEARCH,
                    app, q, "", "",
                    false, true,
                    cleaned,
                    "Deterministic app search plan."
                );
            }
        }

        // ---- Level 1: Direct Open App (no trailing search/action) ----
        Matcher mOpenEn = OPEN_APP_EN.matcher(cleaned);
        if (mOpenEn.matches()) {
            String app = canonicalizeApp(mOpenEn.group(1));
            if (!app.isEmpty()) {
                return new RouteDecision(
                    LEVEL_1_DIRECT,
                    IntentKind.OPEN_APP,
                    app, "", "", "",
                    false, true,
                    cleaned,
                    "Direct app launch intent."
                );
            }
        }
        Matcher mOpenHi = OPEN_APP_HI.matcher(cleaned);
        if (mOpenHi.matches()) {
            String app = canonicalizeApp(mOpenHi.group(1));
            if (!app.isEmpty()) {
                return new RouteDecision(
                    LEVEL_1_DIRECT,
                    IntentKind.OPEN_APP,
                    app, "", "", "",
                    false, true,
                    cleaned,
                    "Direct Hinglish app launch intent."
                );
            }
        }

        // ---- Level 2: Search current screen ----
        Matcher mSearchCurrentEn = SEARCH_CURRENT_EN.matcher(cleaned);
        if (mSearchCurrentEn.matches()) {
            String q = cleanQuery(mSearchCurrentEn.group(1));
            String maybeApp = canonicalizeApp(q);
            // Bare "search youtube" launches YouTube so the user/next step sees search
            if (!maybeApp.isEmpty() && q.equalsIgnoreCase(maybeApp)) {
                return new RouteDecision(
                    LEVEL_2_UI_AUTOMATION,
                    IntentKind.OPEN_APP_AND_SEARCH,
                    maybeApp, "", "", "search",
                    false, true,
                    cleaned,
                    "Open " + maybeApp + " and focus search bar."
                );
            }
            if (!q.isEmpty()) {
                return new RouteDecision(
                    LEVEL_2_UI_AUTOMATION,
                    IntentKind.SEARCH_CURRENT_APP,
                    "", q, "", "",
                    false, true,
                    cleaned,
                    "Search inside current screen."
                );
            }
        }
        Matcher mSearchCurrentHi = SEARCH_CURRENT_HI.matcher(cleaned);
        if (mSearchCurrentHi.matches()) {
            String q = cleanQuery(mSearchCurrentHi.group(1));
            if (!q.isEmpty() && !lower.contains("kya")) {
                return new RouteDecision(
                    LEVEL_2_UI_AUTOMATION,
                    IntentKind.SEARCH_CURRENT_APP,
                    "", q, "", "",
                    false, true,
                    cleaned,
                    "Hinglish search inside current screen."
                );
            }
        }

        // ---- Level 2: Click/Tap named button (e.g., "next button dabao", "tap Save") ----
        Matcher mClickHi = CLICK_TARGET_HI.matcher(cleaned);
        if (mClickHi.matches()) {
            String lbl = mClickHi.group(1).trim();
            if (!lbl.isEmpty() && lbl.length() <= 36) {
                return new RouteDecision(
                    LEVEL_2_UI_AUTOMATION,
                    IntentKind.CLICK_NAMED_CONTROL,
                    "", "", "", lbl,
                    false, true,
                    cleaned,
                    "Deterministic Accessibility button lookup for \"" + lbl + "\"."
                );
            }
        }
        Matcher mClickEn = CLICK_TARGET_EN.matcher(cleaned);
        if (mClickEn.matches()) {
            String lbl = mClickEn.group(1).trim();
            if (!lbl.isEmpty() && lbl.length() <= 36) {
                return new RouteDecision(
                    LEVEL_2_UI_AUTOMATION,
                    IntentKind.CLICK_NAMED_CONTROL,
                    "", "", "", lbl,
                    false, true,
                    cleaned,
                    "Deterministic Accessibility button lookup for \"" + lbl + "\"."
                );
            }
        }

        // ---- Level 3: Screen description / visual Q&A ----
        if (matchesDescribeScreen(lower)) {
            return new RouteDecision(
                LEVEL_3_AI_REASONING,
                IntentKind.DESCRIBE_SCREEN,
                "", "", "", "",
                true, true,
                cleaned,
                "Visual screen explanation routed to Gemini Hydrogen."
            );
        }

        // ---- Level 3: Unfamiliar / complex multi-step AI reasoning ----
        boolean complex = lower.contains("chess")
            || lower.contains("move")
            || lower.contains("explain")
            || lower.contains("compare")
            || lower.contains("analyze")
            || lower.contains("summary")
            || lower.contains("summarize")
            || lower.contains("kyun")
            || lower.contains("kaise")
            || lower.length() > 75;

        return new RouteDecision(
            LEVEL_3_AI_REASONING,
            IntentKind.AI_REASONING,
            "", "", "", "",
            complex,
            !complex,
            cleaned,
            "Unfamiliar or multi-step goal escalated to Gemini Hydrogen."
        );
    }

    public static String expectedPackagePrefix(String canonicalApp) {
        if (canonicalApp == null) return "";
        switch (canonicalApp.toLowerCase(Locale.US)) {
            case "youtube": return "com.google.android.youtube";
            case "whatsapp": return "com.whatsapp";
            case "chrome": return "com.android.chrome";
            case "settings": return "settings";
            case "gmail": return "com.google.android.gm";
            case "maps": return "com.google.android.apps.maps";
            case "play store": return "com.android.vending";
            case "telegram": return "org.telegram";
            case "instagram": return "com.instagram.android";
            case "spotify": return "com.spotify.music";
            case "calculator": return "calculator";
            case "clock": return "deskclock";
            case "calendar": return "calendar";
            case "contacts": return "contacts";
            default: return "";
        }
    }

    private static boolean matchesStopCommand(String lower) {
        return lower.equals("stop")
            || lower.equals("ruk")
            || lower.equals("ruk jao")
            || lower.equals("band karo")
            || lower.contains("automation stop")
            || lower.contains("stop automation")
            || lower.contains("stop agent")
            || lower.contains("agent stop")
            || lower.contains("task stop")
            || lower.contains("cancel task")
            || lower.contains("stop karo")
            || lower.contains("रोक दो")
            || lower.contains("बंद करो");
    }

    private static boolean matchesPauseCommand(String lower) {
        return lower.equals("pause")
            || lower.equals("wait")
            || lower.contains("pause automation")
            || lower.contains("automation pause")
            || lower.contains("pause task")
            || lower.contains("ruko")
            || lower.contains("thoda ruko");
    }

    private static boolean matchesResumeCommand(String lower) {
        return lower.equals("resume")
            || lower.equals("continue")
            || lower.contains("continue karo")
            || lower.contains("current task continue")
            || lower.contains("resume task")
            || lower.contains("resume automation")
            || lower.contains("aage badho")
            || lower.contains("chalu rakho")
            || lower.contains("जारी रखो");
    }

    private static boolean matchesHomeCommand(String lower) {
        return lower.equals("home")
            || lower.equals("go home")
            || lower.equals("home screen")
            || lower.equals("go to home")
            || lower.equals("home jao")
            || lower.equals("home par jao")
            || lower.equals("घर जाओ")
            || lower.equals("होम");
    }

    private static boolean matchesBackCommand(String lower) {
        return lower.equals("back")
            || lower.equals("go back")
            || lower.equals("pichhe jao")
            || lower.equals("piche jao")
            || lower.equals("peeche jao")
            || lower.equals("wapas jao")
            || lower.equals("back jao")
            || lower.equals("पीछे जाओ")
            || lower.equals("वापस जाओ");
    }

    private static boolean matchesRecentsCommand(String lower) {
        return lower.equals("recents")
            || lower.equals("recent apps")
            || lower.equals("open recents")
            || lower.equals("show recent apps")
            || lower.equals("recent dikhao");
    }

    private static String detectScrollDirection(String lower) {
        if (lower.matches("^(?:scroll\\s+down|neeche\\s+scroll(?:\\s+karo)?|niche\\s+scroll(?:\\s+karo)?|scroll\\s+neeche|नीचे\\s+स्क्रॉल\\s+करो|नीचे\\s+जाओ)$")) {
            return "DOWN";
        }
        if (lower.matches("^(?:scroll\\s+up|upar\\s+scroll(?:\\s+karo)?|oopar\\s+scroll(?:\\s+karo)?|scroll\\s+upar|ऊपर\\s+स्क्रॉल\\s+करो|ऊपर\\s+जाओ)$")) {
            return "UP";
        }
        if (lower.matches("^(?:scroll\\s+left|swipe\\s+left|left\\s+swipe(?:\\s+karo)?|baaye\\s+scroll(?:\\s+karo)?)$")) {
            return "LEFT";
        }
        if (lower.matches("^(?:scroll\\s+right|swipe\\s+right|right\\s+swipe(?:\\s+karo)?|daaye\\s+scroll(?:\\s+karo)?)$")) {
            return "RIGHT";
        }
        return null;
    }

    private static boolean matchesDescribeScreen(String lower) {
        return lower.contains("screen par kya hai")
            || lower.contains("screen pe kya hai")
            || lower.contains("what is on my screen")
            || lower.contains("what's on my screen")
            || lower.contains("describe this screen")
            || lower.contains("read this screen")
            || lower.contains("read screen")
            || lower.contains("explain this screen")
            || lower.contains("screen read")
            || lower.contains("स्क्रीन पर क्या है");
    }

    private static String canonicalizeApp(String raw) {
        if (raw == null) return "";
        String norm = raw.trim().toLowerCase(Locale.US).replaceAll("\\s+", " ");
        String mapped = APP_CANONICAL_NAMES.get(norm);
        if (mapped != null) return mapped;
        // Allow arbitrary launcher app name for Level 1 openApp fuzzy resolver
        if (norm.matches("[a-z0-9 ]{2,24}") && !norm.contains(" and ") && !norm.contains(" aur ")) {
            return norm;
        }
        return "";
    }

    private static String cleanQuery(String raw) {
        if (raw == null) return "";
        return raw.replaceAll("^['\"]+|['\"]+$", "").trim();
    }

    private static String stripWakeWordAndPunctuation(String raw) {
        if (raw == null) return "";
        String s = raw.trim().replaceAll("[.!?।,]+$", "").trim();
        String lower = s.toLowerCase(Locale.US);
        for (String wake : WAKE_PREFIXES) {
            if (lower.startsWith(wake + " ") || lower.startsWith(wake + ",")) {
                s = s.substring(wake.length()).replaceAll("^[,:\\s-]+", "").trim();
                lower = s.toLowerCase(Locale.US);
                break;
            }
        }
        // Trim polite suffixes
        s = s.replaceAll("\\s+(?:please|plz|kripya|zara)$", "").trim();
        return s;
    }
}
