import express from "express";
import { createServer as createViteServer } from "vite";
import axios from "axios";
import crypto from "crypto";
import dotenv from "dotenv";
// Фикс для SSL сертификатов на локальной машине
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
dotenv.config();
const app = express();
app.use(express.json());
const PORT = 3000;
// Базовый endpoint. Официально в доках сейчас используется https://api.mexc.com,
// но у тебя провайдер пускает только https://api.mexc.io, поэтому используем его.
const MEXC_BASE_URL = "https://api.mexc.io";
const API_KEY = process.env.MEXC_API_KEY || "";
const API_SECRET = process.env.MEXC_API_SECRET || "";
// Список стейбл‑коинов, которые не считаем рискованными и не продаём в executeSellAll*
const STABLE_COINS = ["USDT", "USDC", "BUSD", "FDUSD", "TUSD"];
let stopLossActive = false;
let stopLossThreshold = 0;
let stopLossArmedValue = null;
let stopLossArmedAt = null;
function signTotalParams(totalParams) {
    return crypto.createHmac("sha256", API_SECRET).update(totalParams).digest("hex");
}
// Универсальный низкоуровневый вызов SIGNED‑эндпоинтов MEXC (Spot v3),
// повторяющий поведение Python-функции _signed_request:
// - все параметры + timestamp + recvWindow -> query string
// - signature считается по этой строке
// - запрос уходит с пустым телом, только с заголовком X-MEXC-APIKEY
async function mexcRequest(method, path, params = {}) {
    if (!API_KEY || !API_SECRET) {
        throw new Error("MEXC API key/secret is not configured");
    }
    const timestamp = Date.now();
    const recvWindow = 5000;
    const allParams = { ...params, timestamp, recvWindow };
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(allParams)) {
        if (value === undefined || value === null)
            continue;
        search.append(key, String(value));
    }
    const query = search.toString();
    const signature = signTotalParams(query);
    const url = `${MEXC_BASE_URL}${path}?${query}&signature=${signature}`;
    // Для GET можно использовать axios (как в Python requests),
    // для POST/DELETE — нативный fetch без Content-Type и тела.
    if (method === "GET") {
        try {
            const res = await axios.get(url, {
                headers: { "X-MEXC-APIKEY": API_KEY },
            });
            return res.data;
        }
        catch (error) {
            const data = error.response?.data;
            console.error(`Ошибка MEXC API (${path}):`, data || error.message);
            throw error;
        }
    }
    const res = await fetch(url, {
        method,
        headers: {
            "X-MEXC-APIKEY": API_KEY,
        },
    });
    const text = await res.text();
    let data;
    try {
        data = text ? JSON.parse(text) : null;
    }
    catch {
        data = text;
    }
    if (!res.ok) {
        console.error(`Ошибка MEXC API (${path}):`, data);
        throw new Error(`MEXC ${method} ${path} error ${res.status}`);
    }
    return data;
}
async function getSymbolInfo(symbol) {
    const res = await axios.get(`${MEXC_BASE_URL}/api/v3/exchangeInfo`, {
        params: { symbol },
    });
    const info = res.data.symbols?.[0];
    if (!info) {
        throw new Error(`Symbol info not found for ${symbol}`);
    }
    return info;
}
function normalizeQuantity(free, stepSize) {
    const precision = stepSize.includes(".") ? stepSize.split(".")[1].length : 0;
    const factor = Math.pow(10, precision);
    return Math.floor(free * factor) / factor;
}
function normalizePrice(rawPrice, tickSize) {
    const precision = tickSize.includes(".") ? tickSize.split(".")[1].length : 0;
    const factor = Math.pow(10, precision);
    return Math.floor(rawPrice * factor) / factor;
}
async function getPortfolioData() {
    const account = await mexcRequest("GET", "/api/v3/account");
    if (!account || !account.balances)
        return { intCoins: [], intTotal: 0, fullCoins: [] };
    let priceMap = new Map();
    try {
        const allPricesResp = await axios.get(`${MEXC_BASE_URL}/api/v3/ticker/price`);
        priceMap = new Map(allPricesResp.data.map((p) => [p.symbol, parseFloat(p.price)]));
    }
    catch (e) {
        console.error("Не удалось получить цены");
    }
    const intCoins = [];
    const fullCoins = [];
    let intTotal = 0;
    for (const b of account.balances) {
        const free = parseFloat(b.free);
        const locked = parseFloat(b.locked);
        const total = free + locked;
        if (total <= 0)
            continue;
        const symbol = `${b.asset}USDT`;
        const price = b.asset === "USDT" ? 1 : (priceMap.get(symbol) || null);
        const valueUsdt = price !== null ? total * price : 0;
        fullCoins.push({ asset: b.asset, free, total, price, valueUsdt });
        // Показываем в списке рискованных активов и считаем в итог только не‑стейблы
        if (price !== null && valueUsdt > 0.01 && !STABLE_COINS.includes(b.asset)) {
            intTotal += free * price;
            intCoins.push({ asset: b.asset, symbol, free, price, valueUsdt });
        }
    }
    return {
        intCoins: intCoins.sort((a, b) => b.valueUsdt - a.valueUsdt),
        intTotal,
        fullCoins
    };
}
async function executeSellAllMarket() {
    const { intCoins } = await getPortfolioData();
    for (const coin of intCoins) {
        try {
            // Подстраховка: не трогаем стейбл‑коины
            if (STABLE_COINS.includes(coin.asset))
                continue;
            const info = await getSymbolInfo(coin.symbol);
            const stepSize = info.filters.find((f) => f.filterType === "LOT_SIZE")?.stepSize || "1";
            const normalizedQty = normalizeQuantity(coin.free, stepSize);
            if (normalizedQty > 0) {
                await mexcRequest("POST", "/api/v3/order", { symbol: coin.symbol, side: "SELL", type: "MARKET", quantity: normalizedQty.toString() });
            }
        }
        catch (e) {
            console.error(`Ошибка при продаже ${coin.asset}:`, e);
        }
    }
}
// Лимитная распродажа всего портфеля с указанным процентом над текущей ценой
async function executeSellAllLimit(percentAbove) {
    const { intCoins } = await getPortfolioData();
    for (const coin of intCoins) {
        try {
            if (STABLE_COINS.includes(coin.asset))
                continue;
            if (!coin.price || coin.price <= 0)
                continue;
            const info = await getSymbolInfo(coin.symbol);
            const stepSize = info.filters.find((f) => f.filterType === "LOT_SIZE")?.stepSize || "1";
            const tickSize = info.filters.find((f) => f.filterType === "PRICE_FILTER")?.tickSize || "0.00000001";
            const qty = normalizeQuantity(coin.free, stepSize);
            if (qty <= 0)
                continue;
            const rawLimit = coin.price * (1 + percentAbove / 100);
            const limitPrice = normalizePrice(rawLimit, tickSize);
            if (limitPrice <= 0)
                continue;
            await mexcRequest("POST", "/api/v3/order", {
                symbol: coin.symbol,
                side: "SELL",
                type: "LIMIT",
                timeInForce: "GTC",
                quantity: qty.toString(),
                price: limitPrice.toString(),
            });
        }
        catch (e) {
            console.error(`Ошибка при лимитной продаже ${coin.asset}:`, e);
        }
    }
}
// Проверка Stop-Loss каждые 5 секунд
setInterval(async () => {
    if (!stopLossActive || stopLossArmedValue === null)
        return;
    try {
        const { intTotal } = await getPortfolioData();
        if (stopLossArmedValue - intTotal >= stopLossThreshold) {
            console.log("!!! STOP LOSS TRIGGERED !!!");
            await executeSellAllMarket();
            stopLossActive = false;
        }
    }
    catch (e) {
        console.error("Ошибка проверки SL:", e);
    }
}, 5000);
app.get("/api/portfolio", async (req, res) => {
    const data = await getPortfolioData();
    res.json({
        ...data,
        stopLoss: { active: stopLossActive, threshold: stopLossThreshold, armedValue: stopLossArmedValue, armedAt: stopLossArmedAt }
    });
});
app.post("/api/sell-market", async (req, res) => {
    await executeSellAllMarket();
    res.json({ ok: true });
});
app.post("/api/sell-limit", async (req, res) => {
    const percent = Number(req.body?.percent);
    if (!isFinite(percent) || percent <= 0) {
        return res.status(400).json({ error: "Invalid percent" });
    }
    await executeSellAllLimit(percent);
    res.json({ ok: true });
});
app.post("/api/stop-loss/set", async (req, res) => {
    const { intTotal } = await getPortfolioData();
    stopLossArmedValue = intTotal;
    stopLossThreshold = req.body.threshold;
    stopLossActive = true;
    stopLossArmedAt = Date.now();
    res.json({ ok: true });
});
app.post("/api/stop-loss/cancel", (req, res) => {
    stopLossActive = false;
    res.json({ ok: true });
});
async function start() {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
    app.listen(PORT, "0.0.0.0", () => console.log(`Server: http://localhost:${PORT}`));
}
start();
