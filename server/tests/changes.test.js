import { describe, it, expect, beforeEach, afterEach } from "vitest";
import request from "supertest";
import path from "path";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { createSqliteDb } = require("../db");
const { createApp, deduplicateDishes } = require("../app");

const TEST_SECRET = "test-jwt-secret-changes";
const V1_DATA_DIR = path.resolve(__dirname, "..", "..", "1797832421911-twiggy_genie_v1", "twiggy_genie_v1");
const NOON_IST = new Date("2026-12-26T06:30:00.000Z");

describe("Change 1: Hide duplicate dishes from menus while keeping all IDs usable", () => {
    let db;
    let app;

    beforeEach(() => {
        db = createSqliteDb({
            sqlitePath: ":memory:",
            dataDir: V1_DATA_DIR,
            skipLegacyUserSeed: true
        });
        app = createApp({
            db,
            jwtSecret: TEST_SECRET,
            now: () => new Date(NOON_IST),
            evalRateLimitMax: 1000
        });
    });

    afterEach(() => {
        db.close();
    });

    it("deduplicates v1 dishes (3000 total, 882 hidden, 2118 shown) and removes repeated names per restaurant", async () => {
        const allDishes = db.getDishes();
        const stats = deduplicateDishes(allDishes);
        expect(stats.totalCount).toBe(3000);
        expect(stats.hiddenCount).toBe(882);
        expect(stats.shownCount).toBe(2118);

        const searchRes = await request(app).get("/api/search/dishes");
        expect(searchRes.status).toBe(200);
        expect(searchRes.body.total).toBe(2118);

        // Every restaurant's menu has no repeated (trim + lowercase) dish name.
        const restaurants = db.getRestaurants();
        for (const r of restaurants) {
            const menuRes = await request(app).get(`/api/restaurants/${r.id}/menu`);
            expect(menuRes.status).toBe(200);
            const names = menuRes.body.menu.map(d => String(d.name).trim().toLowerCase());
            expect(new Set(names).size).toBe(names.length);
        }
    });

    it("keeps hidden duplicate dish IDs usable in carts", async () => {
        const allDishes = db.getDishes();
        const stats = deduplicateDishes(allDishes);
        const visibleIds = new Set(stats.visible.map(d => d.id));
        const openIds = new Set(db.getRestaurants().filter(r => r.is_open).map(r => r.id));

        const hiddenDish = allDishes.find(
            d => !visibleIds.has(d.id) && openIds.has(d.restaurant_id)
        );
        expect(hiddenDish).toBeTruthy();

        const tokRes = await request(app).post("/api/eval/token").send({
            diet: "nonveg",
            allergens: [],
            city: "Bengaluru",
            budget: 1000
        });
        expect(tokRes.status).toBe(201);

        const addRes = await request(app)
            .post("/api/cart/items")
            .set("Authorization", `Bearer ${tokRes.body.token}`)
            .send({ dishId: hiddenDish.id, quantity: 1 });
        expect(addRes.status).toBe(201);
        expect(addRes.body.cart.items[0].dishId).toBe(hiddenDish.id);
    });
});

describe("Change 2: Auth signup & login behaviour", () => {
    let db;
    let app;

    beforeEach(() => {
        db = createSqliteDb({
            sqlitePath: ":memory:",
            dataDir: V1_DATA_DIR,
            skipLegacyUserSeed: true
        });
        app = createApp({
            db,
            jwtSecret: TEST_SECRET,
            now: () => new Date(NOON_IST),
            evalRateLimitMax: 1000
        });
    });

    afterEach(() => {
        db.close();
    });

    it("signup then login with exact creds succeeds, different case succeeds, wrong password fails", async () => {
        const email = "case.check@example.com";
        const password = "StrongPassword123!";

        const signupRes = await request(app).post("/api/auth/signup").send({
            name: "Case Check",
            email,
            password,
            city: "Bengaluru",
            diet: "veg",
            allergens: [],
            budget: 500
        });
        expect(signupRes.status).toBe(201);
        expect(signupRes.body.success).toBe(true);

        const loginSame = await request(app).post("/api/auth/login").send({ email, password });
        expect(loginSame.status).toBe(200);
        expect(loginSame.body.token).toBeTruthy();

        const loginCase = await request(app).post("/api/auth/login").send({
            email: "CASE.CHECK@Example.COM",
            password
        });
        expect(loginCase.status).toBe(200);
        expect(loginCase.body.token).toBeTruthy();

        const loginWrong = await request(app).post("/api/auth/login").send({
            email,
            password: "WrongPassword999!"
        });
        expect(loginWrong.status).toBe(401);
        expect(loginWrong.body.message).toBe("Invalid email or password");
    });
});

describe("Multi-restaurant ₹33 fee, new-user free soft drink & New Year coupons", () => {
    let db;
    let app;

    beforeEach(() => {
        db = createSqliteDb({
            sqlitePath: ":memory:",
            dataDir: V1_DATA_DIR,
            skipLegacyUserSeed: true
        });
        app = createApp({
            db,
            jwtSecret: TEST_SECRET,
            now: () => new Date(NOON_IST),
            evalRateLimitMax: 1000
        });
    });

    afterEach(() => {
        db.close();
    });

    it("charges +₹33 extra for a second restaurant, gives new user free soft drink, and unlocks New Year coupons after first order", async () => {
        const tokRes = await request(app).post("/api/eval/token").send({
            diet: "nonveg",
            allergens: [],
            city: "Bengaluru",
            budget: 2000
        });
        const token = tokRes.body.token;

        const openRests = db.getRestaurants().filter(r => r.is_open);
        const r1 = openRests[0];
        const r2 = openRests[1];
        const d1 = db.getDishesByRestaurant(r1.id)[0];
        const d2 = db.getDishesByRestaurant(r2.id)[0];

        // 1. Add from R1 -> ₹30 delivery, ₹0 extra, new-user free soft drink
        const add1 = await request(app)
            .post("/api/cart/items")
            .set("Authorization", `Bearer ${token}`)
            .send({ dishId: d1.id, quantity: 1 });
        expect(add1.status).toBe(201);
        expect(add1.body.cart.extraRestaurantFee).toBe(0);
        expect(add1.body.cart.isNewUser).toBe(true);
        expect(add1.body.cart.freeItems.length).toBe(1);
        expect(add1.body.cart.freeItems[0].price).toBe(0);

        // 2. Add from R2 -> +₹33 extra restaurant fee
        const add2 = await request(app)
            .post("/api/cart/items")
            .set("Authorization", `Bearer ${token}`)
            .send({ dishId: d2.id, quantity: 1 });
        expect(add2.status).toBe(201);
        expect(add2.body.cart.restaurantCount).toBe(2);
        expect(add2.body.cart.extraRestaurantFee).toBe(33);
        expect(add2.body.cart.total).toBe(d1.price + d2.price + 30 + 33);

        // 3. Preview & place first order -> unlocks New Year coupons
        const prev1 = await request(app)
            .post("/api/orders/preview")
            .set("Authorization", `Bearer ${token}`)
            .send({});
        expect(prev1.status).toBe(200);
        expect(prev1.body.extraRestaurantFee).toBe(33);
        expect(prev1.body.freeItems.length).toBe(1);

        const place1 = await request(app)
            .post("/api/orders/place")
            .set("Authorization", `Bearer ${token}`)
            .send({
                confirmationId: prev1.body.confirmationId,
                ...(prev1.body.total > 2000 ? { acknowledged_total: prev1.body.total } : {})
            });
        expect(place1.status).toBe(201);
        expect(place1.body.newlyUnlockedCoupons.map(c => c.code)).toEqual(["NEWYEAR50", "NYFEAST100"]);

        // 4. Subsequent order has isNewUser=false and unlockedCoupons populated
        const cartAfter = await request(app)
            .get("/api/cart")
            .set("Authorization", `Bearer ${token}`);
        expect(cartAfter.body.cart.isNewUser).toBe(false);
        expect(cartAfter.body.cart.unlockedCoupons.map(c => c.code)).toEqual(["NEWYEAR50", "NYFEAST100"]);
    });
});
