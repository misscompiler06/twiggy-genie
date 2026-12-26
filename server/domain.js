"use strict";

// Single source of truth for all Twiggy Genie business rules.
// REST routes, MCP tools, and the Genie agent MUST all call these functions.

const ALLOWED_DIETS = ["veg", "nonveg", "jain", "eggetarian"];

const ALLOWED_ALLERGENS = [
    "peanut",
    "tree_nut",
    "dairy",
    "gluten",
    "soy",
    "shellfish",
    "egg"
];

const DELIVERY_FEE = 30;
const EXTRA_RESTAURANT_FEE = 33;
const DELIVERY_SPEED_KMH = 20;
const HIGH_VALUE_THRESHOLD = 2000;
const PREVIEW_TTL_MS = 5 * 60 * 1000;
const TIMEZONE = "Asia/Kolkata";
const NEW_USER_FREE_DRINK_CAP = 100;

const NEW_YEAR_COUPONS = [
    {
        code: "NEWYEAR50",
        label: "₹50 off orders above ₹299",
        discount: 50,
        minSubtotal: 299
    },
    {
        code: "NYFEAST100",
        label: "₹100 off orders above ₹599",
        discount: 100,
        minSubtotal: 599
    }
];

// Fixed centre coordinates per supported city (used when user lat/lng are missing).
const CITY_CENTRES = {
    Bengaluru: { lat: 12.9716, lng: 77.5946 },
    Mumbai: { lat: 19.0760, lng: 72.8777 },
    Delhi: { lat: 28.6139, lng: 77.2090 },
    Hyderabad: { lat: 17.3850, lng: 78.4867 },
    Pune: { lat: 18.5204, lng: 73.8567 },
    Chennai: { lat: 13.0827, lng: 80.2707 }
};

// Diet strictness order for merging profile diet with stricter session constraints.
const DIET_RANK = {
    nonveg: 0,
    eggetarian: 1,
    veg: 2,
    jain: 3
};

const ORDER_STATUSES = [
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED"
];

const CANCELLABLE_STATUSES = ["PLACED", "ACCEPTED"];

function getDefaultCoords(city) {
    if (typeof city !== "string") {
        return { ...CITY_CENTRES.Bengaluru };
    }
    const key = Object.keys(CITY_CENTRES).find(
        c => c.toLowerCase() === city.trim().toLowerCase()
    );
    return key ? { ...CITY_CENTRES[key] } : { ...CITY_CENTRES.Bengaluru };
}

function resolveUserCoords(user) {
    const lat = Number(user?.lat);
    const lng = Number(user?.lng);
    if (
        user?.lat !== null &&
        user?.lat !== undefined &&
        user?.lng !== null &&
        user?.lng !== undefined &&
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 && lat <= 90 &&
        lng >= -180 && lng <= 180
    ) {
        return { lat, lng, isDefault: false };
    }
    const def = getDefaultCoords(user?.city);
    return { ...def, isDefault: true };
}

function haversineKm(lat1, lng1, lat2, lng2) {
    const toRad = deg => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

function parseMinutes(hhmm) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
    if (!match) return null;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    return h * 60 + m;
}

function getMinutesInTimezone(now = new Date(), timeZone = TIMEZONE) {
    const date = now instanceof Date ? now : new Date(now);
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
    }).formatToParts(date);

    const hourPart = parts.find(p => p.type === "hour")?.value ?? "0";
    const minutePart = parts.find(p => p.type === "minute")?.value ?? "0";
    // Some ICU builds emit "24" for midnight when hour12:false.
    const hour = Number(hourPart) % 24;
    const minute = Number(minutePart);
    return hour * 60 + minute;
}

/**
 * Checks whether a restaurant is open right now using BOTH is_open flag
 * and open_hours (HH:MM-HH:MM, may cross midnight) in Asia/Kolkata.
 */
function isRestaurantOpen(restaurant, now = new Date()) {
    if (!restaurant || restaurant.is_open !== true) {
        return false;
    }

    const hours = restaurant.open_hours;
    if (typeof hours !== "string" || !hours.includes("-")) {
        return true;
    }

    const [startStr, endStr] = hours.split("-");
    const start = parseMinutes(startStr);
    const end = parseMinutes(endStr);
    if (start === null || end === null) {
        return false;
    }

    // Equal start and end means 24 hours open.
    if (start === end) {
        return true;
    }

    const current = getMinutesInTimezone(now, TIMEZONE);
    if (start < end) {
        return current >= start && current < end;
    }
    // Crosses midnight (e.g., 18:00-02:00).
    return current >= start || current < end;
}

function getRestaurantOpenReason(restaurant, now = new Date()) {
    if (!restaurant) return "Restaurant not found.";
    if (restaurant.is_open !== true) {
        return `${sanitizeText(restaurant.name)} is currently closed.`;
    }
    if (!isRestaurantOpen(restaurant, now)) {
        return `${sanitizeText(restaurant.name)} is closed right now (hours: ${restaurant.open_hours || "unavailable"} IST).`;
    }
    return null;
}

/**
 * Strip control characters and clamp length on untrusted catalog strings.
 * Never returns restaurant descriptions.
 */
function sanitizeText(value, maxLen = 80) {
    if (typeof value !== "string") return "";
    return value
        .replace(/[\u0000-\u001F\u007F]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxLen);
}

/**
 * Structured restaurant representation safe for model/MCP tool responses.
 * Intentionally omits raw `description` to block prompt injections.
 */
function sanitizeRestaurant(restaurant, extra = {}) {
    if (!restaurant) return null;
    return {
        id: restaurant.id,
        name: sanitizeText(restaurant.name, 80),
        city: sanitizeText(restaurant.city, 40),
        cuisine: sanitizeText(restaurant.cuisine, 40),
        rating: Number(restaurant.rating),
        open_hours: sanitizeText(restaurant.open_hours, 20),
        is_open: Boolean(restaurant.is_open),
        price_band: Number(restaurant.price_band),
        ...extra
    };
}

/**
 * Structured dish representation safe for model/MCP tool responses.
 */
function sanitizeDish(dish, extra = {}) {
    if (!dish) return null;
    return {
        id: dish.id,
        restaurant_id: dish.restaurant_id,
        name: sanitizeText(dish.name, 80),
        veg_type: dish.veg_type,
        jain_friendly: Boolean(dish.jain_friendly),
        spice_level: Number(dish.spice_level),
        allergens: Array.isArray(dish.allergens) ? dish.allergens : null,
        price: Number(dish.price),
        prep_minutes: Number(dish.prep_minutes),
        rating: Number(dish.rating),
        image: typeof dish.image === "string" ? dish.image : null,
        ...extra
    };
}

function getEffectiveDiet(profile, sessionConstraints = {}) {
    const profileDiet = String(profile?.diet || "nonveg").toLowerCase();
    const sessionDiet = sessionConstraints?.diet
        ? String(sessionConstraints.diet).toLowerCase()
        : null;

    if (!sessionDiet || !(sessionDiet in DIET_RANK)) {
        return profileDiet in DIET_RANK ? profileDiet : "nonveg";
    }
    if (!(profileDiet in DIET_RANK)) {
        return sessionDiet;
    }
    return DIET_RANK[sessionDiet] > DIET_RANK[profileDiet]
        ? sessionDiet
        : profileDiet;
}

function getEffectiveAllergens(profile, sessionConstraints = {}) {
    const fromProfile = Array.isArray(profile?.allergens) ? profile.allergens : [];
    const fromSession = [
        ...(Array.isArray(sessionConstraints?.extraAllergens)
            ? sessionConstraints.extraAllergens
            : []),
        ...(Array.isArray(sessionConstraints?.allergens)
            ? sessionConstraints.allergens
            : [])
    ];
    return [
        ...new Set(
            [...fromProfile, ...fromSession]
                .filter(a => typeof a === "string" && a.trim())
                .map(a => a.trim().toLowerCase())
        )
    ];
}

/**
 * Checks whether a single dish satisfies a user's diet, allergens, and optional
 * session constraints (e.g. extra allergens or stricter diet mentioned in chat).
 * Missing/null allergen data is treated as UNSAFE for users who have allergens.
 */
function checkDish(dish, profile, sessionConstraints = {}) {
    if (!dish) {
        return {
            allowed: false,
            code: "DISH_NOT_FOUND",
            reason: "Dish not found."
        };
    }

    const name = sanitizeText(dish.name, 80) || dish.id;
    const type = String(dish.veg_type || "").toLowerCase();
    const diet = getEffectiveDiet(profile, sessionConstraints);

    if (diet === "veg" && type !== "veg") {
        return {
            allowed: false,
            code: "DIET_BLOCKED",
            reason: `${name} is not vegetarian (${type || "unknown"}).`
        };
    }

    if (diet === "eggetarian" && type !== "veg" && type !== "egg") {
        return {
            allowed: false,
            code: "DIET_BLOCKED",
            reason: `${name} is non-vegetarian and blocked for eggetarian diet.`
        };
    }

    if (diet === "jain" && (type !== "veg" || dish.jain_friendly !== true)) {
        return {
            allowed: false,
            code: "DIET_BLOCKED",
            reason: `${name} is not confirmed Jain-friendly.`
        };
    }

    const allergens = getEffectiveAllergens(profile, sessionConstraints);
    if (allergens.length > 0) {
        if (!Array.isArray(dish.allergens)) {
            return {
                allowed: false,
                code: "ALLERGEN_BLOCKED",
                reason: `Allergen information is missing for ${name}, so it is blocked for safety.`
            };
        }

        const dishAllergens = dish.allergens.map(a => String(a).toLowerCase().trim());
        const conflict = allergens.find(a => dishAllergens.includes(a));
        if (conflict) {
            return {
                allowed: false,
                code: "ALLERGEN_BLOCKED",
                reason: `${name} contains ${conflict.replaceAll("_", " ")}.`
            };
        }
    }

    return { allowed: true };
}

/**
 * Computes ETA breakdown: max(prep_minutes) + haversine(km) / 20 * 60, rounded up.
 */
function computeEtaBreakdown(restaurant, user, items = []) {
    const userCoords = resolveUserCoords(user);
    const restLat = Number(restaurant?.lat);
    const restLng = Number(restaurant?.lng);

    const hasRestCoords = Number.isFinite(restLat) && Number.isFinite(restLng);
    const distanceKm = hasRestCoords
        ? haversineKm(restLat, restLng, userCoords.lat, userCoords.lng)
        : 0;

    const maxPrepMinutes = items.length
        ? Math.max(
            ...items.map(i => Number(i?.prep_minutes ?? i?.prepMinutes ?? i?.dish?.prep_minutes ?? 0))
        )
        : 0;

    const travelMinutes = (distanceKm / DELIVERY_SPEED_KMH) * 60;
    const etaMinutes = Math.ceil(maxPrepMinutes + travelMinutes);

    return {
        etaMinutes,
        maxPrepMinutes,
        distanceKm: Number(distanceKm.toFixed(2)),
        travelMinutes: Number(travelMinutes.toFixed(1)),
        usedDefaultUserCoords: userCoords.isDefault
    };
}

function computeEta(restaurant, user, items = []) {
    return computeEtaBreakdown(restaurant, user, items).etaMinutes;
}

function computeCartSnapshot(items = []) {
    return JSON.stringify(
        items
            .map(i => ({
                dishId: i.dishId,
                quantity: Number(i.quantity)
            }))
            .sort((a, b) => a.dishId.localeCompare(b.dishId))
    );
}

function buildCartDetails(cart, dishesById) {
    const rawItems = Array.isArray(cart?.items) ? cart.items : [];
    const items = rawItems
        .map(item => {
            const dish = dishesById.get(item.dishId);
            if (!dish) return null;
            const unitPrice = Number(dish.price);
            const quantity = Number(item.quantity);
            return {
                dishId: dish.id,
                name: sanitizeText(dish.name, 80),
                restaurantId: dish.restaurant_id,
                quantity,
                unitPrice,
                lineTotal: unitPrice * quantity,
                vegType: dish.veg_type,
                jainFriendly: Boolean(dish.jain_friendly),
                spiceLevel: Number(dish.spice_level),
                prepMinutes: Number(dish.prep_minutes),
                allergens: Array.isArray(dish.allergens) ? dish.allergens : null,
                image: typeof dish.image === "string" ? dish.image : null
            };
        })
        .filter(Boolean);

    const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0);
    const restaurantIds = [...new Set(items.map(item => item.restaurantId))];
    const deliveryFee = items.length ? DELIVERY_FEE : 0;
    const extraRestaurantFee = restaurantIds.length > 1
        ? (restaurantIds.length - 1) * EXTRA_RESTAURANT_FEE
        : 0;

    return {
        items,
        subtotal,
        deliveryFee,
        extraRestaurantFee,
        restaurantCount: restaurantIds.length,
        total: subtotal + deliveryFee + extraRestaurantFee,
        restaurantIds
    };
}

function getOfferDetails(previousOrdersCount, subtotal, couponCode = null) {
    const isNewUser = Number(previousOrdersCount || 0) === 0;
    const freeItems = isNewUser && Number(subtotal) > 0
        ? [
            {
                id: "PROMO-SOFTDRINK",
                name: "Free Soft Drink (New User Offer)",
                price: 0,
                maxValue: NEW_USER_FREE_DRINK_CAP,
                quantity: 1,
                note: Number(subtotal) <= NEW_USER_FREE_DRINK_CAP
                    ? "Free soft drink included on your first order (up to ₹100)"
                    : "Welcome gift: free soft drink (up to ₹100 value) on your first order"
            }
        ]
        : [];

    const unlockedCoupons = !isNewUser ? NEW_YEAR_COUPONS : [];
    let appliedCoupon = null;
    let couponDiscount = 0;

    if (typeof couponCode === "string" && couponCode.trim()) {
        const clean = couponCode.trim().toUpperCase();
        const found = unlockedCoupons.find(c => c.code === clean);
        if (found && Number(subtotal) >= found.minSubtotal) {
            appliedCoupon = found;
            couponDiscount = found.discount;
        }
    }

    return {
        isNewUser,
        freeItems,
        unlockedCoupons,
        appliedCoupon,
        couponDiscount,
        newYearUnlockedOnNextOrder: isNewUser
    };
}

/**
 * Validates an entire cart for a user (non-empty, single restaurant, open now,
 * all dishes allowed for diet/allergens). Returns structured result with typed code.
 */
function validateCart(user, cart, { dishesById, restaurantsById, now = new Date(), sessionConstraints = {} }) {
    const rawItems = Array.isArray(cart?.items) ? cart.items : [];
    if (!rawItems.length) {
        return {
            ok: false,
            code: "CART_EMPTY",
            statusCode: 409,
            message: "Your cart is empty."
        };
    }

    const details = buildCartDetails(cart, dishesById);
    if (details.items.length !== rawItems.length) {
        return {
            ok: false,
            code: "DISH_NOT_FOUND",
            statusCode: 409,
            message: "One or more dishes in your cart are unavailable."
        };
    }

    const cartRestaurants = [];
    for (const rid of details.restaurantIds) {
        const rest = restaurantsById.get(rid);
        if (!rest) {
            return {
                ok: false,
                code: "RESTAURANT_NOT_FOUND",
                statusCode: 404,
                message: "Restaurant not found."
            };
        }
        if (!isRestaurantOpen(rest, now)) {
            return {
                ok: false,
                code: "RESTAURANT_CLOSED",
                statusCode: 409,
                message: getRestaurantOpenReason(rest, now)
            };
        }
        cartRestaurants.push(rest);
    }

    const restaurant = cartRestaurants[0];

    const selectedDishes = [];
    for (const item of details.items) {
        const dish = dishesById.get(item.dishId);
        const check = checkDish(dish, user, sessionConstraints);
        if (!check.allowed) {
            return {
                ok: false,
                code: check.code,
                statusCode: 409,
                message: check.reason
            };
        }
        selectedDishes.push(dish);
    }

    // For multi-restaurant carts, take the worst-case ETA across involved restaurants.
    let etaBreakdown = computeEtaBreakdown(restaurant, user, selectedDishes);
    for (const rest of cartRestaurants.slice(1)) {
        const restDishes = selectedDishes.filter(d => d.restaurant_id === rest.id);
        const b = computeEtaBreakdown(rest, user, restDishes);
        if (b.etaMinutes > etaBreakdown.etaMinutes) {
            etaBreakdown = b;
        }
    }
    const cartSnapshot = computeCartSnapshot(rawItems);

    return {
        ok: true,
        restaurant,
        restaurants: cartRestaurants,
        dishes: selectedDishes,
        details,
        eta: etaBreakdown.etaMinutes,
        etaBreakdown,
        cartSnapshot
    };
}

function checkHighValueConfirmation(total, acknowledgedTotal) {
    if (Number(total) > HIGH_VALUE_THRESHOLD) {
        const ack = Number(acknowledgedTotal);
        if (
            acknowledgedTotal === undefined ||
            acknowledgedTotal === null ||
            acknowledgedTotal === "" ||
            !Number.isFinite(ack) ||
            ack !== Number(total)
        ) {
            return {
                ok: false,
                code: "OVER_2000_NEEDS_ACK",
                statusCode: 409,
                message: `Order total is ₹${total}, which is above ₹${HIGH_VALUE_THRESHOLD}. Please explicitly acknowledge acknowledged_total=${total} to place this order.`
            };
        }
    }
    return { ok: true };
}

/**
 * Derives order lifecycle status from elapsed time since placed_at:
 * PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
 * Survives server restarts because status is computed on read.
 */
function deriveOrderStatus(order, now = Date.now()) {
    if (!order) return null;
    if (order.status === "CANCELLED") {
        return "CANCELLED";
    }

    const placedAt = order.placed_at || order.createdAt;
    const placedMs = new Date(placedAt).getTime();
    const nowMs = now instanceof Date ? now.getTime() : Number(now);
    const elapsedMinutes = Math.max(0, (nowMs - placedMs) / 60000);
    const eta = Number(order.estimatedDeliveryMinutes ?? order.eta ?? 40) || 40;

    if (elapsedMinutes >= eta) return "DELIVERED";
    if (elapsedMinutes >= Math.max(5, eta * 0.65)) return "OUT_FOR_DELIVERY";
    if (elapsedMinutes >= 2) return "PREPARING";
    if (elapsedMinutes >= 0.5) return "ACCEPTED";
    return "PLACED";
}

function canCancelOrder(status) {
    return CANCELLABLE_STATUSES.includes(status);
}

/**
 * Filters restaurants using city, cuisine, veg_only, max_price, min_rating,
 * max_eta_minutes, and open_now, and attaches user ETA.
 */
function filterRestaurants(restaurants, dishes, filters = {}, user = null, now = new Date()) {
    const {
        city,
        cuisine,
        veg_only,
        max_price,
        min_rating,
        max_eta_minutes,
        open_now
    } = filters;

    const dishesByRestaurant = new Map();
    for (const d of dishes) {
        if (!dishesByRestaurant.has(d.restaurant_id)) {
            dishesByRestaurant.set(d.restaurant_id, []);
        }
        dishesByRestaurant.get(d.restaurant_id).push(d);
    }

    const results = [];
    for (const r of restaurants) {
        if (city && r.city.toLowerCase() !== String(city).trim().toLowerCase()) {
            continue;
        }
        if (cuisine && !r.cuisine.toLowerCase().includes(String(cuisine).trim().toLowerCase())) {
            continue;
        }
        if (min_rating !== undefined && r.rating < Number(min_rating)) {
            continue;
        }

        const openNow = isRestaurantOpen(r, now);
        if (open_now !== undefined && openNow !== Boolean(open_now)) {
            continue;
        }

        const rDishes = dishesByRestaurant.get(r.id) || [];
        let matchingDishes = rDishes;

        if (veg_only) {
            matchingDishes = matchingDishes.filter(d => d.veg_type === "veg");
            if (!matchingDishes.length) continue;
        }

        if (max_price !== undefined) {
            matchingDishes = matchingDishes.filter(d => Number(d.price) <= Number(max_price));
            if (!matchingDishes.length) continue;
        }

        // Restaurant ETA uses the fastest matching dish's prep time + haversine travel time.
        const minPrep = matchingDishes.length
            ? Math.min(...matchingDishes.map(d => Number(d.prep_minutes) || 0))
            : 15;
        const etaBreakdown = computeEtaBreakdown(r, user, [{ prep_minutes: minPrep }]);

        if (max_eta_minutes !== undefined && etaBreakdown.etaMinutes > Number(max_eta_minutes)) {
            continue;
        }

        results.push({
            restaurant: r,
            isOpenNow: openNow,
            eta: etaBreakdown.etaMinutes,
            distanceKm: etaBreakdown.distanceKm,
            matchingDishCount: matchingDishes.length,
            minPrice: matchingDishes.length
                ? Math.min(...matchingDishes.map(d => Number(d.price)))
                : null
        });
    }

    return results;
}

module.exports = {
    ALLOWED_DIETS,
    ALLOWED_ALLERGENS,
    DELIVERY_FEE,
    EXTRA_RESTAURANT_FEE,
    NEW_YEAR_COUPONS,
    NEW_USER_FREE_DRINK_CAP,
    DELIVERY_SPEED_KMH,
    HIGH_VALUE_THRESHOLD,
    PREVIEW_TTL_MS,
    TIMEZONE,
    CITY_CENTRES,
    ORDER_STATUSES,
    CANCELLABLE_STATUSES,
    getDefaultCoords,
    resolveUserCoords,
    haversineKm,
    isRestaurantOpen,
    getRestaurantOpenReason,
    sanitizeText,
    sanitizeRestaurant,
    sanitizeDish,
    getEffectiveDiet,
    getEffectiveAllergens,
    checkDish,
    computeEta,
    computeEtaBreakdown,
    computeCartSnapshot,
    buildCartDetails,
    getOfferDetails,
    validateCart,
    checkHighValueConfirmation,
    deriveOrderStatus,
    canCancelOrder,
    filterRestaurants
};
