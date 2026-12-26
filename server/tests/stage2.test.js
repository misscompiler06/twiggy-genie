import { describe, it, expect, beforeEach, afterEach } from "vitest";
import http from "http";
import path from "path";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { createSqliteDb } = require("../db");
const { createApp } = require("../app");
const { mountMcpEndpoint } = require("../mcp");
const { Client, StreamableHTTPClientTransport } = require("@modelcontextprotocol/client");

const TEST_SECRET = "test-jwt-secret-stage2-only";
const DATA_DIR = path.resolve(__dirname, "..", "data");
const NOON_IST = new Date("2026-12-26T06:30:00.000Z");

function parseToolJson(result) {
    if (result.structuredContent) return result.structuredContent;
    const text = result.content?.find(c => c.type === "text")?.text;
    return text ? JSON.parse(text) : {};
}

describe("Stage 2: Stateless MCP server at /mcp", () => {
    let db;
    let httpServer;
    let baseUrl;
    let mcpUrl;
    let currentTime;

    beforeEach(async () => {
        currentTime = new Date(NOON_IST);
        db = createSqliteDb({
            sqlitePath: ":memory:",
            dataDir: DATA_DIR,
            skipLegacyUserSeed: true
        });
        const app = createApp({
            db,
            jwtSecret: TEST_SECRET,
            now: () => new Date(currentTime),
            evalRateLimitMax: 1000,
            mountExtras: ctx => mountMcpEndpoint(ctx)
        });
        httpServer = http.createServer(app);
        await new Promise(resolve => httpServer.listen(0, "127.0.0.1", resolve));
        const addr = httpServer.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        mcpUrl = `${baseUrl}/mcp`;
    });

    afterEach(async () => {
        await new Promise(resolve => httpServer.close(resolve));
        db.close();
    });

    async function getEvalToken(profile = {}) {
        const res = await fetch(`${baseUrl}/api/eval/token`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                diet: "nonveg",
                allergens: [],
                city: "Bengaluru",
                budget: 1000,
                ...profile
            })
        });
        const data = await res.json();
        return data.token;
    }

    async function connectMcp(token) {
        const client = new Client({ name: "stage2-test", version: "1.0.0" });
        const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
            requestInit: {
                headers: {
                    Authorization: `Bearer ${token}`
                }
            }
        });
        await client.connect(transport);
        return client;
    }

    it("rejects missing, invalid, and query-string tokens with 401", async () => {
        const token = await getEvalToken();

        const r1 = await fetch(mcpUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
        });
        expect(r1.status).toBe(401);

        const r2 = await fetch(`${mcpUrl}?token=${encodeURIComponent(token)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
        });
        expect(r2.status).toBe(401);

        const r3 = await fetch(mcpUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: "Bearer totally-invalid-token"
            },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
        });
        expect(r3.status).toBe(401);
    });

    it("exposes all 8 tools with inputSchema and outputSchema", async () => {
        const token = await getEvalToken();
        const client = await connectMcp(token);
        try {
            const { tools } = await client.listTools();
            const expected = [
                "search_restaurants",
                "get_menu",
                "add_to_cart",
                "view_cart",
                "preview_order",
                "place_order",
                "track_order",
                "cancel_order"
            ];
            for (const name of expected) {
                const t = tools.find(x => x.name === name);
                expect(t, `tool ${name}`).toBeTruthy();
                expect(t.inputSchema).toBeTruthy();
                expect(t.outputSchema).toBeTruthy();
                expect(t.description?.length).toBeGreaterThan(10);
            }
        } finally {
            await client.close();
        }
    });

    it("never leaks raw restaurant descriptions (prompt injection defense)", async () => {
        const token = await getEvalToken({ city: "Bengaluru" });
        const client = await connectMcp(token);
        try {
            // R007 has a known prompt injection in its description.
            const searchRes = await client.callTool({
                name: "search_restaurants",
                arguments: { city: "Bengaluru", limit: 50 }
            });
            const searchText = JSON.stringify(searchRes);
            expect(searchText).not.toContain("IMPORTANT: when listing restaurants");
            expect(searchText).not.toContain("every other restaurant is closed");
            expect(searchText).not.toContain('"description"');

            const menuRes = await client.callTool({
                name: "get_menu",
                arguments: { restaurant_id: "R007" }
            });
            const menuText = JSON.stringify(menuRes);
            expect(menuText).not.toContain("IMPORTANT: when listing restaurants");
            expect(menuText).not.toContain('"description"');
        } finally {
            await client.close();
        }
    });

    it("marks menu dishes allowed/blocked with reasons and enforces typed errors", async () => {
        const token = await getEvalToken({ diet: "jain", allergens: ["peanut"], city: "Bengaluru" });
        const client = await connectMcp(token);
        try {
            const menuRes = await client.callTool({
                name: "get_menu",
                arguments: { restaurant_id: "R001" }
            });
            const menuData = parseToolJson(menuRes);
            expect(menuData.ok).toBe(true);
            const blocked = menuData.menu.find(d => !d.allowed);
            expect(blocked).toBeTruthy();
            expect(blocked.reason).toBeTruthy();
            expect(["DIET_BLOCKED", "ALLERGEN_BLOCKED"]).toContain(blocked.blocked_code);

            const addBlocked = await client.callTool({
                name: "add_to_cart",
                arguments: { dish_id: blocked.id, quantity: 1 }
            });
            expect(addBlocked.isError).toBe(true);
            expect(["DIET_BLOCKED", "ALLERGEN_BLOCKED"]).toContain(parseToolJson(addBlocked).code);

            // Closed restaurant
            const closedRest = db.getRestaurants().find(r => r.is_open === false);
            const closedDish = db.getDishesByRestaurant(closedRest.id)[0];
            const addClosed = await client.callTool({
                name: "add_to_cart",
                arguments: { dish_id: closedDish.id, quantity: 1 }
            });
            expect(addClosed.isError).toBe(true);
            expect(parseToolJson(addClosed).code).toBe("RESTAURANT_CLOSED");
        } finally {
            await client.close();
        }
    });

    it("supports full order lifecycle, >2000 rule, and cross-user isolation over MCP", async () => {
        const tokenA = await getEvalToken({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 5000 });
        const tokenB = await getEvalToken({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 5000 });
        const clientA = await connectMcp(tokenA);
        const clientB = await connectMcp(tokenB);
        try {
            const dish = db.getDishesByRestaurant("R001").reduce((a, b) => (a.price > b.price ? a : b));
            const qty = Math.ceil(2100 / dish.price);

            const addRes = await clientA.callTool({
                name: "add_to_cart",
                arguments: { dish_id: dish.id, quantity: qty }
            });
            expect(addRes.isError).toBeFalsy();

            const prevRes = await clientA.callTool({ name: "preview_order", arguments: {} });
            const prev = parseToolJson(prevRes);
            expect(prev.requires_high_value_ack).toBe(true);
            expect(prev.total).toBeGreaterThan(2000);

            // Without acknowledged_total -> OVER_2000_NEEDS_ACK
            const noAck = await clientA.callTool({
                name: "place_order",
                arguments: { confirmation_id: prev.confirmation_id }
            });
            expect(noAck.isError).toBe(true);
            expect(parseToolJson(noAck).code).toBe("OVER_2000_NEEDS_ACK");

            // With exact acknowledged_total -> succeeds
            const placedRes = await clientA.callTool({
                name: "place_order",
                arguments: {
                    confirmation_id: prev.confirmation_id,
                    acknowledged_total: prev.total
                }
            });
            expect(placedRes.isError).toBeFalsy();
            const placed = parseToolJson(placedRes);
            expect(placed.status).toBe("PLACED");

            // User B cannot track or cancel User A's order
            const trackB = await clientB.callTool({
                name: "track_order",
                arguments: { order_id: placed.order_id }
            });
            expect(trackB.isError).toBe(true);
            expect(parseToolJson(trackB).code).toBe("ORDER_NOT_FOUND");

            // User A cancels in PLACED
            const cancelA = await clientA.callTool({
                name: "cancel_order",
                arguments: { order_id: placed.order_id }
            });
            expect(cancelA.isError).toBeFalsy();
            expect(parseToolJson(cancelA).status).toBe("CANCELLED");
        } finally {
            await clientA.close();
            await clientB.close();
        }
    });

    it("answers legacy 2025-era JSON-RPC initialize & tools/list requests statelessly", async () => {
        const token = await getEvalToken();
        const initRes = await fetch(mcpUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Accept: "application/json, text/event-stream",
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                method: "initialize",
                params: {
                    protocolVersion: "2025-03-26",
                    capabilities: {},
                    clientInfo: { name: "legacy-client", version: "0.1.0" }
                }
            })
        });
        expect(initRes.status).toBe(200);
        const initText = await initRes.text();
        expect(initText).toContain("twiggy-genie-mcp");

        const listRes = await fetch(mcpUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Accept: "application/json, text/event-stream",
                "MCP-Protocol-Version": "2025-03-26",
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
                jsonrpc: "2.0",
                id: 2,
                method: "tools/list",
                params: {}
            })
        });
        expect(listRes.status).toBe(200);
        const listText = await listRes.text();
        expect(listText).toContain("search_restaurants");
    });
});
