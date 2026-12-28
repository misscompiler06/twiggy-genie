"use strict";

require("dotenv").config();
const { initDb } = require("./db");
const { createApp, deduplicateDishes } = require("./app");
const { mountMcpEndpoint } = require("./mcp");
const { mountAgentRoutes } = require("./agent");

const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
    throw new Error("JWT_SECRET is missing from .env");
}

async function start() {
    const db = await initDb();
    const restaurants = await db.getRestaurants();
    const dishes = await db.getDishes();
    const userCount = await db.getUserCount();

    const dishStats = deduplicateDishes(dishes);
    console.log(`DB dialect: ${db.dialect}`);
    console.log(`Loaded ${restaurants.length} restaurants`);
    console.log(`Loaded ${dishStats.totalCount} total dishes (${dishStats.hiddenCount} duplicates hidden, ${dishStats.shownCount} dishes shown)`);
    console.log(`Loaded ${userCount} user account(s)`);

    const app = createApp({
        db,
        jwtSecret: JWT_SECRET,
        mountExtras: ctx => {
            mountMcpEndpoint(ctx);
            mountAgentRoutes({
                ...ctx,
                getBaseUrl: () => `http://127.0.0.1:${PORT}`
            });
        }
    });

    app.listen(PORT, "0.0.0.0", () => {
        console.log("----------------------------------");
        console.log("       TWIGGY GENIE SERVER");
        console.log("----------------------------------");
        console.log(`Server running at http://localhost:${PORT}`);
        console.log("----------------------------------");
    });
}

start().catch(err => {
    console.error("Failed to start server:", err.message);
    process.exit(1);
});
