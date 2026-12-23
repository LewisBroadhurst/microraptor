import { connection } from 'next/server';
export default async function Page() { await connection(); await new Promise((r) => setTimeout(r, 800)); return <h1>Far</h1>; }
