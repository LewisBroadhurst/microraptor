import { NextResponse } from 'next/server';
export function proxy(r) { const p = r.nextUrl.pathname; if (p === '/old') return NextResponse.redirect(new URL('/b', r.url)); if (p === '/alias') return NextResponse.rewrite(new URL('/b', r.url)); }
export const config = { matcher: ['/old', '/alias'] };