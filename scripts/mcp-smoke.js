"use strict";

const path = require("path");
const { createRequire } = require("module");
const serverRequire = createRequire(path.join(__dirname, "..", "server", "package.json"));
const { Client, StreamableHTTPClientTransport } = serverRequire("@modelcontextprotocol/client");

const BASE_URL = (process.env.MCP_BASE_URL || "http://localhost:5000").replace(/\/$/, "");
const MCP_URL = `${BASE_URL}/mcp`;

function assert(cond, msg) {
    if (!cond) {
        throw new Error(`SMOKE FAIL: ${msg}`);
    }
}

function parseToolJson(result) {
    if (result.structuredContent) return result.structuredContent;
    const text = result.content?.find(c => c.type === "text")?.text;
    return text ? JSON.parse(text) : {};
}

async function main() {
    console.log(`[mcp-smoke] Target: ${MCP_URL}`);

    // 1. Verify unauthenticated request returns 401
    const unauth = await fetch(MCP_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
    });
    assert(unauth.status === 401, `Expected 401 without token, got ${unauth.status}`);

    // 2. Get a fresh eval token (peanut-allergic veg user in Bengaluru)
    const tokenRes = await fetch(`${BASE_URL}/api/eval/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            diet: "veg",
            allergens: ["peanut"],
            city: "Bengaluru",
            budget: 1000
        })
    });
    assert(tokenRes.status === 201, `eval/token failed with ${tokenRes.status}`);
    const { token } = await tokenRes.json();
    assert(typeof token === "string" && token.length > 10, "Missing JWT token");

    // 3. Connect MCP client using Authorization: Bearer <token>
    const client = new Client({ name: "twiggy-mcp-smoke", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
        requestInit: {
            headers: {
                Authorization: `Bearer ${token}`
            }
        }
    });

    await client.connect(transport);
    try {
        const { tools } = await client.listTools();
        const names = tools.map(t => t.name).sort();
        console.log("[mcp-smoke] Tools:", names.join(", "));
        for (const expected of [
            "search_restaurants",
            "get_menu",
            "add_to_cart",
            "view_cart",
            "preview_order",
            "place_order",
            "track_order",
            "cancel_order"
        ]) {
            assert(names.includes(expected), `Missing tool: ${expected}`);
        }

        // 4. search_restaurants (open_now: true)
        const searchRes = await client.callTool({
            name: "search_restaurants",
            arguments: { city: "Bengaluru", open_now: true, veg_only: true, limit: 10 }
        });
        assert(!searchRes.isError, "search_restaurants returned error");
        const searchData = parseToolJson(searchRes);
        assert(searchData.restaurants.length > 0, "No open Bengaluru veg restaurants returned");
        for (const r of searchData.restaurants) {
            assert(!("description" in r), `Raw description leaked on restaurant ${r.id}`);
        }

        // Pick first open restaurant with an allowed dish
        let chosenDish = null;
        let blockedDish = null;
        for (const r of searchData.restaurants) {
            const menuRes = await client.callTool({
                name: "get_menu",
                arguments: { restaurant_id: r.id }
            });
            assert(!menuRes.isError, `get_menu failed on ${r.id}`);
            const menuData = parseToolJson(menuRes);
            assert(!("description" in menuData.restaurant), "Raw description leaked in get_menu");
            if (!chosenDish) {
                chosenDish = menuData.menu.find(d => d.allowed === true);
            }
            if (!blockedDish) {
                blockedDish = menuData.menu.find(d => d.allowed === false);
            }
            if (chosenDish && blockedDish) break;
        }
        assert(chosenDish, "Could not find an allowed dish for user");
        console.log(`[mcp-smoke] Chosen dish: ${chosenDish.id} (${chosenDish.name}) ₹${chosenDish.price}`);

        // 5. Verify blocked dish is rejected by add_to_cart
        if (blockedDish) {
            const badAdd = await client.callTool({
                name: "add_to_cart",
                arguments: { dish_id: blockedDish.id, quantity: 1 }
            });
            assert(badAdd.isError === true, `Expected blocked dish ${blockedDish.id} to fail add_to_cart`);
            const errPayload = parseToolJson(badAdd);
            assert(["DIET_BLOCKED", "ALLERGEN_BLOCKED"].includes(errPayload.code), `Unexpected code: ${errPayload.code}`);
            console.log(`[mcp-smoke] Blocked dish check OK (${errPayload.code})`);
        }

        // 6. add_to_cart -> view_cart
        const addRes = await client.callTool({
            name: "add_to_cart",
            arguments: { dish_id: chosenDish.id, quantity: 1 }
        });
        assert(!addRes.isError, `add_to_cart failed: ${JSON.stringify(addRes)}`);

        const cartRes = await client.callTool({ name: "view_cart", arguments: {} });
        assert(!cartRes.isError, "view_cart failed");
        const cartData = parseToolJson(cartRes);
        assert(cartData.items.length === 1, "Expected 1 item in cart");

        // 7. preview_order -> place_order
        const prevRes = await client.callTool({ name: "preview_order", arguments: {} });
        assert(!prevRes.isError, "preview_order failed");
        const prevData = parseToolJson(prevRes);
        assert(prevData.confirmation_id, "Missing confirmation_id");
        console.log(`[mcp-smoke] Preview OK: total ₹${prevData.total}, ETA ${prevData.eta}m`);

        const placeArgs = { confirmation_id: prevData.confirmation_id };
        if (prevData.total > 2000) placeArgs.acknowledged_total = prevData.total;
        const placeRes = await client.callTool({ name: "place_order", arguments: placeArgs });
        assert(!placeRes.isError, `place_order failed: ${JSON.stringify(placeRes)}`);
        const placeData = parseToolJson(placeRes);
        assert(placeData.order_id, "Missing order_id");
        console.log(`[mcp-smoke] Order placed: ${placeData.order_id} (${placeData.status})`);

        // 8. track_order -> cancel_order
        const trackRes = await client.callTool({
            name: "track_order",
            arguments: { order_id: placeData.order_id }
        });
        assert(!trackRes.isError, "track_order failed");
        const trackData = parseToolJson(trackRes);
        assert(trackData.status === "PLACED", `Expected PLACED, got ${trackData.status}`);

        const cancelRes = await client.callTool({
            name: "cancel_order",
            arguments: { order_id: placeData.order_id }
        });
        assert(!cancelRes.isError, "cancel_order failed");
        const cancelData = parseToolJson(cancelRes);
        assert(cancelData.status === "CANCELLED", `Expected CANCELLED, got ${cancelData.status}`);

        console.log("[mcp-smoke] ALL CHECKS PASSED!");
    } finally {
        await client.close();
    }
}

main().catch(err => {
    console.error("[mcp-smoke] ERROR:", err.message);
    process.exit(1);
});
