package com.jarvis.operator.phasea

import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Single visible WhatsApp search result candidate collected from Accessibility nodes.
 */
data class RecipientCandidate(
    val name: String,
    val nodeIndex: Int
)

/**
 * Scored candidate returned by SmartFuzzyMatcher.
 */
data class ScoredCandidate(
    val name: String,
    val score: Int,
    val nodeIndex: Int
)

/**
 * Resolution status enforced by Phase A anti-misdelivery rules.
 */
enum class MatchOutcome {
    CONFIDENT_SINGLE,
    AMBIGUOUS_CHOICE,
    NOT_FOUND
}

/**
 * Final decision from SmartFuzzyMatcher.resolveCandidates().
 */
data class FuzzyResolution(
    val outcome: MatchOutcome,
    val topScore: Int,
    val selected: ScoredCandidate?,
    val options: List<ScoredCandidate>
) {
    /**
     * Serializes options to JSON array for broadcast extra OPTIONS_JSON.
     */
    fun toOptionsJson(): String {
        val arr = JSONArray()
        for (opt in options) {
            arr.put(
                JSONObject().apply {
                    put("name", opt.name)
                    put("score", opt.score)
                    put("nodeIndex", opt.nodeIndex)
                }
            )
        }
        return arr.toString()
    }
}

/**
 * PHASE A — Component 2: SmartFuzzyMatcher.
 *
 * Scoring formula (0–100, takes max):
 * - Exact normalized match: 100
 * - Substring match (either direction): 90
 * - Token-set intersection fraction (tolerates word reordering): fraction * 85
 * - Typo similarity via Levenshtein distance: (1 - dist / maxLen) * 75
 *
 * Resolution thresholds:
 * - CONFIDENT_SINGLE: top score >= 80 AND clearly ahead (> 15 pts over #2 or only 1 candidate >= 50)
 * - AMBIGUOUS_CHOICE: top score >= 65 AND second candidate is within 15 points (or top in 50..79 range)
 * - NOT_FOUND: top score < 50 (never guesses)
 */
object SmartFuzzyMatcher {

    const val TAG = "JARVIS_PHASE_A"

    const val CONFIDENT_THRESHOLD = 80
    const val AMBIGUOUS_THRESHOLD = 65
    const val NOT_FOUND_THRESHOLD = 50
    const val CLEAR_LEAD_MARGIN = 15

    /**
     * Lowercase, strip non-alphanumeric characters (preserving spaces), collapse whitespace.
     */
    @JvmStatic
    fun normalize(input: String?): String {
        if (input.isNullOrBlank()) return ""
        return input
            .lowercase()
            .replace(Regex("[^a-z0-9\\s]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
    }

    /**
     * Standard iterative Levenshtein edit distance (O(m*n) time, O(n) space — RAM friendly).
     */
    @JvmStatic
    fun levenshtein(a: String, b: String): Int {
        if (a == b) return 0
        if (a.isEmpty()) return b.length
        if (b.isEmpty()) return a.length

        var prev = IntArray(b.length + 1) { it }
        var curr = IntArray(b.length + 1)

        for (i in 1..a.length) {
            curr[0] = i
            val ca = a[i - 1]
            for (j in 1..b.length) {
                val cost = if (ca == b[j - 1]) 0 else 1
                curr[j] = min(
                    min(curr[j - 1] + 1, prev[j] + 1),
                    prev[j - 1] + cost
                )
            }
            val tmp = prev
            prev = curr
            curr = tmp
        }
        return prev[b.length]
    }

    /**
     * Calculates token-set intersection score tolerant to reordered words AND slight prefix/typo overlap.
     * Example: "clas 9 b boy" vs "Class 9th B boys group" matches strongly via token-level similarity.
     */
    @JvmStatic
    fun tokenSetFraction(queryNorm: String, candidateNorm: String): Double {
        if (queryNorm.isEmpty() || candidateNorm.isEmpty()) return 0.0
        val qTokens = queryNorm.split(" ").filter { it.isNotEmpty() }.toSet()
        val cTokens = candidateNorm.split(" ").filter { it.isNotEmpty() }.toSet()
        if (qTokens.isEmpty() || cTokens.isEmpty()) return 0.0

        var matchedScore = 0.0
        for (qt in qTokens) {
            if (cTokens.contains(qt)) {
                matchedScore += 1.0
                continue
            }
            // Soft token match: prefix match (e.g., "boy" -> "boys", "9" -> "9th") or 1-edit typo ("clas" -> "class")
            var bestTokenSim = 0.0
            for (ct in cTokens) {
                val sim = when {
                    ct.startsWith(qt) || qt.startsWith(ct) -> {
                        val shorter = min(qt.length, ct.length).toDouble()
                        val longer = max(qt.length, ct.length).toDouble()
                        if (shorter >= 1.0 && shorter / longer >= 0.33) 0.92 else 0.0
                    }
                    else -> {
                        val maxLen = max(qt.length, ct.length)
                        if (maxLen >= 3) {
                            val d = levenshtein(qt, ct)
                            val ratio = 1.0 - (d.toDouble() / maxLen.toDouble())
                            if (d <= 2 && ratio >= 0.65) ratio * 0.92 else 0.0
                        } else {
                            0.0
                        }
                    }
                }
                if (sim > bestTokenSim) bestTokenSim = sim
            }
            matchedScore += bestTokenSim
        }

        // Exact token coverage weighted by query size so extra group descriptor words don't unfairly penalize
        return (matchedScore / qTokens.size.toDouble()).coerceIn(0.0, 1.0)
    }

    /**
     * Computes composite 0–100 match score (takes max of exact, substring, token-set, typo).
     */
    @JvmStatic
    fun calculateMatchScore(query: String?, candidate: String?): Int {
        val qNorm = normalize(query)
        val cNorm = normalize(candidate)
        if (qNorm.isEmpty() || cNorm.isEmpty()) return 0

        val exactScore = if (qNorm == cNorm) 100.0 else 0.0
        val substringScore = if (cNorm.contains(qNorm) || qNorm.contains(cNorm)) 90.0 else 0.0
        val tokenScore = tokenSetFraction(qNorm, cNorm) * 85.0

        val maxLen = max(qNorm.length, cNorm.length)
        val dist = levenshtein(qNorm, cNorm)
        val typoScore = if (maxLen > 0) (1.0 - (dist.toDouble() / maxLen.toDouble())).coerceAtLeast(0.0) * 75.0 else 0.0

        val finalScore = max(max(exactScore, substringScore), max(tokenScore, typoScore))
            .roundToInt()
            .coerceIn(0, 100)

        return finalScore
    }

    /**
     * Evaluates visible search rows and decides whether auto-dispatch is safe.
     * NEVER returns CONFIDENT_SINGLE if another candidate is close within 15 points.
     */
    @JvmStatic
    fun resolveCandidates(query: String, candidates: List<RecipientCandidate>): FuzzyResolution {
        if (candidates.isEmpty() || normalize(query).isEmpty()) {
            Log.i(TAG, "FuzzyMatcher: NOT_FOUND (empty query or no visible candidates)")
            return FuzzyResolution(MatchOutcome.NOT_FOUND, 0, null, emptyList())
        }

        val scored = candidates
            .map { cand ->
                ScoredCandidate(
                    name = cand.name,
                    score = calculateMatchScore(query, cand.name),
                    nodeIndex = cand.nodeIndex
                )
            }
            .sortedWith(compareByDescending<ScoredCandidate> { it.score }.thenBy { it.nodeIndex })

        val top = scored.first()
        val second = scored.getOrNull(1)
        val viable = scored.filter { it.score >= NOT_FOUND_THRESHOLD }.take(6)

        val resolution = when {
            top.score < NOT_FOUND_THRESHOLD -> {
                FuzzyResolution(
                    outcome = MatchOutcome.NOT_FOUND,
                    topScore = top.score,
                    selected = null,
                    options = emptyList()
                )
            }
            top.score >= CONFIDENT_THRESHOLD && (second == null || (top.score - second.score) > CLEAR_LEAD_MARGIN) -> {
                FuzzyResolution(
                    outcome = MatchOutcome.CONFIDENT_SINGLE,
                    topScore = top.score,
                    selected = top,
                    options = listOf(top)
                )
            }
            top.score >= AMBIGUOUS_THRESHOLD && second != null && (top.score - second.score) <= CLEAR_LEAD_MARGIN -> {
                FuzzyResolution(
                    outcome = MatchOutcome.AMBIGUOUS_CHOICE,
                    topScore = top.score,
                    selected = null,
                    options = viable
                )
            }
            else -> {
                // Scores in [50..79] without a clear lead are NEVER auto-dispatched — prompt user.
                FuzzyResolution(
                    outcome = MatchOutcome.AMBIGUOUS_CHOICE,
                    topScore = top.score,
                    selected = null,
                    options = viable
                )
            }
        }

        Log.i(
            TAG,
            "FuzzyMatcher query='$query' outcome=${resolution.outcome} top=${top.score} " +
                "second=${second?.score ?: -1} viableCount=${viable.size}"
        )
        return resolution
    }
}
