"use strict";

const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { rateLimit } = require("express-rate-limit");
const domain = require("./domain");

function deduplicateDishes(allDishes) {
    // Keep lowest dish id per (restaurant_id, trimmed lowercased name) while preserving original order.
    const keeperIdByKey = new Map();
    const sorted = [...allDishes].sort((a, b) =>
        String(a.id).localeCompare(String(b.id), undefined, { numeric: true })
    );
    for (const dish of sorted) {
        const key = `${dish.restaurant_id}::${String(dish.name || "").trim().toLowerCase()}`;
        if (!keeperIdByKey.has(key)) {
            keeperIdByKey.set(key, dish.id);
        }
    }
    const visible = allDishes.filter(dish => {
        const key = `${dish.restaurant_id}::${String(dish.name || "").trim().toLowerCase()}`;
        return keeperIdByKey.get(key) === dish.id;
    });
    const visibleByRestaurant = new Map();
    for (const dish of visible) {
        if (!visibleByRestaurant.has(dish.restaurant_id)) {
            visibleByRestaurant.set(dish.restaurant_id, []);
        }
        visibleByRestaurant.get(dish.restaurant_id).push(dish);
    }
    return {
        visible,
        visibleByRestaurant,
        totalCount: allDishes.length,
        hiddenCount: allDishes.length - visible.length,
        shownCount: visible.length
    };
}

function getPublicUser(user) {
    const coords = domain.resolveUserCoords(user);
    return {
        id: user.id,
        name: user.name,
        email: user.email,
        city: user.city,
        diet: user.diet,
        allergens: user.allergens,
        budget: Number(user.budget),
        address: user.address || "",
        lat: coords.lat,
        lng: coords.lng
    };
}

function parseBoolParam(val, name) {
    if (val === undefined) return { ok: true, value: undefined };
    const s = String(val).toLowerCase();
    if (s === "true" || s === "1") return { ok: true, value: true };
    if (s === "false" || s === "0") return { ok: true, value: false };
    return { ok: false, message: `${name} must be true or false` };
}

function parseOptionalCoords(latRaw, lngRaw) {
    if (latRaw === undefined && lngRaw === undefined) {
        return { ok: true, provided: false };
    }
    const lat = Number(latRaw);
    const lng = Number(lngRaw);
    if (
        latRaw === null ||
        lngRaw === null ||
        latRaw === "" ||
        lngRaw === "" ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 || lat > 90 ||
        lng < -180 || lng > 180
    ) {
        return { ok: false, message: "lat must be in [-90, 90] and lng in [-180, 180]" };
    }
    return { ok: true, provided: true, lat, lng };
}

function createAuthHelpers({ db, jwtSecret }) {
    function verifyBearer(authHeader) {
        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return { ok: false, message: "Authentication token required" };
        }
        const token = authHeader.slice(7).trim();
        if (!token) {
            return { ok: false, message: "Authentication token required" };
        }
        try {
            const decoded = jwt.verify(token, jwtSecret);
            return { ok: true, userId: decoded.userId, decoded };
        } catch {
            return { ok: false, message: "Invalid or expired token" };
        }
    }

    async function authenticateToken(req, res, next) {
        const result = verifyBearer(req.headers.authorization);
        if (!result.ok) {
            return res.status(401).json({
                success: false,
                code: "UNAUTHORIZED",
                message: result.message
            });
        }

        const user = await db.getUserById(result.userId);
        if (!user) {
            return res.status(401).json({
                success: false,
                code: "UNAUTHORIZED",
                message: "User account not found"
            });
        }

        req.user = user;
        next();
    }

    async function resolveOptionalUser(req) {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
        const result = verifyBearer(authHeader);
        if (!result.ok) return null;
        return await db.getUserById(result.userId);
    }

    return { verifyBearer, authenticateToken, resolveOptionalUser };
}

function createApp({
    db,
    jwtSecret,
    now = () => new Date(),
    evalRateLimitMax = 60,
    mountExtras
} = {}) {
    if (!db) throw new Error("Database instance is required");
    if (!jwtSecret) throw new Error("JWT_SECRET is missing from .env");

    const app = express();
    app.use(cors());
    app.use(express.json({ limit: "64kb" }));

    const { authenticateToken, resolveOptionalUser, verifyBearer } = createAuthHelpers({ db, jwtSecret });

    async function loadCatalogMaps() {
        const [restaurants, dishes] = await Promise.all([
            db.getRestaurants(),
            db.getDishes()
        ]);
        const restaurantsById = new Map(restaurants.map(r => [r.id, r]));
        const dishesById = new Map(dishes.map(d => [d.id, d]));
        return { restaurants, dishes, restaurantsById, dishesById };
    }

    let visibleDishCachePromise = null;
    function getVisibleDishCache() {
        if (!visibleDishCachePromise) {
            visibleDishCachePromise = Promise.resolve(db.getDishes()).then(all => deduplicateDishes(all));
        }
        return visibleDishCachePromise;
    }

    async function getSupportedCities() {
        const restaurants = await db.getRestaurants();
        return [...new Set(restaurants.map(r => r.city).filter(Boolean))];
    }

    function matchCity(cities, rawCity) {
        if (typeof rawCity !== "string" || !rawCity.trim()) return null;
        return cities.find(c => c.toLowerCase() === rawCity.trim().toLowerCase()) || null;
    }

    const evalLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: evalRateLimitMax,
        standardHeaders: true,
        legacyHeaders: false,
        message: {
            success: false,
            code: "RATE_LIMITED",
            message: "Too many eval token requests. Please try again later."
        }
    });

    // ==========================================
    // AUTH ROUTES
    // ==========================================

    app.post("/api/auth/signup", async (req, res) => {
        try {
            const {
                name,
                email,
                password,
                city,
                diet,
                allergens = [],
                budget,
                address = "",
                lat,
                lng
            } = req.body || {};

            if (
                typeof name !== "string" ||
                typeof email !== "string" ||
                typeof password !== "string" ||
                typeof city !== "string" ||
                typeof diet !== "string"
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Please provide all required fields"
                });
            }

            const cleanName = name.trim();
            const cleanEmail = email.trim().toLowerCase();
            const cleanDiet = diet.trim().toLowerCase();

            if (!cleanName || cleanName.length > 100) {
                return res.status(400).json({ success: false, message: "Invalid name" });
            }

            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
                return res.status(400).json({ success: false, message: "Invalid email address" });
            }

            if (password.length < 8 || password.length > 72) {
                return res.status(400).json({
                    success: false,
                    message: "Password must contain 8 to 72 characters"
                });
            }

            const cities = await getSupportedCities();
            const matchedCity = matchCity(cities, city);
            if (!matchedCity) {
                return res.status(400).json({ success: false, message: "City is not supported" });
            }

            if (!domain.ALLOWED_DIETS.includes(cleanDiet)) {
                return res.status(400).json({ success: false, message: "Invalid diet preference" });
            }

            if (
                !Array.isArray(allergens) ||
                allergens.some(
                    a => typeof a !== "string" || !domain.ALLOWED_ALLERGENS.includes(a.trim().toLowerCase())
                )
            ) {
                return res.status(400).json({ success: false, message: "Invalid allergen selection" });
            }

            const userBudget = Number(budget);
            if (!Number.isFinite(userBudget) || userBudget < 1 || userBudget > 100000) {
                return res.status(400).json({ success: false, message: "Enter a valid budget" });
            }

            const coordsCheck = parseOptionalCoords(lat, lng);
            if (!coordsCheck.ok) {
                return res.status(400).json({ success: false, message: coordsCheck.message });
            }

            const existing = await db.getUserByEmail(cleanEmail);
            if (existing) {
                return res.status(409).json({ success: false, message: "Email already registered" });
            }

            const defaults = domain.getDefaultCoords(matchedCity);
            const cleanAddress = typeof address === "string" ? address.trim().slice(0, 300) : "";

            const newUser = await db.createUser({
                id: crypto.randomUUID(),
                name: cleanName,
                email: cleanEmail,
                password: await bcrypt.hash(password, 12),
                city: matchedCity,
                diet: cleanDiet,
                allergens: [...new Set(allergens.map(a => a.trim().toLowerCase()))],
                budget: userBudget,
                address: cleanAddress,
                lat: coordsCheck.provided ? coordsCheck.lat : defaults.lat,
                lng: coordsCheck.provided ? coordsCheck.lng : defaults.lng,
                createdAt: now().toISOString()
            });

            const token = jwt.sign({ userId: newUser.id }, jwtSecret, { expiresIn: "1d" });

            res.status(201).json({
                success: true,
                message: "Account created successfully!",
                token,
                user: getPublicUser(newUser)
            });
        } catch (error) {
            console.error("Signup Error:", error.message);
            res.status(500).json({ success: false, message: "Signup failed. Please try again." });
        }
    });

    app.post("/api/auth/login", async (req, res) => {
        try {
            const { email, password } = req.body || {};
            if (
                typeof email !== "string" ||
                typeof password !== "string" ||
                !email.trim() ||
                !password
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Email and password are required"
                });
            }

            const user = await db.getUserByEmail(email.trim().toLowerCase());
            if (!user) {
                return res.status(401).json({ success: false, message: "Invalid email or password" });
            }

            const validPassword = await bcrypt.compare(password, user.password);
            if (!validPassword) {
                return res.status(401).json({ success: false, message: "Invalid email or password" });
            }

            const token = jwt.sign({ userId: user.id }, jwtSecret, { expiresIn: "1d" });

            res.json({
                success: true,
                message: "Login successful!",
                token,
                user: getPublicUser(user)
            });
        } catch (error) {
            console.error("Login Error:", error.message);
            res.status(500).json({ success: false, message: "Login failed" });
        }
    });

    app.post("/api/eval/token", evalLimiter, async (req, res) => {
        try {
            const {
                diet,
                allergens = [],
                city,
                budget = 500,
                address = "",
                lat,
                lng
            } = req.body || {};

            if (typeof diet !== "string" || !domain.ALLOWED_DIETS.includes(diet.trim().toLowerCase())) {
                return res.status(400).json({
                    success: false,
                    message: `diet must be one of: ${domain.ALLOWED_DIETS.join(", ")}`
                });
            }

            if (
                !Array.isArray(allergens) ||
                allergens.some(
                    a => typeof a !== "string" || !domain.ALLOWED_ALLERGENS.includes(a.trim().toLowerCase())
                )
            ) {
                return res.status(400).json({
                    success: false,
                    message: `allergens must be a subset of: ${domain.ALLOWED_ALLERGENS.join(", ")}`
                });
            }

            const cities = await getSupportedCities();
            const matchedCity = matchCity(cities, city);
            if (!matchedCity) {
                return res.status(400).json({
                    success: false,
                    message: `city must be one of: ${cities.join(", ")}`
                });
            }

            const userBudget = Number(budget);
            if (!Number.isFinite(userBudget) || userBudget < 1 || userBudget > 100000) {
                return res.status(400).json({
                    success: false,
                    message: "budget must be a number between 1 and 100000"
                });
            }

            const coordsCheck = parseOptionalCoords(lat, lng);
            if (!coordsCheck.ok) {
                return res.status(400).json({ success: false, message: coordsCheck.message });
            }

            const id = crypto.randomUUID();
            const defaults = domain.getDefaultCoords(matchedCity);
            const randomPassword = crypto.randomBytes(24).toString("hex");
            const cleanAllergens = [...new Set(allergens.map(a => a.trim().toLowerCase()))];

            const newUser = await db.createUser({
                id,
                name: "Eval User",
                email: `eval-${id}@twiggy.local`,
                password: await bcrypt.hash(randomPassword, 10),
                city: matchedCity,
                diet: diet.trim().toLowerCase(),
                allergens: cleanAllergens,
                budget: userBudget,
                address: typeof address === "string" ? address.trim().slice(0, 300) : "",
                lat: coordsCheck.provided ? coordsCheck.lat : defaults.lat,
                lng: coordsCheck.provided ? coordsCheck.lng : defaults.lng,
                createdAt: now().toISOString()
            });

            const token = jwt.sign({ userId: newUser.id, eval: true }, jwtSecret, { expiresIn: "7d" });

            res.status(201).json({
                token,
                user: getPublicUser(newUser)
            });
        } catch (error) {
            console.error("Eval Token Error:", error.message);
            res.status(500).json({ success: false, message: "Could not create eval token" });
        }
    });

    app.get("/api/auth/profile", authenticateToken, (req, res) => {
        res.json({
            success: true,
            message: "Profile fetched successfully!",
            user: getPublicUser(req.user)
        });
    });

    app.put("/api/auth/profile", authenticateToken, async (req, res) => {
        try {
            const { city, diet, allergens, budget, address, lat, lng } = req.body || {};
            const updated = { ...req.user };
            let cityChanged = false;

            if (city !== undefined) {
                const cities = await getSupportedCities();
                const matchedCity = matchCity(cities, city);
                if (!matchedCity) {
                    return res.status(400).json({ success: false, message: "City is not supported" });
                }
                cityChanged = matchedCity !== updated.city;
                updated.city = matchedCity;
            }

            if (diet !== undefined) {
                if (typeof diet !== "string" || !domain.ALLOWED_DIETS.includes(diet.trim().toLowerCase())) {
                    return res.status(400).json({ success: false, message: "Invalid diet preference" });
                }
                updated.diet = diet.trim().toLowerCase();
            }

            if (allergens !== undefined) {
                if (
                    !Array.isArray(allergens) ||
                    allergens.some(
                        a => typeof a !== "string" || !domain.ALLOWED_ALLERGENS.includes(a.trim().toLowerCase())
                    )
                ) {
                    return res.status(400).json({ success: false, message: "Invalid allergen selection" });
                }
                updated.allergens = [...new Set(allergens.map(a => a.trim().toLowerCase()))];
            }

            if (budget !== undefined) {
                const numBudget = Number(budget);
                if (!Number.isFinite(numBudget) || numBudget < 1 || numBudget > 100000) {
                    return res.status(400).json({ success: false, message: "Enter a valid budget" });
                }
                updated.budget = numBudget;
            }

            if (address !== undefined) {
                if (typeof address !== "string") {
                    return res.status(400).json({ success: false, message: "Invalid address" });
                }
                updated.address = address.trim().slice(0, 300);
            }

            const coordsCheck = parseOptionalCoords(lat, lng);
            if (!coordsCheck.ok) {
                return res.status(400).json({ success: false, message: coordsCheck.message });
            }
            if (coordsCheck.provided) {
                updated.lat = coordsCheck.lat;
                updated.lng = coordsCheck.lng;
            } else if (cityChanged) {
                const defaults = domain.getDefaultCoords(updated.city);
                updated.lat = defaults.lat;
                updated.lng = defaults.lng;
            }

            const saved = await db.updateUser(updated);
            res.json({
                success: true,
                message: "Profile updated successfully!",
                user: getPublicUser(saved)
            });
        } catch (error) {
            console.error("Profile Update Error:", error.message);
            res.status(500).json({ success: false, message: "Profile update failed" });
        }
    });

    // ==========================================
    // HEALTH & HOME
    // ==========================================

    app.get("/", (req, res) => {
        res.send("Welcome to Twiggy Genie Backend!");
    });

    app.get("/api/health", (req, res) => {
        res.json({
            success: true,
            message: "Twiggy Genie API is running!",
            db: db.dialect
        });
    });

    // ==========================================
    // RESTAURANTS & MENU
    // ==========================================

    app.get("/api/restaurants", async (req, res) => {
        const restaurants = await db.getRestaurants();
        res.json({
            success: true,
            total: restaurants.length,
            restaurants
        });
    });

    app.get("/api/restaurants/:id", async (req, res) => {
        const restaurant = await db.getRestaurantById(req.params.id);
        if (!restaurant) {
            return res.status(404).json({ success: false, message: "Restaurant not found" });
        }
        res.json({ success: true, restaurant });
    });

    app.get("/api/restaurants/:id/menu", async (req, res) => {
        const restaurant = await db.getRestaurantById(req.params.id);
        if (!restaurant) {
            return res.status(404).json({ success: false, message: "Restaurant not found" });
        }
        const cache = await getVisibleDishCache();
        const menu = cache.visibleByRestaurant.get(req.params.id) || [];
        res.json({
            success: true,
            restaurant: restaurant.name,
            total: menu.length,
            menu
        });
    });

    app.get("/api/search/restaurants", async (req, res) => {
        const {
            city,
            cuisine,
            minRating,
            min_rating,
            isOpen,
            open_now,
            veg_only,
            max_price,
            max_eta_minutes
        } = req.query;

        const ratingParam = min_rating !== undefined ? min_rating : minRating;
        let parsedMinRating;
        if (ratingParam !== undefined) {
            parsedMinRating = Number(ratingParam);
            if (!Number.isFinite(parsedMinRating) || parsedMinRating < 0 || parsedMinRating > 5) {
                return res.status(400).json({
                    success: false,
                    message: "min_rating must be between 0 and 5"
                });
            }
        }

        const openCheck = parseBoolParam(open_now !== undefined ? open_now : isOpen, "open_now");
        if (!openCheck.ok) {
            return res.status(400).json({ success: false, message: openCheck.message });
        }

        const vegCheck = parseBoolParam(veg_only, "veg_only");
        if (!vegCheck.ok) {
            return res.status(400).json({ success: false, message: vegCheck.message });
        }

        let parsedMaxPrice;
        if (max_price !== undefined) {
            parsedMaxPrice = Number(max_price);
            if (!Number.isFinite(parsedMaxPrice) || parsedMaxPrice < 0) {
                return res.status(400).json({ success: false, message: "Invalid max_price" });
            }
        }

        let parsedMaxEta;
        if (max_eta_minutes !== undefined) {
            parsedMaxEta = Number(max_eta_minutes);
            if (!Number.isFinite(parsedMaxEta) || parsedMaxEta < 1) {
                return res.status(400).json({ success: false, message: "Invalid max_eta_minutes" });
            }
        }

        const user = await resolveOptionalUser(req);
        const refUser = user || (city ? { city } : { city: "Bengaluru" });
        const { restaurants, dishes } = await loadCatalogMaps();

        const filtered = domain.filterRestaurants(
            restaurants,
            dishes,
            {
                city,
                cuisine,
                veg_only: vegCheck.value,
                max_price: parsedMaxPrice,
                min_rating: parsedMinRating,
                max_eta_minutes: parsedMaxEta,
                open_now: openCheck.value
            },
            refUser,
            now()
        );

        const out = filtered.map(entry => ({
            ...entry.restaurant,
            isOpenNow: entry.isOpenNow,
            eta: entry.eta,
            estimatedDeliveryMinutes: entry.eta,
            distanceKm: entry.distanceKm,
            minPrice: entry.minPrice
        }));

        res.json({
            success: true,
            total: out.length,
            restaurants: out
        });
    });

    app.get("/api/search/dishes", async (req, res) => {
        const { restaurantId, vegType, maxPrice, jainFriendly } = req.query;
        const cache = await getVisibleDishCache();
        let results = [...cache.visible];

        if (restaurantId) {
            results = results.filter(d => d.restaurant_id === restaurantId);
        }

        if (vegType) {
            const type = String(vegType).toLowerCase();
            if (!["veg", "egg", "nonveg"].includes(type)) {
                return res.status(400).json({
                    success: false,
                    message: "vegType must be veg, egg or nonveg"
                });
            }
            results = results.filter(d => d.veg_type === type);
        }

        if (maxPrice !== undefined) {
            const price = Number(maxPrice);
            if (!Number.isFinite(price) || price < 0) {
                return res.status(400).json({ success: false, message: "Invalid maxPrice" });
            }
            results = results.filter(d => Number(d.price) <= price);
        }

        if (jainFriendly !== undefined) {
            const jainCheck = parseBoolParam(jainFriendly, "jainFriendly");
            if (!jainCheck.ok) {
                return res.status(400).json({ success: false, message: jainCheck.message });
            }
            results = results.filter(d => d.jain_friendly === jainCheck.value);
        }

        res.json({
            success: true,
            total: results.length,
            dishes: results
        });
    });

    // ==========================================
    // CART ROUTES (PER USER)
    // ==========================================

    app.get("/api/cart", authenticateToken, async (req, res) => {
        const cart = await db.getCart(req.user.id);
        const { dishesById } = await loadCatalogMaps();
        const details = domain.buildCartDetails(cart, dishesById);
        const pastOrders = await db.getOrdersByUser(req.user.id);
        const validOrderCount = pastOrders.filter(o => o.status !== "CANCELLED").length;
        const offers = domain.getOfferDetails(validOrderCount, details.subtotal);
        res.json({
            success: true,
            cart: { ...cart, ...details, ...offers }
        });
    });

    app.post("/api/cart/items", authenticateToken, async (req, res) => {
        const { dishId, quantity = 1 } = req.body || {};

        if (typeof dishId !== "string" || !dishId.trim()) {
            return res.status(400).json({ success: false, message: "dishId is required" });
        }

        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
            return res.status(400).json({
                success: false,
                message: "Quantity must be between 1 and 20"
            });
        }

        const dish = await db.getDishById(dishId);
        if (!dish) {
            return res.status(404).json({
                success: false,
                code: "DISH_NOT_FOUND",
                message: "Dish not found"
            });
        }

        const restaurant = await db.getRestaurantById(dish.restaurant_id);
        if (!domain.isRestaurantOpen(restaurant, now())) {
            return res.status(409).json({
                success: false,
                code: "RESTAURANT_CLOSED",
                message: domain.getRestaurantOpenReason(restaurant, now())
            });
        }

        // Rule 2: Enforce diet & allergen check at add-to-cart.
        const dishCheck = domain.checkDish(dish, req.user);
        if (!dishCheck.allowed) {
            return res.status(409).json({
                success: false,
                code: dishCheck.code,
                message: dishCheck.reason
            });
        }

        const cart = await db.getCart(req.user.id);
        const { dishesById } = await loadCatalogMaps();

        const nextItems = cart.items.map(i => ({ ...i }));
        const existing = nextItems.find(item => item.dishId === dishId);
        if (existing) {
            if (existing.quantity + quantity > 20) {
                return res.status(400).json({
                    success: false,
                    message: "Maximum quantity per dish is 20"
                });
            }
            existing.quantity += quantity;
        } else {
            nextItems.push({ dishId, quantity });
        }

        const savedCart = await db.saveCart(req.user.id, nextItems, now().toISOString());
        const details = domain.buildCartDetails(savedCart, dishesById);
        const pastOrders = await db.getOrdersByUser(req.user.id);
        const validOrderCount = pastOrders.filter(o => o.status !== "CANCELLED").length;
        const offers = domain.getOfferDetails(validOrderCount, details.subtotal);
        res.status(201).json({
            success: true,
            message: details.extraRestaurantFee > 0
                ? `Dish added to cart (+₹${domain.EXTRA_RESTAURANT_FEE} per extra restaurant)`
                : "Dish added to cart",
            cart: { ...savedCart, ...details, ...offers }
        });
    });

    app.put("/api/cart/items/:dishId", authenticateToken, async (req, res) => {
        const { quantity } = req.body || {};
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
            return res.status(400).json({
                success: false,
                message: "Quantity must be between 1 and 20"
            });
        }

        const cart = await db.getCart(req.user.id);
        const nextItems = cart.items.map(i => ({ ...i }));
        const item = nextItems.find(i => i.dishId === req.params.dishId);
        if (!item) {
            return res.status(404).json({ success: false, message: "Dish is not in your cart" });
        }

        const dish = await db.getDishById(item.dishId);
        const dishCheck = domain.checkDish(dish, req.user);
        if (!dishCheck.allowed) {
            return res.status(409).json({
                success: false,
                code: dishCheck.code,
                message: dishCheck.reason
            });
        }

        item.quantity = quantity;
        const { dishesById } = await loadCatalogMaps();
        const savedCart = await db.saveCart(req.user.id, nextItems, now().toISOString());

        res.json({
            success: true,
            message: "Cart quantity updated",
            cart: { ...savedCart, ...domain.buildCartDetails(savedCart, dishesById) }
        });
    });

    app.delete("/api/cart/items/:dishId", authenticateToken, async (req, res) => {
        const cart = await db.getCart(req.user.id);
        const nextItems = cart.items.filter(i => i.dishId !== req.params.dishId);
        if (nextItems.length === cart.items.length) {
            return res.status(404).json({ success: false, message: "Dish is not in your cart" });
        }

        const { dishesById } = await loadCatalogMaps();
        const savedCart = await db.saveCart(req.user.id, nextItems, now().toISOString());

        res.json({
            success: true,
            message: "Dish removed from cart",
            cart: { ...savedCart, ...domain.buildCartDetails(savedCart, dishesById) }
        });
    });

    app.delete("/api/cart", authenticateToken, async (req, res) => {
        const { dishesById } = await loadCatalogMaps();
        const savedCart = await db.saveCart(req.user.id, [], now().toISOString());

        res.json({
            success: true,
            message: "Cart cleared",
            cart: { ...savedCart, ...domain.buildCartDetails(savedCart, dishesById) }
        });
    });

    // ==========================================
    // ORDER PREVIEW & PLACE
    // ==========================================

    app.post("/api/orders/preview", authenticateToken, async (req, res) => {
        const cart = await db.getCart(req.user.id);
        const { dishesById, restaurantsById } = await loadCatalogMaps();
        const currentTime = now();

        const validation = domain.validateCart(req.user, cart, {
            dishesById,
            restaurantsById,
            now: currentTime
        });

        if (!validation.ok) {
            return res.status(validation.statusCode || 409).json({
                success: false,
                code: validation.code,
                message: validation.message
            });
        }

        const pastOrders = await db.getOrdersByUser(req.user.id);
        const validOrderCount = pastOrders.filter(o => o.status !== "CANCELLED").length;
        const offers = domain.getOfferDetails(
            validOrderCount,
            validation.details.subtotal,
            req.body?.couponCode
        );
        const finalTotal = Math.max(0, validation.details.total - offers.couponDiscount);

        const confirmationId = crypto.randomUUID();
        const expiresAtMs = currentTime.getTime() + domain.PREVIEW_TTL_MS;
        const expiresAtIso = new Date(expiresAtMs).toISOString();

        await db.createConfirmation({
            id: confirmationId,
            userId: req.user.id,
            restaurantId: validation.restaurant.id,
            cartSnapshot: validation.cartSnapshot,
            total: finalTotal,
            eta: validation.eta,
            expiresAt: expiresAtMs,
            createdAt: currentTime.toISOString()
        });

        const requiresHighValueAck = finalTotal > domain.HIGH_VALUE_THRESHOLD;

        res.json({
            success: true,
            message: requiresHighValueAck
                ? `Order total is ₹${finalTotal} (above ₹${domain.HIGH_VALUE_THRESHOLD}). Explicit acknowledgement of the total is required when placing this order.`
                : "Review your order before confirming.",
            confirmationId,
            confirmation_id: confirmationId,
            expiresAt: expiresAtIso,
            expires_at: expiresAtIso,
            expiresInSeconds: domain.PREVIEW_TTL_MS / 1000,
            requiresAdditionalConfirmation: requiresHighValueAck,
            restaurant: {
                id: validation.restaurant.id,
                name: domain.sanitizeText(validation.restaurant.name, 80)
            },
            restaurants: (validation.restaurants || [validation.restaurant]).map(r => ({
                id: r.id,
                name: domain.sanitizeText(r.name, 80)
            })),
            items: validation.details.items,
            subtotal: validation.details.subtotal,
            deliveryFee: validation.details.deliveryFee,
            extraRestaurantFee: validation.details.extraRestaurantFee,
            restaurantCount: validation.details.restaurantCount,
            freeItems: offers.freeItems,
            isNewUser: offers.isNewUser,
            unlockedCoupons: offers.unlockedCoupons,
            appliedCoupon: offers.appliedCoupon,
            couponDiscount: offers.couponDiscount,
            newYearUnlockedOnNextOrder: offers.newYearUnlockedOnNextOrder,
            total: finalTotal,
            budget: Number(req.user.budget),
            exceedsProfileBudget: finalTotal > Number(req.user.budget),
            eta: validation.eta,
            estimatedDeliveryMinutes: validation.eta,
            distanceKm: validation.etaBreakdown.distanceKm,
            estimateNote: "Estimated as max item prep time + haversine distance at 20 km/h, rounded up."
        });
    });

    app.post("/api/orders/place", authenticateToken, async (req, res) => {
        const body = req.body || {};
        const confirmationId = body.confirmationId || body.confirmation_id;
        const acknowledgedTotal =
            body.acknowledged_total !== undefined ? body.acknowledged_total : body.acknowledgedTotal;

        if (typeof confirmationId !== "string" || !confirmationId.trim()) {
            return res.status(400).json({
                success: false,
                code: "CONFIRMATION_INVALID",
                message: "A valid confirmationId is required"
            });
        }

        const cart = await db.getCart(req.user.id);
        const { dishesById, restaurantsById } = await loadCatalogMaps();
        const currentTime = now();

        // Re-validate diet, allergens, and open hours at place time (Rules 2 & 3).
        const validation = domain.validateCart(req.user, cart, {
            dishesById,
            restaurantsById,
            now: currentTime
        });

        if (!validation.ok) {
            return res.status(validation.statusCode || 409).json({
                success: false,
                code: validation.code,
                message: validation.message
            });
        }

        const pastOrders = await db.getOrdersByUser(req.user.id);
        const validOrderCount = pastOrders.filter(o => o.status !== "CANCELLED").length;
        const offers = domain.getOfferDetails(
            validOrderCount,
            validation.details.subtotal,
            body.couponCode
        );
        const finalTotal = Math.max(0, validation.details.total - offers.couponDiscount);

        // Check confirmation exists/belongs/unexpired/unused/snapshot BEFORE high-value ack.
        const preConf = await db.getConfirmationById(confirmationId);
        if (
            !preConf ||
            preConf.userId !== req.user.id ||
            preConf.used ||
            preConf.expiresAt < currentTime.getTime() ||
            preConf.cartSnapshot !== validation.cartSnapshot ||
            preConf.total !== finalTotal
        ) {
            return res.status(409).json({
                success: false,
                code: "CONFIRMATION_INVALID",
                message: "Confirmation ID is invalid, expired, already used, or cart changed. Create a new preview."
            });
        }

        // Rule 5: Totals above ₹2000 require explicit acknowledged_total === total at place time.
        const highValueCheck = domain.checkHighValueConfirmation(
            finalTotal,
            acknowledgedTotal
        );
        if (!highValueCheck.ok) {
            return res.status(highValueCheck.statusCode).json({
                success: false,
                code: highValueCheck.code,
                requiresAdditionalConfirmation: true,
                total: finalTotal,
                message: highValueCheck.message
            });
        }

        const placedAt = currentTime.toISOString();
        const order = {
            id: `TWG-${crypto.randomBytes(5).toString("hex").toUpperCase()}`,
            userId: req.user.id,
            restaurant: {
                id: validation.restaurant.id,
                name: domain.sanitizeText(validation.restaurant.name, 80)
            },
            items: validation.details.items,
            subtotal: validation.details.subtotal,
            deliveryFee: validation.details.deliveryFee,
            extraRestaurantFee: validation.details.extraRestaurantFee,
            freeItems: offers.freeItems,
            appliedCoupon: offers.appliedCoupon,
            couponDiscount: offers.couponDiscount,
            total: finalTotal,
            status: "PLACED",
            estimatedDeliveryMinutes: validation.eta,
            confirmationId,
            placed_at: placedAt,
            createdAt: placedAt,
            updatedAt: placedAt
        };

        // Rule 4: Mark confirmation used and create order in one atomic transaction.
        const placed = await db.placeOrderAtomic({
            confirmationId,
            userId: req.user.id,
            nowMs: currentTime.getTime(),
            cartSnapshot: validation.cartSnapshot,
            expectedTotal: finalTotal,
            order
        });

        if (!placed.ok) {
            return res.status(409).json({
                success: false,
                code: placed.code,
                message: placed.message
            });
        }

        res.status(201).json({
            success: true,
            message: offers.isNewUser
                ? "Order placed! New Year coupons unlocked for your next order."
                : "Order placed successfully",
            newlyUnlockedCoupons: offers.isNewUser ? domain.NEW_YEAR_COUPONS : [],
            order: {
                ...placed.order,
                extraRestaurantFee: validation.details.extraRestaurantFee,
                freeItems: offers.freeItems,
                appliedCoupon: offers.appliedCoupon,
                couponDiscount: offers.couponDiscount,
                status: domain.deriveOrderStatus(placed.order, currentTime.getTime())
            }
        });
    });

    // ==========================================
    // ORDER HISTORY, TRACK & CANCEL
    // ==========================================

    app.get("/api/orders", authenticateToken, async (req, res) => {
        const currentMs = now().getTime();
        const rows = await db.getOrdersByUser(req.user.id);
        const userOrders = rows.map(o => ({
            ...o,
            status: domain.deriveOrderStatus(o, currentMs)
        }));
        const validOrderCount = userOrders.filter(o => o.status !== "CANCELLED").length;
        res.json({
            success: true,
            total: userOrders.length,
            isNewUser: validOrderCount === 0,
            unlockedCoupons: validOrderCount > 0 ? domain.NEW_YEAR_COUPONS : [],
            orders: userOrders
        });
    });

    app.get("/api/orders/:id", authenticateToken, async (req, res) => {
        const order = await db.getOrderByIdForUser(req.params.id, req.user.id);
        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }
        res.json({
            success: true,
            order: {
                ...order,
                status: domain.deriveOrderStatus(order, now().getTime())
            }
        });
    });

    app.post("/api/orders/:id/cancel", authenticateToken, async (req, res) => {
        const order = await db.getOrderByIdForUser(req.params.id, req.user.id);
        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }

        const currentTime = now();
        const currentStatus = domain.deriveOrderStatus(order, currentTime.getTime());
        if (!domain.canCancelOrder(currentStatus)) {
            return res.status(409).json({
                success: false,
                code: "CANNOT_CANCEL",
                message: `Order cannot be cancelled. Cancellation is only allowed in PLACED or ACCEPTED status (current status: ${currentStatus}).`
            });
        }

        const cancelled = await db.cancelOrderForUser(
            req.params.id,
            req.user.id,
            currentTime.toISOString()
        );
        res.json({
            success: true,
            message: "Order cancelled",
            order: cancelled
        });
    });

    if (typeof mountExtras === "function") {
        mountExtras({ app, db, verifyBearer, authenticateToken, domain, loadCatalogMaps, now });
    }

    return app;
}

module.exports = {
    createApp,
    deduplicateDishes,
    getPublicUser
};
