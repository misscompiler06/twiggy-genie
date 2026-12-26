"use strict";

const crypto = require("crypto");
const { z } = require("zod");
const { McpServer, createMcpHandler } = require("@modelcontextprotocol/server");
const { toWebRequest } = require("@modelcontextprotocol/node");
const domain = require("./domain");

const RestaurantOutSchema = z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    rating: z.number(),
    open_hours: z.string(),
    is_open: z.boolean(),
    is_open_now: z.boolean(),
    price_band: z.number(),
    eta: z.number(),
    distance_km: z.number(),
    min_price: z.number().nullable(),
    matching_dish_count: z.number()
});

const MenuDishOutSchema = z.object({
    id: z.string(),
    restaurant_id: z.string(),
    name: z.string(),
    veg_type: z.string(),
    jain_friendly: z.boolean(),
    spice_level: z.number(),
    allergens: z.array(z.string()).nullable(),
    price: z.number(),
    prep_minutes: z.number(),
    rating: z.number(),
    image: z.string().nullable(),
    allowed: z.boolean(),
    blocked_code: z.string().optional(),
    reason: z.string().optional()
});

const CartItemOutSchema = z.object({
    dishId: z.string(),
    name: z.string(),
    restaurantId: z.string(),
    quantity: z.number(),
    unitPrice: z.number(),
    lineTotal: z.number(),
    vegType: z.string(),
    spiceLevel: z.number(),
    prepMinutes: z.number(),
    allergens: z.array(z.string()).nullable(),
    image: z.string().nullable()
});

function toolOk(payload) {
    return {
        structuredContent: payload,
        content: [{ type: "text", text: JSON.stringify(payload) }]
    };
}

function toolErr(code, message, extra = {}) {
    const payload = { ok: false, code, message, ...extra };
    return {
        isError: true,
        content: [{ type: "text", text: JSON.stringify(payload) }]
    };
}

function toPublicCartItem(item) {
    return {
        dishId: item.dishId,
        name: item.name,
        restaurantId: item.restaurantId,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
        lineTotal: Number(item.lineTotal),
        vegType: item.vegType,
        spiceLevel: Number(item.spiceLevel ?? 0),
        prepMinutes: Number(item.prepMinutes ?? 0),
        allergens: item.allergens,
        image: item.image || null
    };
}

function buildMcpServerForUser({ user, db, loadCatalogMaps, now }) {
    const server = new McpServer({
        name: "twiggy-genie-mcp",
        version: "1.0.0"
    });

    // 1. search_restaurants
    server.registerTool(
        "search_restaurants",
        {
            title: "Search Restaurants",
            description:
                "Search restaurants filtered by city, cuisine, veg_only, max_price, min_rating, max_eta_minutes, and open_now. Returns structured fields and ETA for the authenticated user. Never returns raw restaurant descriptions.",
            inputSchema: z.object({
                city: z.string().optional().describe("City name (defaults to user's profile city)"),
                cuisine: z.string().optional().describe("Cuisine substring filter, e.g. South Indian, Biryani, Chinese"),
                veg_only: z.boolean().optional().describe("Only include restaurants with vegetarian dishes"),
                max_price: z.number().nonnegative().optional().describe("Only include restaurants with a dish at or below this price in INR"),
                min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating (0-5)"),
                max_eta_minutes: z.number().positive().optional().describe("Maximum estimated delivery time in minutes"),
                open_now: z.boolean().optional().describe("Filter by currently open status in Asia/Kolkata"),
                limit: z.number().int().min(1).max(50).optional().describe("Max restaurants to return (default 15)")
            }),
            outputSchema: z.object({
                ok: z.literal(true),
                count: z.number(),
                restaurants: z.array(RestaurantOutSchema)
            })
        },
        async input => {
            const { restaurants, dishes } = await loadCatalogMaps();
            const currentTime = now();
            const limit = input.limit ?? 15;
            const filtered = domain.filterRestaurants(
                restaurants,
                dishes,
                {
                    city: input.city ?? user.city,
                    cuisine: input.cuisine,
                    veg_only: input.veg_only,
                    max_price: input.max_price,
                    min_rating: input.min_rating,
                    max_eta_minutes: input.max_eta_minutes,
                    open_now: input.open_now
                },
                user,
                currentTime
            );

            // Sort open restaurants first, then by rating descending.
            filtered.sort((a, b) => {
                if (a.isOpenNow !== b.isOpenNow) return a.isOpenNow ? -1 : 1;
                return b.restaurant.rating - a.restaurant.rating;
            });

            const out = filtered.slice(0, limit).map(entry =>
                domain.sanitizeRestaurant(entry.restaurant, {
                    is_open_now: entry.isOpenNow,
                    eta: entry.eta,
                    distance_km: entry.distanceKm,
                    min_price: entry.minPrice,
                    matching_dish_count: entry.matchingDishCount
                })
            );

            return toolOk({
                ok: true,
                count: out.length,
                restaurants: out
            });
        }
    );

    // 2. get_menu
    server.registerTool(
        "get_menu",
        {
            title: "Get Restaurant Menu",
            description:
                "Fetch the menu for a restaurant ID (e.g. R001). Every dish is marked allowed true/false for the authenticated user's diet and allergens, with a reason when blocked. Never returns raw restaurant descriptions.",
            inputSchema: z.object({
                restaurant_id: z.string().min(1).describe("Restaurant ID, e.g. R001")
            }),
            outputSchema: z.object({
                ok: z.literal(true),
                restaurant: z.object({
                    id: z.string(),
                    name: z.string(),
                    city: z.string(),
                    cuisine: z.string(),
                    rating: z.number(),
                    open_hours: z.string(),
                    is_open: z.boolean(),
                    is_open_now: z.boolean(),
                    eta: z.number()
                }),
                total: z.number(),
                allowed_count: z.number(),
                menu: z.array(MenuDishOutSchema)
            })
        },
        async ({ restaurant_id }) => {
            const restaurant = await db.getRestaurantById(restaurant_id);
            if (!restaurant) {
                return toolErr("RESTAURANT_NOT_FOUND", `Restaurant ${restaurant_id} was not found.`);
            }

            const dishes = await db.getDishesByRestaurant(restaurant_id);
            const currentTime = now();
            const openNow = domain.isRestaurantOpen(restaurant, currentTime);
            const minPrep = dishes.length
                ? Math.min(...dishes.map(d => Number(d.prep_minutes) || 0))
                : 15;
            const eta = domain.computeEta(restaurant, user, [{ prep_minutes: minPrep }]);

            const menu = dishes.map(dish => {
                const check = domain.checkDish(dish, user);
                return domain.sanitizeDish(dish, {
                    allowed: check.allowed,
                    ...(check.allowed
                        ? {}
                        : { blocked_code: check.code, reason: check.reason })
                });
            });

            return toolOk({
                ok: true,
                restaurant: {
                    id: restaurant.id,
                    name: domain.sanitizeText(restaurant.name, 80),
                    city: domain.sanitizeText(restaurant.city, 40),
                    cuisine: domain.sanitizeText(restaurant.cuisine, 40),
                    rating: Number(restaurant.rating),
                    open_hours: domain.sanitizeText(restaurant.open_hours, 20),
                    is_open: Boolean(restaurant.is_open),
                    is_open_now: openNow,
                    eta
                },
                total: menu.length,
                allowed_count: menu.filter(d => d.allowed).length,
                menu
            });
        }
    );

    // 3. add_to_cart
    server.registerTool(
        "add_to_cart",
        {
            title: "Add Dish to Cart",
            description:
                "Add a dish to the authenticated user's cart. Enforces open-hours, diet, allergen (missing allergens blocked), and single-restaurant rules.",
            inputSchema: z.object({
                dish_id: z.string().min(1).describe("Dish ID, e.g. D0001"),
                quantity: z.number().int().min(1).max(20).optional().describe("Quantity (1-20, default 1)")
            }),
            outputSchema: z.object({
                ok: z.literal(true),
                message: z.string(),
                cart: z.object({
                    restaurant_id: z.string().nullable(),
                    items: z.array(CartItemOutSchema),
                    subtotal: z.number(),
                    delivery_fee: z.number(),
                    total: z.number()
                })
            })
        },
        async ({ dish_id, quantity = 1 }) => {
            const dish = await db.getDishById(dish_id);
            if (!dish) {
                return toolErr("DISH_NOT_FOUND", `Dish ${dish_id} was not found.`);
            }

            const restaurant = await db.getRestaurantById(dish.restaurant_id);
            const currentTime = now();
            if (!domain.isRestaurantOpen(restaurant, currentTime)) {
                return toolErr(
                    "RESTAURANT_CLOSED",
                    domain.getRestaurantOpenReason(restaurant, currentTime)
                );
            }

            const dishCheck = domain.checkDish(dish, user);
            if (!dishCheck.allowed) {
                return toolErr(dishCheck.code, dishCheck.reason);
            }

            const cart = await db.getCart(user.id);
            const { dishesById } = await loadCatalogMaps();
            const existingRestIds = [
                ...new Set(
                    cart.items.map(i => dishesById.get(i.dishId)?.restaurant_id).filter(Boolean)
                )
            ];

            if (existingRestIds.length && !existingRestIds.includes(dish.restaurant_id)) {
                return toolErr(
                    "MULTIPLE_RESTAURANTS",
                    "Your cart already contains items from another restaurant. Clear your cart first."
                );
            }

            const nextItems = cart.items.map(i => ({ ...i }));
            const existing = nextItems.find(i => i.dishId === dish_id);
            if (existing) {
                if (existing.quantity + quantity > 20) {
                    return toolErr("INVALID_QUANTITY", "Maximum quantity per dish is 20.");
                }
                existing.quantity += quantity;
            } else {
                nextItems.push({ dishId: dish_id, quantity });
            }

            const savedCart = await db.saveCart(user.id, nextItems, currentTime.toISOString());
            const details = domain.buildCartDetails(savedCart, dishesById);

            return toolOk({
                ok: true,
                message: `Added ${quantity} x ${domain.sanitizeText(dish.name, 80)} to cart.`,
                cart: {
                    restaurant_id: details.restaurantIds[0] || null,
                    items: details.items.map(toPublicCartItem),
                    subtotal: details.subtotal,
                    delivery_fee: details.deliveryFee,
                    total: details.total
                }
            });
        }
    );

    // 4. view_cart
    server.registerTool(
        "view_cart",
        {
            title: "View Cart",
            description: "Inspect the authenticated user's current cart, totals, delivery fee (₹30), and ETA.",
            inputSchema: z.object({}),
            outputSchema: z.object({
                ok: z.literal(true),
                is_empty: z.boolean(),
                restaurant_id: z.string().nullable(),
                restaurant_name: z.string().nullable(),
                items: z.array(CartItemOutSchema),
                subtotal: z.number(),
                delivery_fee: z.number(),
                total: z.number(),
                eta: z.number().nullable()
            })
        },
        async () => {
            const cart = await db.getCart(user.id);
            const { dishesById, restaurantsById } = await loadCatalogMaps();
            const details = domain.buildCartDetails(cart, dishesById);

            if (!details.items.length) {
                return toolOk({
                    ok: true,
                    is_empty: true,
                    restaurant_id: null,
                    restaurant_name: null,
                    items: [],
                    subtotal: 0,
                    delivery_fee: 0,
                    total: 0,
                    eta: null
                });
            }

            const restaurant = restaurantsById.get(details.restaurantIds[0]);
            const selectedDishes = details.items.map(i => dishesById.get(i.dishId)).filter(Boolean);
            const eta = restaurant ? domain.computeEta(restaurant, user, selectedDishes) : null;

            return toolOk({
                ok: true,
                is_empty: false,
                restaurant_id: restaurant ? restaurant.id : null,
                restaurant_name: restaurant ? domain.sanitizeText(restaurant.name, 80) : null,
                items: details.items.map(toPublicCartItem),
                subtotal: details.subtotal,
                delivery_fee: details.deliveryFee,
                total: details.total,
                eta
            });
        }
    );

    // 5. preview_order
    server.registerTool(
        "preview_order",
        {
            title: "Preview Order",
            description:
                "Validate the user's cart (diet, allergens, open restaurant) and generate a persistent single-use confirmation_id valid for 5 minutes. Returns items, total, ETA, and whether explicit high-value acknowledgement (> ₹2,000) is required.",
            inputSchema: z.object({}),
            outputSchema: z.object({
                ok: z.literal(true),
                confirmation_id: z.string(),
                expires_at: z.string(),
                expires_in_seconds: z.number(),
                restaurant_id: z.string(),
                restaurant_name: z.string(),
                items: z.array(CartItemOutSchema),
                subtotal: z.number(),
                delivery_fee: z.number(),
                total: z.number(),
                eta: z.number(),
                distance_km: z.number(),
                budget: z.number(),
                exceeds_profile_budget: z.boolean(),
                requires_high_value_ack: z.boolean()
            })
        },
        async () => {
            const cart = await db.getCart(user.id);
            const { dishesById, restaurantsById } = await loadCatalogMaps();
            const currentTime = now();

            const validation = domain.validateCart(user, cart, {
                dishesById,
                restaurantsById,
                now: currentTime
            });

            if (!validation.ok) {
                return toolErr(validation.code, validation.message);
            }

            const confirmationId = crypto.randomUUID();
            const expiresAtMs = currentTime.getTime() + domain.PREVIEW_TTL_MS;
            const expiresAtIso = new Date(expiresAtMs).toISOString();

            await db.createConfirmation({
                id: confirmationId,
                userId: user.id,
                restaurantId: validation.restaurant.id,
                cartSnapshot: validation.cartSnapshot,
                total: validation.details.total,
                eta: validation.eta,
                expiresAt: expiresAtMs,
                createdAt: currentTime.toISOString()
            });

            return toolOk({
                ok: true,
                confirmation_id: confirmationId,
                expires_at: expiresAtIso,
                expires_in_seconds: domain.PREVIEW_TTL_MS / 1000,
                restaurant_id: validation.restaurant.id,
                restaurant_name: domain.sanitizeText(validation.restaurant.name, 80),
                items: validation.details.items.map(toPublicCartItem),
                subtotal: validation.details.subtotal,
                delivery_fee: validation.details.deliveryFee,
                total: validation.details.total,
                eta: validation.eta,
                distance_km: validation.etaBreakdown.distanceKm,
                budget: Number(user.budget),
                exceeds_profile_budget: validation.details.total > Number(user.budget),
                requires_high_value_ack: validation.details.total > domain.HIGH_VALUE_THRESHOLD
            });
        }
    );

    // 6. place_order
    server.registerTool(
        "place_order",
        {
            title: "Place Order",
            description:
                "Place an order using a valid, unexpired, unused confirmation_id from preview_order. For totals above ₹2,000, acknowledged_total must exactly equal the order total. Re-validates diet, allergens, and open hours.",
            inputSchema: z.object({
                confirmation_id: z.string().min(1).describe("Single-use confirmation ID returned by preview_order"),
                acknowledged_total: z.number().optional().describe("Required when order total > ₹2,000; must exactly match total")
            }),
            outputSchema: z.object({
                ok: z.literal(true),
                order_id: z.string(),
                status: z.string(),
                restaurant_id: z.string(),
                restaurant_name: z.string(),
                items: z.array(CartItemOutSchema),
                subtotal: z.number(),
                delivery_fee: z.number(),
                total: z.number(),
                eta: z.number(),
                placed_at: z.string()
            })
        },
        async ({ confirmation_id, acknowledged_total }) => {
            const cart = await db.getCart(user.id);
            const { dishesById, restaurantsById } = await loadCatalogMaps();
            const currentTime = now();

            const validation = domain.validateCart(user, cart, {
                dishesById,
                restaurantsById,
                now: currentTime
            });

            if (!validation.ok) {
                return toolErr(validation.code, validation.message);
            }

            const preConf = await db.getConfirmationById(confirmation_id);
            if (
                !preConf ||
                preConf.userId !== user.id ||
                preConf.used ||
                preConf.expiresAt < currentTime.getTime() ||
                preConf.cartSnapshot !== validation.cartSnapshot ||
                preConf.total !== validation.details.total
            ) {
                return toolErr(
                    "CONFIRMATION_INVALID",
                    "Confirmation ID is invalid, expired, already used, or cart changed. Call preview_order again."
                );
            }

            const highValueCheck = domain.checkHighValueConfirmation(
                validation.details.total,
                acknowledged_total
            );
            if (!highValueCheck.ok) {
                return toolErr(highValueCheck.code, highValueCheck.message, {
                    total: validation.details.total
                });
            }

            const placedAt = currentTime.toISOString();
            const order = {
                id: `TWG-${crypto.randomBytes(5).toString("hex").toUpperCase()}`,
                userId: user.id,
                restaurant: {
                    id: validation.restaurant.id,
                    name: domain.sanitizeText(validation.restaurant.name, 80)
                },
                items: validation.details.items,
                subtotal: validation.details.subtotal,
                deliveryFee: validation.details.deliveryFee,
                total: validation.details.total,
                status: "PLACED",
                estimatedDeliveryMinutes: validation.eta,
                confirmationId: confirmation_id,
                placed_at: placedAt,
                createdAt: placedAt,
                updatedAt: placedAt
            };

            const placed = await db.placeOrderAtomic({
                confirmationId: confirmation_id,
                userId: user.id,
                nowMs: currentTime.getTime(),
                cartSnapshot: validation.cartSnapshot,
                expectedTotal: validation.details.total,
                order
            });

            if (!placed.ok) {
                return toolErr(placed.code, placed.message);
            }

            return toolOk({
                ok: true,
                order_id: placed.order.id,
                status: domain.deriveOrderStatus(placed.order, currentTime.getTime()),
                restaurant_id: placed.order.restaurant.id,
                restaurant_name: placed.order.restaurant.name,
                items: placed.order.items.map(toPublicCartItem),
                subtotal: placed.order.subtotal,
                delivery_fee: placed.order.deliveryFee,
                total: placed.order.total,
                eta: placed.order.estimatedDeliveryMinutes,
                placed_at: placed.order.placed_at
            });
        }
    );

    // 7. track_order
    server.registerTool(
        "track_order",
        {
            title: "Track Order",
            description: "Track an order belonging to the authenticated user by order_id.",
            inputSchema: z.object({
                order_id: z.string().min(1).describe("Order ID, e.g. TWG-XXXXXXXXXX")
            }),
            outputSchema: z.object({
                ok: z.literal(true),
                order_id: z.string(),
                status: z.string(),
                can_cancel: z.boolean(),
                restaurant_name: z.string(),
                items: z.array(CartItemOutSchema),
                total: z.number(),
                eta: z.number(),
                placed_at: z.string(),
                updated_at: z.string()
            })
        },
        async ({ order_id }) => {
            const order = await db.getOrderByIdForUser(order_id, user.id);
            if (!order) {
                return toolErr("ORDER_NOT_FOUND", `Order ${order_id} was not found.`);
            }
            const status = domain.deriveOrderStatus(order, now().getTime());
            return toolOk({
                ok: true,
                order_id: order.id,
                status,
                can_cancel: domain.canCancelOrder(status),
                restaurant_name: domain.sanitizeText(order.restaurant?.name || "", 80),
                items: (order.items || []).map(toPublicCartItem),
                total: Number(order.total),
                eta: Number(order.estimatedDeliveryMinutes),
                placed_at: order.placed_at,
                updated_at: order.updatedAt
            });
        }
    );

    // 8. cancel_order
    server.registerTool(
        "cancel_order",
        {
            title: "Cancel Order",
            description:
                "Cancel an order belonging to the authenticated user. Only allowed while status is PLACED or ACCEPTED.",
            inputSchema: z.object({
                order_id: z.string().min(1).describe("Order ID to cancel")
            }),
            outputSchema: z.object({
                ok: z.literal(true),
                order_id: z.string(),
                status: z.literal("CANCELLED"),
                message: z.string()
            })
        },
        async ({ order_id }) => {
            const order = await db.getOrderByIdForUser(order_id, user.id);
            if (!order) {
                return toolErr("ORDER_NOT_FOUND", `Order ${order_id} was not found.`);
            }

            const currentTime = now();
            const status = domain.deriveOrderStatus(order, currentTime.getTime());
            if (!domain.canCancelOrder(status)) {
                return toolErr(
                    "CANNOT_CANCEL",
                    `Order ${order_id} cannot be cancelled in status ${status}. Cancellation is only allowed in PLACED or ACCEPTED.`
                );
            }

            await db.cancelOrderForUser(order_id, user.id, currentTime.toISOString());
            return toolOk({
                ok: true,
                order_id,
                status: "CANCELLED",
                message: `Order ${order_id} has been cancelled.`
            });
        }
    );

    return server;
}

function mountMcpEndpoint({ app, db, verifyBearer, loadCatalogMaps, now }) {
    const mcpHandler = createMcpHandler(
        ctx => {
            const user = ctx.authInfo?.extra?.user;
            if (!user) {
                throw new Error("Unauthenticated MCP request context");
            }
            return buildMcpServerForUser({ user, db, loadCatalogMaps, now });
        },
        {
            legacy: "stateless",
            onerror: err => console.error("MCP Handler onerror:", err)
        }
    );

    app.all("/mcp", async (req, res) => {
        // Strictly reject query-string tokens; require Authorization: Bearer <jwt>.
        const authResult = verifyBearer(req.headers.authorization);
        if (!authResult.ok) {
            return res.status(401).json({
                jsonrpc: "2.0",
                error: { code: -32001, message: authResult.message || "Unauthorized" },
                id: null
            });
        }

        const user = await db.getUserById(authResult.userId);
        if (!user) {
            return res.status(401).json({
                jsonrpc: "2.0",
                error: { code: -32001, message: "User account not found" },
                id: null
            });
        }

        try {
            const parsedBody = req.method === "POST" ? req.body : undefined;
            const webReq = await toWebRequest(req, parsedBody);
            const webRes = await mcpHandler.fetch(webReq, {
                authInfo: {
                    token: req.headers.authorization.slice(7).trim(),
                    clientId: "twiggy-mcp-client",
                    scopes: [],
                    extra: { user }
                },
                parsedBody
            });

            res.status(webRes.status);
            webRes.headers.forEach((value, key) => {
                if (key.toLowerCase() !== "transfer-encoding") {
                    res.setHeader(key, value);
                }
            });

            if (!webRes.body) {
                return res.end();
            }

            const reader = webRes.body.getReader();
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                res.write(Buffer.from(value));
            }
            res.end();
        } catch (err) {
            console.error("MCP Request Error:", err.message);
            if (!res.headersSent) {
                res.status(500).json({
                    jsonrpc: "2.0",
                    error: { code: -32603, message: "Internal MCP server error" },
                    id: null
                });
            } else {
                res.end();
            }
        }
    });

    return mcpHandler;
}

module.exports = {
    mountMcpEndpoint,
    buildMcpServerForUser
};
