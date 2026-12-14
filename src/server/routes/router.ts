import type { Permission } from '../../shared/rbac.ts';
import type { SessionUser } from '../auth/sessions.ts';
import type { Tx } from '../db/client.ts';

/** Work to run after the response is sent (emails); next/server `after` in production, awaited in tests. */
export type Deferred = () => Promise<void>;

export interface RouteContext {
  request: Request;
  params: Record<string, string>;
  query: URLSearchParams;
  ip: string;
  defer: (task: Deferred) => void;
}

export interface AdminContext extends RouteContext {
  tx: Tx;
  user: SessionUser;
  /** Set to replace the session cookie (login, logout). */
  setCookie: (value: string) => void;
}

export interface Route<C> {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  permissions?: Permission[];
  handler: (c: C) => Promise<unknown>;
  /** HTTP status of a successful answer (default 200; undefined result → 204). */
  status?: number;
}

/** Finds the route for `segments`; `:name` segments capture UUIDs and slugs. */
export function match<C>(routes: Route<C>[], method: string, segments: string[]): { route: Route<C>; params: Record<string, string> } | 'method' | null {
  let methodMismatch = false;
  for (const route of routes) {
    const pattern = route.path.split('/').filter(Boolean);
    if (pattern.length !== segments.length) continue;
    const params: Record<string, string> = {};
    const ok = pattern.every((part, i) => {
      if (part.startsWith(':')) {
        const value = segments[i]!;
        if (!/^[A-Za-z0-9-]{1,100}$/.test(value)) return false;
        params[part.slice(1)] = value;
        return true;
      }
      return part === segments[i];
    });
    if (!ok) continue;
    if (route.method !== method) {
      methodMismatch = true;
      continue;
    }
    return { route, params };
  }
  return methodMismatch ? 'method' : null;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
