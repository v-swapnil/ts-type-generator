// @ts-nocheck
// Complex type test — beyond primitives

function processConfig(config) {
    return { ...config, processed: true };
}

function handleCallback(data, onSuccess, onError) {
    try {
        const result = onSuccess(data);
        return result;
    } catch (err) {
        onError(err);
    }
}

function mergeArrays(primary, secondary, compareFn) {
    const merged = [...primary, ...secondary];
    return merged.sort(compareFn);
}

function transformMap(input, transformer) {
    const result = new Map();
    input.forEach((value, key) => {
        result.set(key, transformer(value));
    });
    return result;
}

function handleNested(root) {
    return root.children.map(c => c.name);
}

function processPromiseResult(fetcher, fallback) {
    return fetcher().catch(() => fallback);
}

const processRegex = (pattern, input) => pattern.test(input);

const handleTuple = (pair) => `${pair[0]}: ${pair[1]}`;

function handleUnion(value) {
    if (typeof value === "string") return value.toUpperCase();
    return value.toFixed(2);
}

// ── Call sites with complex types ───────────────────────────────────

// Object with nested structure
processConfig({
    database: { host: "localhost", port: 5432, credentials: { user: "admin", pass: "secret" } },
    cache: { ttl: 3600, maxSize: 1000 },
    features: ["auth", "logging"],
});

// Callbacks
handleCallback(
    { users: [{ id: 1, name: "Alice" }], total: 1 },
    (data) => data.users.map(u => u.name),
    (err) => console.error("Failed:", err),
);

// Arrays of objects with a comparator function
mergeArrays(
    [{ id: 1, score: 95 }, { id: 2, score: 80 }],
    [{ id: 3, score: 88 }],
    (a, b) => b.score - a.score,
);

// Map + transformer
const userMap = new Map([["alice", { age: 30, role: "admin" }], ["bob", { age: 25, role: "user" }]]);
transformMap(userMap, (user) => ({ ...user, active: true }));

// Deeply nested objects
handleNested({
    name: "root",
    children: [
        { name: "child1", children: [] },
        { name: "child2", children: [{ name: "grandchild", children: [] }] },
    ],
});

// Promise-returning function + fallback
processPromiseResult(
    () => Promise.resolve({ status: 200, data: [1, 2, 3] }),
    { status: 500, data: [] },
);

// RegExp
processRegex(/^hello/i, "Hello World");

// Tuple-like arrays
handleTuple(["name", "Alice"]);

// Union type via multiple call sites
handleUnion("hello");
handleUnion(42.123);

module.exports = { processConfig, handleCallback, mergeArrays, transformMap, handleNested };
