/** The few things of the package pg that Finlora uses. */
declare module 'pg' {
    export interface QueryResult { rows: Record<string, any>[]; rowCount: number | null }
    export interface Client {
        query(sql: string, params?: unknown[]): Promise<QueryResult>;
        release(broken?: boolean): void;
        on(event: 'error', heard: (error: Error) => void): this;
    }
    export interface Options {
        host: string; port: number; database: string; user: string; password: string;
        ssl: false | { rejectUnauthorized: boolean; ca?: string };
        max: number; idleTimeoutMillis: number; connectionTimeoutMillis: number; keepAlive: boolean; application_name?: string;
        onConnect(client: Client): Promise<unknown>;
    }
    export class Pool {
        constructor(options: Options);
        connect(): Promise<Client>;
        end(): Promise<void>;
        on(event: 'error', heard: (error: Error) => void): this;
        readonly totalCount: number;
    }
    const pg: { Pool: typeof Pool; types: { setTypeParser(type: number, read: (text: string) => unknown): void } };
    export default pg;
}
