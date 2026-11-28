import { vi } from 'vitest';

type Handler = (body: unknown, url: URL) => { status?: number; body: unknown } | Promise<{ status?: number; body: unknown }>;

/**
 * Stub global fetch with a tiny router: routes are keyed "METHOD /path".
 * Returns the mock so tests can inspect calls.
 */
export function fakeApi(routes: Record<string, Handler>) {
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const key = `${init?.method ?? 'GET'} ${url.pathname}`;
    const handler = routes[key];
    if (!handler) throw new Error(`Unexpected request: ${key}`);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const res = await handler(body, url);
    return new Response(JSON.stringify(res.body), {
      status: res.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

export const callsTo = (mock: ReturnType<typeof fakeApi>, key: string) =>
  mock.mock.calls.filter(([input, init]) => {
    const url = new URL(String(input), 'http://localhost');
    return `${init?.method ?? 'GET'} ${url.pathname}` === key;
  });

/** A promise you can resolve later, to hold a request "in flight". */
export function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
