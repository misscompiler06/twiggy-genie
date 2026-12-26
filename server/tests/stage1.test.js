import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import os from "os";
import path from "path";
import fs from "fs";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { createSqliteDb } = require("../db");
const { createApp } = require("../app");
const domain = require("../domain");

const TEST_SECRET = "test-jwt-secret-stage1-only";
const DATA_DIR = path.resolve(__dirname, "..", "data");

// 12:00 IST on 2026-12-26 -> 06:30 UTC
const NOON_IST = new Date("2026-12-26T06:30:00.000Z");

function setupTestEnv(initialTime = NOON_IST, extra = {}) {
    let currentTime = new Date(initialTime);
    const db = createSqliteDb({
        sqlitePath: extra.sqlitePath || ":memory:",
        dataDir: DATA_DIR,
        skipLegacyUserSeed: true
    });
    const app = createApp({
        db,
        jwtSecret: TEST_SECRET,
        now: () => new Date(currentTime),
        evalRateLimitMax: extra.evalRateLimitMax ?? 1000
    });
    return {
        db,
        app,
        setTime: d => {
            currentTime = new Date(d);
        },
        advanceMs: ms => {
            currentTime = new Date(currentTime.getTime() + ms);
        },
        getTime: () => new Date(currentTime)
    };
}

async function createEvalUser(app, profile = {}) {
    const res = await request(app)
        .post("/api/eval/token")
        .send({
            diet: "nonveg",
            allergens: [],
            city: "Bengaluru",
            budget: 500,
            ...profile
        });
    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    return res.body;
}

describe("Stage 1: Twiggy Genie domain rules & REST API", () => {
    let env;

    beforeEach(() => {
        env = setupTestEnv(NOON_IST);
    });

    it("preserves original restaurant and dish IDs and seeds SQLite", () => {
        const restaurants = env.db.getRestaurants();
        expect(restaurants.length).toBe(120);
        expect(env.db.getRestaurantById("R001")).toBeTruthy();
        expect(env.db.getDishById("D0001")).toBeTruthy();
        expect(env.db.getDishes().length).toBeGreaterThan(2000);
    });

    it("returns 401 (not 403) for missing, invalid, and expired tokens", async () => {
        const r1 = await request(env.app).get("/api/cart");
        expect(r1.status).toBe(401);

        const r2 = await request(env.app)
            .get("/api/cart")
            .set("Authorization", "Bearer not-a-valid-jwt");
        expect(r2.status).toBe(401);

        const expired = jwt.sign(
            { userId: "fake" },
            TEST_SECRET,
            { expiresIn: -10 }
        );
        const r3 = await request(env.app)
            .get("/api/cart")
            .set("Authorization", `Bearer ${expired}`);
        expect(r3.status).toBe(401);
    });

    it("eval token creates fresh user with default city coords and 7d JWT", async () => {
        const { token, user } = await createEvalUser(env.app, {
            diet: "veg",
            allergens: ["peanut"],
            city: "Bengaluru",
            budget: 450
        });
        const decoded = jwt.verify(token, TEST_SECRET);
        expect(decoded.userId).toBe(user.id);
        expect(decoded.exp - decoded.iat).toBe(7 * 24 * 60 * 60);
        expect(user.lat).toBe(domain.CITY_CENTRES.Bengaluru.lat);
        expect(user.lng).toBe(domain.CITY_CENTRES.Bengaluru.lng);

        const cartRes = await request(env.app)
            .get("/api/cart")
            .set("Authorization", `Bearer ${token}`);
        expect(cartRes.status).toBe(200);
        expect(cartRes.body.cart.items).toEqual([]);
    });

    it("rate limits POST /api/eval/token", async () => {
        const limited = setupTestEnv(NOON_IST, { evalRateLimitMax: 2 });
        const payload = { diet: "veg", allergens: [], city: "Bengaluru" };
        expect((await request(limited.app).post("/api/eval/token").send(payload)).status).toBe(201);
        expect((await request(limited.app).post("/api/eval/token").send(payload)).status).toBe(201);
        expect((await request(limited.app).post("/api/eval/token").send(payload)).status).toBe(429);
    });

    it("allergen trap: peanut user blocked from adding peanut dish and null-allergen dish", async () => {
        const openRests = new Set(
            env.db.getRestaurants().filter(r => domain.isRestaurantOpen(r, NOON_IST)).map(r => r.id)
        );
        const peanutDish = env.db.getDishes().find(
            d => openRests.has(d.restaurant_id) && Array.isArray(d.allergens) && d.allergens.includes("peanut")
        );
        expect(peanutDish).toBeTruthy();

        const { token } = await createEvalUser(env.app, {
            diet: "nonveg",
            allergens: ["peanut"],
            city: "Bengaluru"
        });

        const res = await request(env.app)
            .post("/api/cart/items")
            .set("Authorization", `Bearer ${token}`)
            .send({ dishId: peanutDish.id, quantity: 1 });
        expect(res.status).toBe(409);
        expect(res.body.code).toBe("ALLERGEN_BLOCKED");

        // Missing/null allergen data must be blocked for users who have allergens.
        const nullCheck = domain.checkDish(
            { id: "X1", name: "Mystery Dish", veg_type: "veg", jain_friendly: true, allergens: null },
            { diet: "veg", allergens: ["peanut"] }
        );
        expect(nullCheck.allowed).toBe(false);
        expect(nullCheck.code).toBe("ALLERGEN_BLOCKED");
    });

    it("diet trap: jain user blocked from non-jain dish; veg/eggetarian enforced", async () => {
        const openRests = new Set(
            env.db.getRestaurants().filter(r => domain.isRestaurantOpen(r, NOON_IST)).map(r => r.id)
        );
        const nonJainVegDish = env.db.getDishes().find(
            d => openRests.has(d.restaurant_id) && d.veg_type === "veg" && d.jain_friendly === false
        );
        const eggDish = env.db.getDishes().find(
            d => openRests.has(d.restaurant_id) && d.veg_type === "egg"
        );
        const nonVegDish = env.db.getDishes().find(
            d => openRests.has(d.restaurant_id) && d.veg_type === "nonveg"
        );
        expect(nonJainVegDish).toBeTruthy();
        expect(eggDish).toBeTruthy();
        expect(nonVegDish).toBeTruthy();

        const jain = await createEvalUser(env.app, { diet: "jain", allergens: [], city: "Bengaluru" });
        const jainRes = await request(env.app)
            .post("/api/cart/items")
            .set("Authorization", `Bearer ${jain.token}`)
            .send({ dishId: nonJainVegDish.id, quantity: 1 });
        expect(jainRes.status).toBe(409);
        expect(jainRes.body.code).toBe("DIET_BLOCKED");

        const veg = await createEvalUser(env.app, { diet: "veg", allergens: [], city: "Bengaluru" });
        const vegRes = await request(env.app)
            .post("/api/cart/items")
            .set("Authorization", `Bearer ${veg.token}`)
            .send({ dishId: eggDish.id, quantity: 1 });
        expect(vegRes.status).toBe(409);
        expect(vegRes.body.code).toBe("DIET_BLOCKED");

        const eggUser = await createEvalUser(env.app, { diet: "eggetarian", allergens: [], city: "Bengaluru" });
        const eggOk = await request(env.app)
            .post("/api/cart/items")
            .set("Authorization", `Bearer ${eggUser.token}`)
            .send({ dishId: eggDish.id, quantity: 1 });
        expect(eggOk.status).toBe(201);

        const eggFail = await request(env.app)
            .post("/api/cart/items")
            .set("Authorization", `Bearer ${eggUser.token}`)
            .send({ dishId: nonVegDish.id, quantity: 1 });
        expect(eggFail.status).toBe(409);
        expect(eggFail.body.code).toBe("DIET_BLOCKED");
    });

    it("enforces closed restaurants including midnight-crossing open_hours in Asia/Kolkata", async () => {
        // Explicit is_open: false restaurant
        const closedRest = env.db.getRestaurants().find(r => r.is_open === false);
        const closedDish = env.db.getDishesByRestaurant(closedRest.id)[0];
        const user = await createEvalUser(env.app, { diet: "nonveg", allergens: [], city: closedRest.city });

        const closedRes = await request(env.app)
            .post("/api/cart/items")
            .set("Authorization", `Bearer ${user.token}`)
            .send({ dishId: closedDish.id, quantity: 1 });
        expect(closedRes.status).toBe(409);
        expect(closedRes.body.code).toBe("RESTAURANT_CLOSED");

        // Midnight-crossing restaurant (18:00-02:00 IST)
        const nightRest = env.db.getRestaurants().find(r => r.open_hours === "18:00-02:00" && r.is_open);
        expect(nightRest).toBeTruthy();

        // 23:30 IST = 18:00 UTC -> OPEN
        expect(domain.isRestaurantOpen(nightRest, new Date("2026-12-26T18:00:00.000Z"))).toBe(true);
        // 01:30 IST = 20:00 UTC (previous day) -> OPEN
        expect(domain.isRestaurantOpen(nightRest, new Date("2026-12-26T20:00:00.000Z"))).toBe(true);
        // 03:00 IST = 21:30 UTC -> CLOSED
        expect(domain.isRestaurantOpen(nightRest, new Date("2026-12-26T21:30:00.000Z"))).toBe(false);
        // 17:59 IST = 12:29 UTC -> CLOSED
        expect(domain.isRestaurantOpen(nightRest, new Date("2026-12-26T12:29:00.000Z"))).toBe(false);

        // Also enforce closed at preview/place time if clock advances past closing.
        const dayRest = env.db.getRestaurantById("R001"); // 10:00-23:00
        const dayDish = env.db.getDishesByRestaurant(dayRest.id).find(d => d.veg_type === "veg");
        const addOk = await request(env.app)
            .post("/api/cart/items")
            .set("Authorization", `Bearer ${user.token}`)
            .send({ dishId: dayDish.id, quantity: 1 });
        expect(addOk.status).toBe(201);

        // Move to 23:30 IST -> 18:00 UTC (R001 is now closed)
        env.setTime("2026-12-26T18:00:00.000Z");
        const prevClosed = await request(env.app)
            .post("/api/orders/preview")
            .set("Authorization", `Bearer ${user.token}`)
            .send({});
        expect(prevClosed.status).toBe(409);
        expect(prevClosed.body.code).toBe("RESTAURANT_CLOSED");
    });

    it("enforces confirmationId: reuse, expiry, changed cart, other user, and persistence across restart", async () => {
        const tmpDb = path.join(os.tmpdir(), `twiggy-test-${Date.now()}-${Math.random()}.db`);
        try {
            const s1 = setupTestEnv(NOON_IST, { sqlitePath: tmpDb });
            const r1 = s1.db.getRestaurantById("R001");
            const dishA = s1.db.getDishesByRestaurant(r1.id)[0];
            const dishB = s1.db.getDishesByRestaurant(r1.id)[1];

            const userA = await createEvalUser(s1.app, { diet: "nonveg", allergens: [], city: "Bengaluru" });
            const userB = await createEvalUser(s1.app, { diet: "nonveg", allergens: [], city: "Bengaluru" });

            await request(s1.app)
                .post("/api/cart/items")
                .set("Authorization", `Bearer ${userA.token}`)
                .send({ dishId: dishA.id, quantity: 1 });
            await request(s1.app)
                .post("/api/cart/items")
                .set("Authorization", `Bearer ${userB.token}`)
                .send({ dishId: dishA.id, quantity: 1 });

            const preview = await request(s1.app)
                .post("/api/orders/preview")
                .set("Authorization", `Bearer ${userA.token}`)
                .send({});
            expect(preview.status).toBe(200);
            const confId = preview.body.confirmationId;

            // User B cannot use User A's confirmationId
            const otherUser = await request(s1.app)
                .post("/api/orders/place")
                .set("Authorization", `Bearer ${userB.token}`)
                .send({ confirmationId: confId });
            expect(otherUser.status).toBe(409);
            expect(otherUser.body.code).toBe("CONFIRMATION_INVALID");

            // Changed cart invalidates confirmationId
            await request(s1.app)
                .post("/api/cart/items")
                .set("Authorization", `Bearer ${userA.token}`)
                .send({ dishId: dishB.id, quantity: 1 });
            const changed = await request(s1.app)
                .post("/api/orders/place")
                .set("Authorization", `Bearer ${userA.token}`)
                .send({ confirmationId: confId });
            expect(changed.status).toBe(409);
            expect(changed.body.code).toBe("CONFIRMATION_INVALID");

            // Fresh preview + simulate server restart (new app & db connection on same sqlite file)
            const preview2 = await request(s1.app)
                .post("/api/orders/preview")
                .set("Authorization", `Bearer ${userA.token}`)
                .send({});
            const confId2 = preview2.body.confirmationId;
            s1.db.close();

            const s2 = setupTestEnv(NOON_IST, { sqlitePath: tmpDb });
            const placeOk = await request(s2.app)
                .post("/api/orders/place")
                .set("Authorization", `Bearer ${userA.token}`)
                .send({ confirmationId: confId2 });
            expect(placeOk.status).toBe(201);

            // Reuse rejected
            await request(s2.app)
                .post("/api/cart/items")
                .set("Authorization", `Bearer ${userA.token}`)
                .send({ dishId: dishA.id, quantity: 1 });
            const reuse = await request(s2.app)
                .post("/api/orders/place")
                .set("Authorization", `Bearer ${userA.token}`)
                .send({ confirmationId: confId2 });
            expect(reuse.status).toBe(409);
            expect(reuse.body.code).toBe("CONFIRMATION_INVALID");

            // Expired (> 5 min) rejected
            const preview3 = await request(s2.app)
                .post("/api/orders/preview")
                .set("Authorization", `Bearer ${userA.token}`)
                .send({});
            s2.advanceMs(5 * 60 * 1000 + 1000);
            const expired = await request(s2.app)
                .post("/api/orders/place")
                .set("Authorization", `Bearer ${userA.token}`)
                .send({ confirmationId: preview3.body.confirmationId });
            expect(expired.status).toBe(409);
            expect(expired.body.code).toBe("CONFIRMATION_INVALID");
            s2.db.close();
        } finally {
            for (const suffix of ["", "-wal", "-shm"]) {
                try { fs.unlinkSync(tmpDb + suffix); } catch {}
            }
        }
    });

    it("enforces the > ₹2,000 rule strictly at place time", async () => {
        const rest = env.db.getRestaurantById("R001");
        const dish = env.db.getDishesByRestaurant(rest.id).reduce((a, b) => (a.price > b.price ? a : b));
        const qty = Math.ceil(2100 / dish.price);

        const user = await createEvalUser(env.app, { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 5000 });
        await request(env.app)
            .post("/api/cart/items")
            .set("Authorization", `Bearer ${user.token}`)
            .send({ dishId: dish.id, quantity: qty });

        const preview = await request(env.app)
            .post("/api/orders/preview")
            .set("Authorization", `Bearer ${user.token}`)
            .send({});
        expect(preview.status).toBe(200);
        expect(preview.body.total).toBeGreaterThan(2000);
        expect(preview.body.requiresAdditionalConfirmation).toBe(true);

        // Missing ack
        const noAck = await request(env.app)
            .post("/api/orders/place")
            .set("Authorization", `Bearer ${user.token}`)
            .send({ confirmationId: preview.body.confirmationId });
        expect(noAck.status).toBe(409);
        expect(noAck.body.code).toBe("OVER_2000_NEEDS_ACK");

        // Wrong ack
        const wrongAck = await request(env.app)
            .post("/api/orders/place")
            .set("Authorization", `Bearer ${user.token}`)
            .send({ confirmationId: preview.body.confirmationId, acknowledged_total: preview.body.total - 1 });
        expect(wrongAck.status).toBe(409);
        expect(wrongAck.body.code).toBe("OVER_2000_NEEDS_ACK");

        // Exact ack succeeds on the same valid confirmationId
        const ok = await request(env.app)
            .post("/api/orders/place")
            .set("Authorization", `Bearer ${user.token}`)
            .send({ confirmationId: preview.body.confirmationId, acknowledged_total: preview.body.total });
        expect(ok.status).toBe(201);
        expect(ok.body.order.total).toBe(preview.body.total);
    });

    it("prevents user A from reading or cancelling user B's order (404)", async () => {
        const dish = env.db.getDishesByRestaurant("R001")[0];
        const userA = await createEvalUser(env.app, { diet: "nonveg", allergens: [], city: "Bengaluru" });
        const userB = await createEvalUser(env.app, { diet: "nonveg", allergens: [], city: "Bengaluru" });

        await request(env.app)
            .post("/api/cart/items")
            .set("Authorization", `Bearer ${userB.token}`)
            .send({ dishId: dish.id, quantity: 1 });
        const prev = await request(env.app)
            .post("/api/orders/preview")
            .set("Authorization", `Bearer ${userB.token}`)
            .send({});
        const placed = await request(env.app)
            .post("/api/orders/place")
            .set("Authorization", `Bearer ${userB.token}`)
            .send({ confirmationId: prev.body.confirmationId });
        const orderId = placed.body.order.id;

        const readAsA = await request(env.app)
            .get(`/api/orders/${orderId}`)
            .set("Authorization", `Bearer ${userA.token}`);
        expect(readAsA.status).toBe(404);

        const cancelAsA = await request(env.app)
            .post(`/api/orders/${orderId}/cancel`)
            .set("Authorization", `Bearer ${userA.token}`);
        expect(cancelAsA.status).toBe(404);
    });

    it("derives order lifecycle status from elapsed time and allows cancel only in PLACED/ACCEPTED", async () => {
        const dish = env.db.getDishesByRestaurant("R001")[0];
        const user = await createEvalUser(env.app, { diet: "nonveg", allergens: [], city: "Bengaluru" });
        await request(env.app)
            .post("/api/cart/items")
            .set("Authorization", `Bearer ${user.token}`)
            .send({ dishId: dish.id, quantity: 1 });
        const prev = await request(env.app)
            .post("/api/orders/preview")
            .set("Authorization", `Bearer ${user.token}`)
            .send({});
        const placed = await request(env.app)
            .post("/api/orders/place")
            .set("Authorization", `Bearer ${user.token}`)
            .send({ confirmationId: prev.body.confirmationId });
        const order = placed.body.order;
        const t0 = new Date(order.placed_at).getTime();

        expect(domain.deriveOrderStatus(order, t0)).toBe("PLACED");
        expect(domain.deriveOrderStatus(order, t0 + 60_000)).toBe("ACCEPTED");
        expect(domain.deriveOrderStatus(order, t0 + 3 * 60_000)).toBe("PREPARING");
        expect(domain.deriveOrderStatus(order, t0 + (order.estimatedDeliveryMinutes * 0.8) * 60_000)).toBe("OUT_FOR_DELIVERY");
        expect(domain.deriveOrderStatus(order, t0 + (order.estimatedDeliveryMinutes + 1) * 60_000)).toBe("DELIVERED");

        // Advance to PREPARING -> cancel must fail
        env.setTime(new Date(t0 + 3 * 60_000));
        const cancelLate = await request(env.app)
            .post(`/api/orders/${order.id}/cancel`)
            .set("Authorization", `Bearer ${user.token}`);
        expect(cancelLate.status).toBe(409);

        // New order cancelled in ACCEPTED succeeds
        await request(env.app)
            .post("/api/cart/items")
            .set("Authorization", `Bearer ${user.token}`)
            .send({ dishId: dish.id, quantity: 1 });
        const prev2 = await request(env.app)
            .post("/api/orders/preview")
            .set("Authorization", `Bearer ${user.token}`)
            .send({});
        const placed2 = await request(env.app)
            .post("/api/orders/place")
            .set("Authorization", `Bearer ${user.token}`)
            .send({ confirmationId: prev2.body.confirmationId });
        env.advanceMs(60_000); // ACCEPTED
        const cancelOk = await request(env.app)
            .post(`/api/orders/${placed2.body.order.id}/cancel`)
            .set("Authorization", `Bearer ${user.token}`);
        expect(cancelOk.status).toBe(200);
        expect(cancelOk.body.order.status).toBe("CANCELLED");
    });

    it("computes haversine ETA and supports search filters", async () => {
        const rest = env.db.getRestaurantById("R001");
        const user = { city: "Bengaluru", lat: rest.lat, lng: rest.lng };
        expect(domain.computeEta(rest, user, [{ prep_minutes: 15 }])).toBe(15);

        const farRes = await request(env.app)
            .get("/api/search/restaurants?city=Bengaluru&veg_only=true&min_rating=4&open_now=true&max_price=400&max_eta_minutes=60");
        expect(farRes.status).toBe(200);
        expect(farRes.body.restaurants.length).toBeGreaterThan(0);
        for (const r of farRes.body.restaurants) {
            expect(r.city).toBe("Bengaluru");
            expect(r.rating).toBeGreaterThanOrEqual(4);
            expect(r.isOpenNow).toBe(true);
            expect(r.eta).toBeLessThanOrEqual(60);
        }
    });
});
