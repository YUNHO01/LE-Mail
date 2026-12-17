import { NextRequest } from 'next/server';
import { proxyWellKnown } from '@/lib/oauth-well-known';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return proxyWellKnown(req, '/.well-known/oauth-protected-resource/api/mcp');
}
