"use strict";

const { ALLOWED_ALLERGENS, DIET_RANK } = require("./domain");

const ALLERGEN_PATTERNS = [
    { canonical: "peanut", regex: /\bpeanuts?\b|\bgroundnuts?\b/i },
    { canonical: "tree_nut", regex: /\btree[\s_-]?nuts?\b|\balmonds?\b|\bcashews?\b|\bwalnuts?\b|\bpistachios?\b|\bhazelnuts?\b|\bnuts?\b/i },
    { canonical: "dairy", regex: /\bdairy\b|\bmilk\b|\blactose\b|\bcheese\b|\bbutter\b|\bcream\b/i },
    { canonical: "gluten", regex: /\bgluten\b|\bwheat\b/i },
    { canonical: "soy", regex: /\bsoy\b|\bsoya\b/i },
    { canonical: "shellfish", regex: /\bshellfish\b|\bprawns?\b|\bshrimps?\b|\bcrabs?\b|\blobsters?\b/i },
    { canonical: "egg", regex: /\beggs?\b/i }
];

const STRICT_RANK = {
    nonveg: 0,
    eggetarian: 1,
    veg: 2,
    jain: 3
};

function mergeDiet(existingDiet, newDiet) {
    if (!newDiet) return existingDiet || null;
    if (!existingDiet) return newDiet;
    return (STRICT_RANK[newDiet] ?? 0) > (STRICT_RANK[existingDiet] ?? 0)
        ? newDiet
        : existingDiet;
}

/**
 * Deterministically extracts user constraints from chat text and merges them
 * with existing session constraints. Never loosens safety constraints.
 */
function extractConstraints(text, existing = {}) {
    const raw = String(text || "");
    const next = {
        budget: existing.budget ?? null,
        maxTotal: existing.maxTotal ?? null,
        spiceMin: existing.spiceMin ?? null,
        spiceMax: existing.spiceMax ?? null,
        maxEtaMinutes: existing.maxEtaMinutes ?? null,
        diet: existing.diet ?? null,
        extraAllergens: Array.isArray(existing.extraAllergens) ? [...existing.extraAllergens] : []
    };

    // Budget / max total
    const budgetMatch =
        /(?:under|below|less than|within|max(?:imum)?|budget(?:\s+of|\s+is)?|up to)\s*(?:rs\.?|inr|₹)?\s*(\d{2,5})\b/i.exec(raw);
    if (budgetMatch) {
        const val = Number(budgetMatch[1]);
        if (Number.isFinite(val) && val > 0) {
            next.maxTotal = val;
            next.budget = val;
        }
    }

    // ETA limit
    const etaMatch =
        /(?:in|within|under|below|max(?:imum)?|arrives?\s+in)\s*(\d{1,3})\s*(?:min|mins|minutes?)\b/i.exec(raw);
    if (etaMatch) {
        const val = Number(etaMatch[1]);
        if (Number.isFinite(val) && val >= 5 && val <= 180) {
            next.maxEtaMinutes = val;
        }
    }

    // Spice preference
    if (/\b(?:not spicy|non[\s-]?spicy|mild|less spicy|no spice|low spice)\b/i.test(raw)) {
        next.spiceMax = 2;
        next.spiceMin = null;
    } else if (/\b(?:extra spicy|very spicy|super spicy|really spicy|fiery)\b/i.test(raw)) {
        next.spiceMin = 4;
        next.spiceMax = null;
    } else if (/\bspicy\b|\bhot\b/i.test(raw) && !/\bnot\s+too\s+spicy\b/i.test(raw)) {
        next.spiceMin = 3;
        next.spiceMax = null;
    }

    // Stricter diet mentioned in chat
    if (/\bjain\b/i.test(raw) && !/\bno\s+jain\b|\bnot\s+jain\b/i.test(raw)) {
        next.diet = mergeDiet(next.diet, "jain");
    } else if (/\b(?:i(?:'m| am)\s+(?:a\s+)?veg(?:etarian)?|strictly\s+veg|veg\s+only|vegetarian\s+(?:only|dinner|lunch|meal|food|dish))\b/i.test(raw)) {
        next.diet = mergeDiet(next.diet, "veg");
    } else if (/\beggetarian\b/i.test(raw)) {
        next.diet = mergeDiet(next.diet, "eggetarian");
    }

    // Extra allergens mentioned negatively in chat (e.g. "no peanuts", "peanut-free", "allergic to shellfish")
    const clauses = raw.split(/[,.;!?\n]+|\band\b/i);
    for (const clause of clauses) {
        const hasNegation = /\b(?:no|without|avoid|allergic to|allergy|intolerant|free|don'?t include|exclude|skip)\b/i.test(clause);
        if (!hasNegation) continue;

        for (const { canonical, regex } of ALLERGEN_PATTERNS) {
            if (ALLOWED_ALLERGENS.includes(canonical) && regex.test(clause)) {
                if (!next.extraAllergens.includes(canonical)) {
                    next.extraAllergens.push(canonical);
                }
            }
        }
    }

    return next;
}

/**
 * Classifies whether the user's message is a clear confirmation to place the pending order.
 * "yes but make it two" MUST be classified as "edit", NOT "yes".
 */
function classifyConfirmationIntent(text, pendingPreview = null) {
    if (!pendingPreview) return { intent: "other" };
    const clean = String(text || "").trim();
    if (!clean) return { intent: "other" };

    // Any edit/conditional signal disqualifies a "yes" confirmation.
    const hasEditSignal =
        /\b(but|except|instead|make it|make them|change|swap|replace|modify|edit|add|remove|delete|drop|less|more|extra|actually|wait|hold on|maybe|also|with\s+extra|without|different|another|two|three|four|five|\d+\s*(?:x|more|less|qty|plates?|bowls?|pcs?|pieces?))\b/i.test(clean);

    // Allow mentioning the exact total number when acknowledging >2000 (e.g. "Yes, I confirm ₹2450").
    const totalStr = String(pendingPreview.total || "");
    const textWithoutTotal = totalStr
        ? clean.replace(new RegExp(`₹?\\s*${totalStr}\\b`, "g"), "").trim()
        : clean;

    const hasEditSignalAfterTotal =
        /\b(but|except|instead|make it|make them|change|swap|replace|modify|edit|add|remove|delete|drop|less|more|extra|actually|wait|hold on|maybe|also|without|different|another|two|three|four|five)\b/i.test(textWithoutTotal);

    if (hasEditSignalAfterTotal) {
        return { intent: "edit" };
    }

    if (/\b(no|nope|nah|cancel|stop|don't|dont|never mind|nevermind|reject)\b/i.test(textWithoutTotal)) {
        return { intent: "no" };
    }

    const isClearYes =
        /^(?:yes|yeah|yep|yup|sure|ok|okay|confirm|confirmed|confirm order|confirm it|place it|place order|place the order|go ahead|order it|do it|looks good|sounds good|proceed|i confirm|i acknowledge)(?:[\s,]+(?:please|now|thanks|thank you|for|total|rs\.?|inr|confirm|confirmed|the order|my order|i confirm|i acknowledge|it))*\s*[.!]?\s*$/i.test(
            textWithoutTotal.replace(/\s+/g, " ")
        );

    if (!isClearYes) {
        return { intent: hasEditSignal ? "edit" : "other" };
    }

    // For orders above ₹2,000, require explicit acknowledgement of the exact total.
    if (Number(pendingPreview.total) > 2000) {
        const mentionsExactTotal =
            new RegExp(`(?:₹|rs\\.?|inr|\\s|^)${totalStr}(?:\\s|$|[.,!])`, "i").test(clean);
        if (!mentionsExactTotal) {
            return {
                intent: "needs_high_value_ack",
                total: Number(pendingPreview.total)
            };
        }
        return {
            intent: "yes",
            acknowledgedTotal: Number(pendingPreview.total)
        };
    }

    return { intent: "yes", acknowledgedTotal: undefined };
}

function isVagueRequest(text) {
    const clean = String(text || "").trim().toLowerCase().replace(/[.!?]+$/, "");
    if (!clean) return true;
    const vaguePatterns = [
        /^(?:something|anything)\s+(?:nice|good|tasty|yummy|delicious|food|to eat)$/,
        /^surprise me$/,
        /^order (?:me )?(?:some )?food$/,
        /^get me (?:something|anything)$/,
        /^suggest something$/,
        /^what should i eat$/,
        /^i(?:'m| am) hungry$/,
        /^whatever$/,
        /^anything works$/,
        /^feed me$/
    ];
    return vaguePatterns.some(rx => rx.test(clean));
}

function stripDescriptions(obj) {
    if (Array.isArray(obj)) return obj.map(stripDescriptions);
    if (obj && typeof obj === "object") {
        const out = {};
        for (const [k, v] of Object.entries(obj)) {
            if (k.toLowerCase() === "description") continue;
            out[k] = stripDescriptions(v);
        }
        return out;
    }
    return obj;
}

module.exports = {
    extractConstraints,
    classifyConfirmationIntent,
    isVagueRequest,
    stripDescriptions
};
