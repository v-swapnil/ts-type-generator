// @ts-nocheck
const React = require("react");
const { useState, useEffect, useCallback, useMemo, useRef } = React;

// Functional component with props
function UserCard(props) {
    return (
        <div className="card">
            <h2>{props.name}</h2>
            <p>{props.email}</p>
            {props.isAdmin && <span className="badge">Admin</span>}
            {props.onEdit && <button onClick={() => props.onEdit(props.id)}>Edit</button>}
        </div>
    );
}

// Component with destructured props
function ProductList({ products, onSelect, sortBy, showPrices }) {
    const sorted = [...products].sort((a, b) => a[sortBy] - b[sortBy]);
    return (
        <ul>
            {sorted.map(p => (
                <li key={p.id} onClick={() => onSelect(p)}>
                    {p.name} {showPrices && `$${p.price}`}
                </li>
            ))}
        </ul>
    );
}

// Component with useState, useEffect, useRef
function SearchForm({ onSearch, placeholder, debounceMs }) {
    const [query, setQuery] = useState("");
    const [results, setResults] = useState([]);
    const [loading, setLoading] = useState(false);
    const inputRef = useRef(null);
    const timerRef = useRef(null);

    useEffect(() => {
        if (!query) {
            setResults([]);
            return;
        }
        setLoading(true);
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(async () => {
            const data = await onSearch(query);
            setResults(data);
            setLoading(false);
        }, debounceMs || 300);

        return () => clearTimeout(timerRef.current);
    }, [query, onSearch, debounceMs]);

    const handleClear = useCallback(() => {
        setQuery("");
        setResults([]);
        inputRef.current?.focus();
    }, []);

    const resultCount = useMemo(() => results.length, [results]);

    return (
        <div>
            <input
                ref={inputRef}
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder={placeholder || "Search..."}
            />
            <button onClick={handleClear}>Clear</button>
            {loading && <span>Loading...</span>}
            <p>{resultCount} results</p>
            <ul>
                {results.map((r, i) => <li key={i}>{r.title}</li>)}
            </ul>
        </div>
    );
}

// Component with complex state
function Dashboard({ userId, apiBase }) {
    const [user, setUser] = useState(null);
    const [stats, setStats] = useState({ views: 0, posts: 0, followers: 0 });
    const [tab, setTab] = useState("overview");
    const [errors, setErrors] = useState([]);

    useEffect(() => {
        fetch(`${apiBase}/users/${userId}`)
            .then(r => r.json())
            .then(data => setUser(data))
            .catch(err => setErrors(prev => [...prev, err.message]));
    }, [userId, apiBase]);

    return (
        <div>
            <h1>{user?.name}</h1>
            <nav>
                {["overview", "posts", "settings"].map(t => (
                    <button key={t} onClick={() => setTab(t)}>{t}</button>
                ))}
            </nav>
            {tab === "overview" && <p>Views: {stats.views}, Posts: {stats.posts}</p>}
            {errors.length > 0 && <div className="errors">{errors.join(", ")}</div>}
        </div>
    );
}

// Call sites
const card = <UserCard name="Alice" email="alice@test.com" isAdmin={true} id={1} onEdit={(id) => console.log(id)} />;
const list = <ProductList
    products={[{ id: 1, name: "Widget", price: 9.99 }, { id: 2, name: "Gadget", price: 19.99 }]}
    onSelect={(p) => console.log(p)}
    sortBy="price"
    showPrices={true}
/>;
const search = <SearchForm onSearch={async (q) => [{ title: `Result for ${q}` }]} placeholder="Search items..." debounceMs={500} />;
const dash = <Dashboard userId={42} apiBase="https://api.example.com" />;

module.exports = { UserCard, ProductList, SearchForm, Dashboard };
