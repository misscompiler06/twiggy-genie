"use strict";

const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const { getDefaultCoords } = require("./domain");

function safeReadJson(filePath, fallback) {
    try {
        if (!fs.existsSync(filePath)) return fallback;
        return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
    } catch {
        return fallback;
    }
}

function mapRestaurantRow(row) {
    if (!row) return null;
    return {
        id: row.id,
        name: row.name,
        city: row.city,
        cuisine: row.cuisine,
        description: row.description,
        lat: Number(row.lat),
        lng: Number(row.lng),
        rating: Number(row.rating),
        open_hours: row.open_hours,
        is_open: Boolean(row.is_open),
        price_band: Number(row.price_band)
    };
}

function mapDishRow(row) {
    if (!row) return null;
    let allergens = null;
    if (row.allergens !== null && row.allergens !== undefined) {
        try {
            const parsed = JSON.parse(row.allergens);
            allergens = Array.isArray(parsed) ? parsed : null;
        } catch {
            allergens = null;
        }
    }
    return {
        id: row.id,
        restaurant_id: row.restaurant_id,
        name: row.name,
        veg_type: row.veg_type,
        jain_friendly: Boolean(row.jain_friendly),
        spice_level: Number(row.spice_level),
        allergens,
        price: Number(row.price),
        prep_minutes: Number(row.prep_minutes),
        rating: Number(row.rating),
        image: row.image || null
    };
}

function mapUserRow(row) {
    if (!row) return null;
    let allergens = [];
    try {
        const parsed = JSON.parse(row.allergens || "[]");
        allergens = Array.isArray(parsed) ? parsed : [];
    } catch {
        allergens = [];
    }
    const defaults = getDefaultCoords(row.city);
    return {
        id: row.id,
        name: row.name,
        email: row.email,
        password: row.password,
        city: row.city,
        diet: row.diet,
        allergens,
        budget: Number(row.budget),
        address: row.address || "",
        lat: row.lat !== null && row.lat !== undefined ? Number(row.lat) : defaults.lat,
        lng: row.lng !== null && row.lng !== undefined ? Number(row.lng) : defaults.lng,
        createdAt: row.created_at
    };
}

function mapOrderRow(row) {
    if (!row) return null;
    return {
        id: row.id,
        userId: row.user_id,
        restaurant: JSON.parse(row.restaurant_json),
        items: JSON.parse(row.items_json),
        subtotal: Number(row.subtotal),
        deliveryFee: Number(row.delivery_fee),
        total: Number(row.total),
        status: row.status,
        estimatedDeliveryMinutes: Number(row.estimated_delivery_minutes),
        confirmationId: row.confirmation_id,
        placed_at: row.placed_at,
        createdAt: row.placed_at,
        updatedAt: row.updated_at
    };
}

function createSqliteDb(options = {}) {
    const dbPath =
        options.sqlitePath ||
        process.env.SQLITE_PATH ||
        path.join(__dirname, "data", "twiggy.db");

    if (dbPath !== ":memory:") {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }

    const db = new Database(dbPath);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");

    db.exec(`
        CREATE TABLE IF NOT EXISTS restaurants (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            city TEXT NOT NULL,
            cuisine TEXT NOT NULL,
            description TEXT DEFAULT '',
            lat REAL NOT NULL,
            lng REAL NOT NULL,
            rating REAL DEFAULT 0,
            open_hours TEXT DEFAULT '10:00-23:00',
            is_open INTEGER NOT NULL DEFAULT 1,
            price_band INTEGER DEFAULT 2
        );

        CREATE TABLE IF NOT EXISTS dishes (
            id TEXT PRIMARY KEY,
            restaurant_id TEXT NOT NULL,
            name TEXT NOT NULL,
            veg_type TEXT NOT NULL,
            jain_friendly INTEGER NOT NULL DEFAULT 0,
            spice_level INTEGER NOT NULL DEFAULT 1,
            allergens TEXT,
            price REAL NOT NULL,
            prep_minutes INTEGER NOT NULL DEFAULT 15,
            rating REAL DEFAULT 0,
            image TEXT,
            FOREIGN KEY (restaurant_id) REFERENCES restaurants(id)
        );

        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            password TEXT NOT NULL,
            city TEXT NOT NULL,
            diet TEXT NOT NULL,
            allergens TEXT NOT NULL DEFAULT '[]',
            budget REAL NOT NULL DEFAULT 500,
            address TEXT NOT NULL DEFAULT '',
            lat REAL,
            lng REAL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS carts (
            user_id TEXT PRIMARY KEY,
            items TEXT NOT NULL DEFAULT '[]',
            updated_at TEXT
        );

        CREATE TABLE IF NOT EXISTS confirmations (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            restaurant_id TEXT NOT NULL,
            cart_snapshot TEXT NOT NULL,
            total REAL NOT NULL,
            eta INTEGER NOT NULL,
            expires_at INTEGER NOT NULL,
            used INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS orders (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            restaurant_json TEXT NOT NULL,
            items_json TEXT NOT NULL,
            subtotal REAL NOT NULL,
            delivery_fee REAL NOT NULL,
            total REAL NOT NULL,
            status TEXT NOT NULL,
            estimated_delivery_minutes INTEGER NOT NULL,
            confirmation_id TEXT,
            placed_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id);
        CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
        CREATE INDEX IF NOT EXISTS idx_confirmations_user ON confirmations(user_id);
    `);

    const dataDir = options.dataDir || path.join(__dirname, "data");
    const usersDir = options.usersDir || path.join(__dirname, "users");

    function seed() {
        const restCount = db.prepare("SELECT COUNT(*) AS c FROM restaurants").get().c;
        if (restCount === 0) {
            const seedRestaurants = safeReadJson(path.join(dataDir, "restaurants.json"), []);
            const insertRest = db.prepare(`
                INSERT OR IGNORE INTO restaurants
                (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `);
            const tx = db.transaction(rows => {
                for (const r of rows) {
                    insertRest.run(
                        r.id,
                        r.name,
                        r.city,
                        r.cuisine,
                        r.description || "",
                        Number(r.lat),
                        Number(r.lng),
                        Number(r.rating || 0),
                        r.open_hours || "10:00-23:00",
                        r.is_open ? 1 : 0,
                        Number(r.price_band || 2)
                    );
                }
            });
            tx(seedRestaurants);
        }

        const dishCount = db.prepare("SELECT COUNT(*) AS c FROM dishes").get().c;
        if (dishCount === 0) {
            const seedDishes = safeReadJson(path.join(dataDir, "dishes.json"), []);
            const insertDish = db.prepare(`
                INSERT OR IGNORE INTO dishes
                (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating, image)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `);
            const tx = db.transaction(rows => {
                for (const d of rows) {
                    insertDish.run(
                        d.id,
                        d.restaurant_id,
                        d.name,
                        d.veg_type,
                        d.jain_friendly ? 1 : 0,
                        Number(d.spice_level ?? 1),
                        Array.isArray(d.allergens) ? JSON.stringify(d.allergens) : null,
                        Number(d.price),
                        Number(d.prep_minutes ?? 15),
                        Number(d.rating || 0),
                        d.image || null
                    );
                }
            });
            tx(seedDishes);
        }

        if (options.skipLegacyUserSeed !== true) {
            const userCount = db.prepare("SELECT COUNT(*) AS c FROM users").get().c;
            if (userCount === 0) {
                const legacyUsers = safeReadJson(path.join(usersDir, "users.json"), []);
                const insertUser = db.prepare(`
                    INSERT OR IGNORE INTO users
                    (id, name, email, password, city, diet, allergens, budget, address, lat, lng, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `);
                const tx = db.transaction(rows => {
                    for (const u of rows) {
                        const defaults = getDefaultCoords(u.city);
                        insertUser.run(
                            u.id,
                            u.name,
                            String(u.email).toLowerCase(),
                            u.password,
                            u.city,
                            u.diet,
                            JSON.stringify(Array.isArray(u.allergens) ? u.allergens : []),
                            Number(u.budget || 500),
                            u.address || "",
                            Number.isFinite(Number(u.lat)) ? Number(u.lat) : defaults.lat,
                            Number.isFinite(Number(u.lng)) ? Number(u.lng) : defaults.lng,
                            u.createdAt || new Date().toISOString()
                        );
                    }
                });
                tx(legacyUsers);
            }

            const cartCount = db.prepare("SELECT COUNT(*) AS c FROM carts").get().c;
            if (cartCount === 0) {
                const legacyCarts = safeReadJson(path.join(dataDir, "carts.json"), {});
                const insertCart = db.prepare(
                    "INSERT OR IGNORE INTO carts (user_id, items, updated_at) VALUES (?, ?, ?)"
                );
                const tx = db.transaction(obj => {
                    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return;
                    for (const [userId, cart] of Object.entries(obj)) {
                        insertCart.run(
                            userId,
                            JSON.stringify(Array.isArray(cart?.items) ? cart.items : []),
                            cart?.updatedAt || null
                        );
                    }
                });
                tx(legacyCarts);
            }

            const orderCount = db.prepare("SELECT COUNT(*) AS c FROM orders").get().c;
            if (orderCount === 0) {
                const legacyOrders = safeReadJson(path.join(dataDir, "orders.json"), []);
                const insertOrder = db.prepare(`
                    INSERT OR IGNORE INTO orders
                    (id, user_id, restaurant_json, items_json, subtotal, delivery_fee, total, status, estimated_delivery_minutes, confirmation_id, placed_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `);
                const tx = db.transaction(rows => {
                    if (!Array.isArray(rows)) return;
                    for (const o of rows) {
                        insertOrder.run(
                            o.id,
                            o.userId,
                            JSON.stringify(o.restaurant || {}),
                            JSON.stringify(o.items || []),
                            Number(o.subtotal || 0),
                            Number(o.deliveryFee || 0),
                            Number(o.total || 0),
                            o.status || "PLACED",
                            Number(o.estimatedDeliveryMinutes || 30),
                            o.confirmationId || null,
                            o.placed_at || o.createdAt || new Date().toISOString(),
                            o.updatedAt || o.createdAt || new Date().toISOString()
                        );
                    }
                });
                tx(legacyOrders);
            }
        }
    }

    seed();

    const placeOrderTx = db.transaction(({ confirmationId, userId, nowMs, cartSnapshot, expectedTotal, order }) => {
        const conf = db
            .prepare("SELECT * FROM confirmations WHERE id = ?")
            .get(confirmationId);

        if (!conf) {
            return { ok: false, code: "CONFIRMATION_INVALID", message: "Confirmation ID not found. Create a new preview." };
        }
        if (conf.user_id !== userId) {
            return { ok: false, code: "CONFIRMATION_INVALID", message: "Confirmation ID does not belong to this user." };
        }
        if (conf.used === 1) {
            return { ok: false, code: "CONFIRMATION_INVALID", message: "Confirmation ID has already been used. Create a new preview." };
        }
        if (Number(conf.expires_at) < nowMs) {
            return { ok: false, code: "CONFIRMATION_INVALID", message: "Confirmation ID has expired. Create a new preview." };
        }
        if (conf.cart_snapshot !== cartSnapshot) {
            return { ok: false, code: "CONFIRMATION_INVALID", message: "Cart changed after preview. Create a new preview." };
        }
        if (Number(conf.total) !== Number(expectedTotal)) {
            return { ok: false, code: "CONFIRMATION_INVALID", message: "Order total changed after preview. Create a new preview." };
        }

        const markUsed = db
            .prepare("UPDATE confirmations SET used = 1 WHERE id = ? AND used = 0")
            .run(confirmationId);

        if (markUsed.changes !== 1) {
            return { ok: false, code: "CONFIRMATION_INVALID", message: "Confirmation ID was already used." };
        }

        db.prepare(`
            INSERT INTO orders
            (id, user_id, restaurant_json, items_json, subtotal, delivery_fee, total, status, estimated_delivery_minutes, confirmation_id, placed_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            order.id,
            userId,
            JSON.stringify(order.restaurant),
            JSON.stringify(order.items),
            Number(order.subtotal),
            Number(order.deliveryFee),
            Number(order.total),
            order.status,
            Number(order.estimatedDeliveryMinutes),
            confirmationId,
            order.placed_at,
            order.updatedAt
        );

        db.prepare(
            "INSERT OR REPLACE INTO carts (user_id, items, updated_at) VALUES (?, '[]', ?)"
        ).run(userId, order.placed_at);

        return { ok: true, order };
    });

    return {
        dialect: "sqlite",
        dbPath,
        raw: db,
        close: () => db.close(),

        getRestaurants: () =>
            db.prepare("SELECT * FROM restaurants ORDER BY id").all().map(mapRestaurantRow),

        getRestaurantById: id =>
            mapRestaurantRow(db.prepare("SELECT * FROM restaurants WHERE id = ?").get(id)),

        getDishes: () =>
            db.prepare("SELECT * FROM dishes ORDER BY id").all().map(mapDishRow),

        getDishesByRestaurant: restaurantId =>
            db.prepare("SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY id").all(restaurantId).map(mapDishRow),

        getDishById: id =>
            mapDishRow(db.prepare("SELECT * FROM dishes WHERE id = ?").get(id)),

        getUserCount: () =>
            db.prepare("SELECT COUNT(*) AS c FROM users").get().c,

        getUserById: id =>
            mapUserRow(db.prepare("SELECT * FROM users WHERE id = ?").get(id)),

        getUserByEmail: email =>
            mapUserRow(db.prepare("SELECT * FROM users WHERE email = ?").get(String(email).toLowerCase())),

        createUser: user => {
            const defaults = getDefaultCoords(user.city);
            const lat = Number.isFinite(Number(user.lat)) ? Number(user.lat) : defaults.lat;
            const lng = Number.isFinite(Number(user.lng)) ? Number(user.lng) : defaults.lng;
            db.prepare(`
                INSERT INTO users
                (id, name, email, password, city, diet, allergens, budget, address, lat, lng, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                user.id,
                user.name,
                String(user.email).toLowerCase(),
                user.password,
                user.city,
                user.diet,
                JSON.stringify(Array.isArray(user.allergens) ? user.allergens : []),
                Number(user.budget),
                user.address || "",
                lat,
                lng,
                user.createdAt
            );
            db.prepare(
                "INSERT OR IGNORE INTO carts (user_id, items, updated_at) VALUES (?, '[]', ?)"
            ).run(user.id, user.createdAt);
            return mapUserRow(db.prepare("SELECT * FROM users WHERE id = ?").get(user.id));
        },

        updateUser: user => {
            db.prepare(`
                UPDATE users
                SET city = ?, diet = ?, allergens = ?, budget = ?, address = ?, lat = ?, lng = ?
                WHERE id = ?
            `).run(
                user.city,
                user.diet,
                JSON.stringify(Array.isArray(user.allergens) ? user.allergens : []),
                Number(user.budget),
                user.address || "",
                Number(user.lat),
                Number(user.lng),
                user.id
            );
            return mapUserRow(db.prepare("SELECT * FROM users WHERE id = ?").get(user.id));
        },

        getCart: userId => {
            const row = db.prepare("SELECT * FROM carts WHERE user_id = ?").get(userId);
            if (!row) {
                return { userId, items: [], updatedAt: null };
            }
            return {
                userId: row.user_id,
                items: JSON.parse(row.items || "[]"),
                updatedAt: row.updated_at
            };
        },

        saveCart: (userId, items, updatedAt = new Date().toISOString()) => {
            db.prepare(
                "INSERT OR REPLACE INTO carts (user_id, items, updated_at) VALUES (?, ?, ?)"
            ).run(userId, JSON.stringify(items), updatedAt);
            return { userId, items, updatedAt };
        },

        createConfirmation: conf => {
            db.prepare(`
                INSERT INTO confirmations
                (id, user_id, restaurant_id, cart_snapshot, total, eta, expires_at, used, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
            `).run(
                conf.id,
                conf.userId,
                conf.restaurantId,
                conf.cartSnapshot,
                Number(conf.total),
                Number(conf.eta),
                Number(conf.expiresAt),
                conf.createdAt
            );
            return conf;
        },

        getConfirmationById: id => {
            const row = db.prepare("SELECT * FROM confirmations WHERE id = ?").get(id);
            if (!row) return null;
            return {
                id: row.id,
                userId: row.user_id,
                restaurantId: row.restaurant_id,
                cartSnapshot: row.cart_snapshot,
                total: Number(row.total),
                eta: Number(row.eta),
                expiresAt: Number(row.expires_at),
                used: Boolean(row.used),
                createdAt: row.created_at
            };
        },

        placeOrderAtomic: args => placeOrderTx(args),

        getOrdersByUser: userId =>
            db.prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY placed_at DESC").all(userId).map(mapOrderRow),

        getOrderByIdForUser: (orderId, userId) =>
            mapOrderRow(db.prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?").get(orderId, userId)),

        cancelOrderForUser: (orderId, userId, updatedAt = new Date().toISOString()) => {
            const info = db
                .prepare("UPDATE orders SET status = 'CANCELLED', updated_at = ? WHERE id = ? AND user_id = ?")
                .run(updatedAt, orderId, userId);
            if (info.changes !== 1) return null;
            return mapOrderRow(db.prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?").get(orderId, userId));
        }
    };
}

/**
 * Optional Postgres adapter when DATABASE_URL is set.
 * Same method contract as SQLite; methods return Promises so callers await them.
 */
async function createPostgresDb(databaseUrl, options = {}) {
    const { Pool } = require("pg");
    const pool = new Pool({ connectionString: databaseUrl });

    await pool.query(`
        CREATE TABLE IF NOT EXISTS restaurants (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            city TEXT NOT NULL,
            cuisine TEXT NOT NULL,
            description TEXT DEFAULT '',
            lat DOUBLE PRECISION NOT NULL,
            lng DOUBLE PRECISION NOT NULL,
            rating DOUBLE PRECISION DEFAULT 0,
            open_hours TEXT DEFAULT '10:00-23:00',
            is_open INTEGER NOT NULL DEFAULT 1,
            price_band INTEGER DEFAULT 2
        );
        CREATE TABLE IF NOT EXISTS dishes (
            id TEXT PRIMARY KEY,
            restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
            name TEXT NOT NULL,
            veg_type TEXT NOT NULL,
            jain_friendly INTEGER NOT NULL DEFAULT 0,
            spice_level INTEGER NOT NULL DEFAULT 1,
            allergens TEXT,
            price DOUBLE PRECISION NOT NULL,
            prep_minutes INTEGER NOT NULL DEFAULT 15,
            rating DOUBLE PRECISION DEFAULT 0,
            image TEXT
        );
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            password TEXT NOT NULL,
            city TEXT NOT NULL,
            diet TEXT NOT NULL,
            allergens TEXT NOT NULL DEFAULT '[]',
            budget DOUBLE PRECISION NOT NULL DEFAULT 500,
            address TEXT NOT NULL DEFAULT '',
            lat DOUBLE PRECISION,
            lng DOUBLE PRECISION,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS carts (
            user_id TEXT PRIMARY KEY,
            items TEXT NOT NULL DEFAULT '[]',
            updated_at TEXT
        );
        CREATE TABLE IF NOT EXISTS confirmations (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            restaurant_id TEXT NOT NULL,
            cart_snapshot TEXT NOT NULL,
            total DOUBLE PRECISION NOT NULL,
            eta INTEGER NOT NULL,
            expires_at BIGINT NOT NULL,
            used INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS orders (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            restaurant_json TEXT NOT NULL,
            items_json TEXT NOT NULL,
            subtotal DOUBLE PRECISION NOT NULL,
            delivery_fee DOUBLE PRECISION NOT NULL,
            total DOUBLE PRECISION NOT NULL,
            status TEXT NOT NULL,
            estimated_delivery_minutes INTEGER NOT NULL,
            confirmation_id TEXT,
            placed_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
    `);

    const dataDir = options.dataDir || path.join(__dirname, "data");
    const restCount = Number((await pool.query("SELECT COUNT(*) AS c FROM restaurants")).rows[0].c);
    if (restCount === 0) {
        const seedRestaurants = safeReadJson(path.join(dataDir, "restaurants.json"), []);
        for (const r of seedRestaurants) {
            await pool.query(
                `INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (id) DO NOTHING`,
                [r.id, r.name, r.city, r.cuisine, r.description || "", Number(r.lat), Number(r.lng), Number(r.rating || 0), r.open_hours || "10:00-23:00", r.is_open ? 1 : 0, Number(r.price_band || 2)]
            );
        }
    }
    const dishCount = Number((await pool.query("SELECT COUNT(*) AS c FROM dishes")).rows[0].c);
    if (dishCount === 0) {
        const seedDishes = safeReadJson(path.join(dataDir, "dishes.json"), []);
        for (const d of seedDishes) {
            await pool.query(
                `INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating, image)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (id) DO NOTHING`,
                [d.id, d.restaurant_id, d.name, d.veg_type, d.jain_friendly ? 1 : 0, Number(d.spice_level ?? 1), Array.isArray(d.allergens) ? JSON.stringify(d.allergens) : null, Number(d.price), Number(d.prep_minutes ?? 15), Number(d.rating || 0), d.image || null]
            );
        }
    }

    return {
        dialect: "postgres",
        raw: pool,
        close: () => pool.end(),

        getRestaurants: async () => (await pool.query("SELECT * FROM restaurants ORDER BY id")).rows.map(mapRestaurantRow),
        getRestaurantById: async id => mapRestaurantRow((await pool.query("SELECT * FROM restaurants WHERE id = $1", [id])).rows[0]),
        getDishes: async () => (await pool.query("SELECT * FROM dishes ORDER BY id")).rows.map(mapDishRow),
        getDishesByRestaurant: async rid => (await pool.query("SELECT * FROM dishes WHERE restaurant_id = $1 ORDER BY id", [rid])).rows.map(mapDishRow),
        getDishById: async id => mapDishRow((await pool.query("SELECT * FROM dishes WHERE id = $1", [id])).rows[0]),
        getUserCount: async () => Number((await pool.query("SELECT COUNT(*) AS c FROM users")).rows[0].c),
        getUserById: async id => mapUserRow((await pool.query("SELECT * FROM users WHERE id = $1", [id])).rows[0]),
        getUserByEmail: async email => mapUserRow((await pool.query("SELECT * FROM users WHERE email = $1", [String(email).toLowerCase()])).rows[0]),

        createUser: async user => {
            const defaults = getDefaultCoords(user.city);
            const lat = Number.isFinite(Number(user.lat)) ? Number(user.lat) : defaults.lat;
            const lng = Number.isFinite(Number(user.lng)) ? Number(user.lng) : defaults.lng;
            await pool.query(
                `INSERT INTO users (id, name, email, password, city, diet, allergens, budget, address, lat, lng, created_at)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
                [user.id, user.name, String(user.email).toLowerCase(), user.password, user.city, user.diet, JSON.stringify(user.allergens || []), Number(user.budget), user.address || "", lat, lng, user.createdAt]
            );
            await pool.query("INSERT INTO carts (user_id, items, updated_at) VALUES ($1,'[]',$2) ON CONFLICT DO NOTHING", [user.id, user.createdAt]);
            return mapUserRow((await pool.query("SELECT * FROM users WHERE id = $1", [user.id])).rows[0]);
        },

        updateUser: async user => {
            await pool.query(
                `UPDATE users SET city=$1, diet=$2, allergens=$3, budget=$4, address=$5, lat=$6, lng=$7 WHERE id=$8`,
                [user.city, user.diet, JSON.stringify(user.allergens || []), Number(user.budget), user.address || "", Number(user.lat), Number(user.lng), user.id]
            );
            return mapUserRow((await pool.query("SELECT * FROM users WHERE id = $1", [user.id])).rows[0]);
        },

        getCart: async userId => {
            const row = (await pool.query("SELECT * FROM carts WHERE user_id = $1", [userId])).rows[0];
            if (!row) return { userId, items: [], updatedAt: null };
            return { userId: row.user_id, items: JSON.parse(row.items || "[]"), updatedAt: row.updated_at };
        },

        saveCart: async (userId, items, updatedAt = new Date().toISOString()) => {
            await pool.query(
                `INSERT INTO carts (user_id, items, updated_at) VALUES ($1,$2,$3)
                 ON CONFLICT (user_id) DO UPDATE SET items = EXCLUDED.items, updated_at = EXCLUDED.updated_at`,
                [userId, JSON.stringify(items), updatedAt]
            );
            return { userId, items, updatedAt };
        },

        createConfirmation: async conf => {
            await pool.query(
                `INSERT INTO confirmations (id, user_id, restaurant_id, cart_snapshot, total, eta, expires_at, used, created_at)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,0,$8)`,
                [conf.id, conf.userId, conf.restaurantId, conf.cartSnapshot, Number(conf.total), Number(conf.eta), Number(conf.expiresAt), conf.createdAt]
            );
            return conf;
        },

        getConfirmationById: async id => {
            const row = (await pool.query("SELECT * FROM confirmations WHERE id = $1", [id])).rows[0];
            if (!row) return null;
            return {
                id: row.id,
                userId: row.user_id,
                restaurantId: row.restaurant_id,
                cartSnapshot: row.cart_snapshot,
                total: Number(row.total),
                eta: Number(row.eta),
                expiresAt: Number(row.expires_at),
                used: Boolean(row.used),
                createdAt: row.created_at
            };
        },

        placeOrderAtomic: async ({ confirmationId, userId, nowMs, cartSnapshot, expectedTotal, order }) => {
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                const confRes = await client.query("SELECT * FROM confirmations WHERE id = $1 FOR UPDATE", [confirmationId]);
                const conf = confRes.rows[0];
                if (!conf || conf.user_id !== userId || conf.used === 1 || Number(conf.expires_at) < nowMs || conf.cart_snapshot !== cartSnapshot || Number(conf.total) !== Number(expectedTotal)) {
                    await client.query("ROLLBACK");
                    return { ok: false, code: "CONFIRMATION_INVALID", message: "Confirmation ID is invalid, expired, already used, or cart changed." };
                }
                const upd = await client.query("UPDATE confirmations SET used = 1 WHERE id = $1 AND used = 0", [confirmationId]);
                if (upd.rowCount !== 1) {
                    await client.query("ROLLBACK");
                    return { ok: false, code: "CONFIRMATION_INVALID", message: "Confirmation ID was already used." };
                }
                await client.query(
                    `INSERT INTO orders (id, user_id, restaurant_json, items_json, subtotal, delivery_fee, total, status, estimated_delivery_minutes, confirmation_id, placed_at, updated_at)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
                    [order.id, userId, JSON.stringify(order.restaurant), JSON.stringify(order.items), Number(order.subtotal), Number(order.deliveryFee), Number(order.total), order.status, Number(order.estimatedDeliveryMinutes), confirmationId, order.placed_at, order.updatedAt]
                );
                await client.query(
                    `INSERT INTO carts (user_id, items, updated_at) VALUES ($1,'[]',$2)
                     ON CONFLICT (user_id) DO UPDATE SET items = '[]', updated_at = EXCLUDED.updated_at`,
                    [userId, order.placed_at]
                );
                await client.query("COMMIT");
                return { ok: true, order };
            } catch (err) {
                await client.query("ROLLBACK");
                throw err;
            } finally {
                client.release();
            }
        },

        getOrdersByUser: async userId =>
            (await pool.query("SELECT * FROM orders WHERE user_id = $1 ORDER BY placed_at DESC", [userId])).rows.map(mapOrderRow),

        getOrderByIdForUser: async (orderId, userId) =>
            mapOrderRow((await pool.query("SELECT * FROM orders WHERE id = $1 AND user_id = $2", [orderId, userId])).rows[0]),

        cancelOrderForUser: async (orderId, userId, updatedAt = new Date().toISOString()) => {
            const res = await pool.query(
                "UPDATE orders SET status = 'CANCELLED', updated_at = $1 WHERE id = $2 AND user_id = $3 RETURNING *",
                [updatedAt, orderId, userId]
            );
            return mapOrderRow(res.rows[0]);
        }
    };
}

async function initDb(options = {}) {
    if (!options.sqlitePath && process.env.DATABASE_URL) {
        return createPostgresDb(process.env.DATABASE_URL, options);
    }
    return createSqliteDb(options);
}

module.exports = {
    createSqliteDb,
    createPostgresDb,
    initDb
};
