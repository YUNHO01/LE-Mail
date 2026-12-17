import { NextRequest, NextResponse } from 'next/server';

const API_INTERNAL_URL = (process.env.API_INTERNAL_URL || 'http://127.0.0.1:9200').replace(/\/+$/, '');

export async function proxyWellKnown(req: NextRequest, path: string): Promise<NextResponse> {
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || '';
  const proto = req.headers.get('x-forwarded-proto') || (req.nextUrl.protocol.replace(':', '') || 'https');

  const headers: Record<string, string> = {};
  if (host) headers['x-forwarded-host'] = host;
  if (proto) headers['x-forwarded-proto'] = proto;

  const res = await fetch(`${API_INTERNAL_URL}${path}`, {
    method: 'GET',
    headers,
    cache: 'no-store',
  });

  const body = await res.text();
  return new NextResponse(body, {
    status: res.status,
    headers: {
      'Content-Type': res.headers.get('content-type') || 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
