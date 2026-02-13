// Sample JavaScript file to test type inference

const apiUrl = "https://api.example.com";
const maxRetries = 3;
const isProduction = false;
const ratings = [4.5, 3.2, 5.0, 2.8];

const dbConfig = {
    host: "127.0.0.1",
    port: 5432,
    database: "myapp",
    ssl: true,
    poolSize: 10,
};

function calculateTotal(price, quantity, taxRate) {
    return price * quantity * (1 + taxRate);
}

function formatName(first, last, title) {
    if (title) {
        return `${title} ${first} ${last}`;
    }
    return `${first} ${last}`;
}

async function loadData(endpoint) {
    const response = await fetch(endpoint);
    return response.json();
}

const multiply = (a, b) => a * b;
