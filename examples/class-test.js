// @ts-nocheck
// Test: class support with various patterns

class EventEmitter {
    listeners = {};

    on(event, callback) {
        if (!this.listeners[event]) this.listeners[event] = [];
        this.listeners[event].push(callback);
        return this;
    }

    emit(event, data) {
        const handlers = this.listeners[event] || [];
        handlers.forEach(h => h(data));
    }
}

class HttpClient {
    baseUrl;
    timeout;
    headers;

    constructor(baseUrl, timeout, headers) {
        this.baseUrl = baseUrl;
        this.timeout = timeout;
        this.headers = headers;
    }

    async get(path) {
        return fetch(`${this.baseUrl}${path}`, {
            method: "GET",
            headers: this.headers,
        }).then(r => r.json());
    }

    async post(path, body) {
        return fetch(`${this.baseUrl}${path}`, {
            method: "POST",
            headers: this.headers,
            body: JSON.stringify(body),
        }).then(r => r.json());
    }
}

class UserService {
    client;
    cache = new Map();

    constructor(client) {
        this.client = client;
    }

    async getUser(id) {
        if (this.cache.has(id)) return this.cache.get(id);
        const user = await this.client.get(`/users/${id}`);
        this.cache.set(id, user);
        return user;
    }

    async createUser(name, email) {
        return this.client.post("/users", { name, email });
    }

    clearCache() {
        this.cache.clear();
    }
}

class Counter {
    _count = 0;

    get count() {
        return this._count;
    }

    set count(value) {
        if (value < 0) throw new Error("Count cannot be negative");
        this._count = value;
    }

    increment(step) {
        this._count += step;
    }

    reset() {
        this._count = 0;
    }
}

class Shape {
    color;
    constructor(color) {
        this.color = color;
    }
    area() {
        return 0;
    }
    describe() {
        return `A ${this.color} shape with area ${this.area()}`;
    }
}

class Circle extends Shape {
    radius;
    constructor(color, radius) {
        super(color);
        this.radius = radius;
    }
    area() {
        return Math.PI * this.radius * this.radius;
    }
    circumference() {
        return 2 * Math.PI * this.radius;
    }
}

// ── Call sites for inference ────────────────────────────────────────

const emitter = new EventEmitter();
emitter.on("data", (payload) => console.log(payload));
emitter.emit("data", { message: "hello", timestamp: Date.now() });

const client = new HttpClient("https://api.example.com", 5000, {
    Authorization: "Bearer token123",
    "Content-Type": "application/json",
});

const userService = new UserService(client);
userService.getUser(42);
userService.createUser("Alice", "alice@example.com");

const counter = new Counter();
counter.increment(5);
counter.count = 10;

const circle = new Circle("red", 10);
console.log(circle.area(), circle.circumference(), circle.describe());

module.exports = { EventEmitter, HttpClient, UserService, Counter, Shape, Circle };
