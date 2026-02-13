export type UserName = "Alice";

export type Age = 30;

export type IsActive = true;

export type Scores = number[];

export interface Config {
    host: string;
    port: number;
    debug: boolean;
    tags: string[];
}

export type Greet = (name: string, greeting?: string) => string;

export type Add = (a: number, b: number) => number;

export type FetchUser = (id: number) => Promise<{ id: number; name: string; active: boolean; }>;

export type ProcessItems = <T>(items: T[], transform: (item: T) => T) => T[];
