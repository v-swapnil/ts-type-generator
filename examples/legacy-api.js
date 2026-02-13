// @ts-nocheck

const API_BASE = "https://api.example.com/v2";
const MAX_RETRIES = 3;
const TIMEOUT_MS = 5000;

const defaultHeaders = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "X-Api-Version": "2.0",
};

function createUser(name, email, age) {
    return {
        id: Math.random().toString(36).slice(2),
        name,
        email,
        age,
        createdAt: new Date(),
    };
}

function formatPrice(amount, currency, locale) {
    return `${currency} ${amount.toFixed(2)}`;
}

// @ts-ignore
async function fetchData(endpoint, options) {
    const url = `${API_BASE}${endpoint}`;
    const response = await fetch(url, {
        ...options,
        headers: { ...defaultHeaders, ...options?.headers },
    });
    return response.json();
}

const filterActive = (users) => users.filter((u) => u.active);

const calculateDiscount = (price, percentage) => price * (1 - percentage / 100);

function processOrder(items, taxRate, discount) {
    const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
    const tax = subtotal * taxRate;
    const total = subtotal + tax - discount;
    return { subtotal, tax, total, itemCount: items.length };
}

// ── Call sites that the tool will analyze ───────────────────────────

const alice = createUser("Alice", "alice@example.com", 30);
const bob = createUser("Bob", "bob@test.org", 25);

const priceTag = formatPrice(29.99, "USD", "en-US");
const euroPrice = formatPrice(15.5, "EUR", "de-DE");

fetchData("/users", { method: "GET" });
fetchData("/orders", { method: "POST", body: JSON.stringify({ id: 1 }) });

const activeUsers = filterActive([alice, bob]);

const salePrice = calculateDiscount(100, 20);
const clearancePrice = calculateDiscount(49.99, 50);

const orderResult = processOrder(
    [{ price: 10, qty: 2 }, { price: 25, qty: 1 }],
    0.08,
    5,
);

module.exports = { createUser, formatPrice, fetchData, filterActive, processOrder };
