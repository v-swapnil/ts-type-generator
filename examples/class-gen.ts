class Counter {
    private _count: number = 0;

    get count(): number {
        return this._count;
    }

    set count(value: number) {
        this._count = value;
    }

    increment(step: number): void {
        this._count += step;
    }

    reset(): void {
        this._count = 0;
    }
}

class HttpClient {
    constructor(
        private readonly baseUrl: string,
        private timeout: number,
    ) {}

    async get(path: string): Promise<any> {
        return fetch(`${this.baseUrl}${path}`);
    }

    async post<T>(path: string, body: T): Promise<any> {
        return fetch(`${this.baseUrl}${path}`, { method: "POST", body: JSON.stringify(body) });
    }
}

export class UserService {
    constructor(private client: HttpClient) {}

    async getUser(id: number) {
        return this.client.get(`/users/${id}`);
    }
}
