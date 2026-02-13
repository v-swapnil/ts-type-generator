// Sample file to demonstrate ts-type-generator

const userName = "Alice";
const age = 30;
const isActive = true;
const scores = [95, 87, 100];

const config = {
    host: "localhost",
    port: 3000,
    debug: false,
    tags: ["api", "v2"],
};

function greet(name: string, greeting = "Hello") {
    return `${greeting}, ${name}!`;
}

function add(a: number, b: number) {
    return a + b;
}

async function fetchUser(id: number) {
    return { id, name: "Alice", active: true };
}

export function processItems<T>(items: T[], transform: (item: T) => T) {
    return items.map(transform);
}
