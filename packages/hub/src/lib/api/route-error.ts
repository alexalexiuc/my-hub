import { NextResponse } from 'next/server';

export type RouteJsonValue = string | number | boolean | null | object | unknown[];

type RouteHttpErrorOptions = {
  headers?: Record<string, string>;
  /** False for answers a caller can cause in bulk, so they don't fill the request log. */
  logged?: boolean;
};

/** Thrown inside a route handler to answer with this status and payload. */
export class RouteHttpError extends Error {
  readonly status: number;
  readonly payload: RouteJsonValue;
  readonly headers: Record<string, string>;
  readonly logged: boolean;

  constructor(
    status: number,
    payload: RouteJsonValue = { error: 'Internal Server Error' },
    { headers = {}, logged = true }: RouteHttpErrorOptions = {},
  ) {
    const message =
      typeof payload === 'string'
        ? payload
        : typeof payload === 'object' && payload !== null && 'error' in payload && typeof payload.error === 'string'
          ? payload.error
          : `HTTP ${status}`;
    super(message);
    this.name = 'RouteHttpError';
    this.status = status;
    this.payload = payload;
    this.headers = headers;
    this.logged = logged;
  }

  toResponse(): Response {
    const payload = typeof this.payload === 'string' ? { error: this.payload } : this.payload;
    return NextResponse.json(payload, { status: this.status, headers: this.headers });
  }
}
