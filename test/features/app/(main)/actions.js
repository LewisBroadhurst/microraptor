"use server"; import { cookies } from 'next/headers'; import { redirect } from 'next/navigation'; import { revalidatePath } from 'next/cache'; const wait = (ms) => new Promise(r => setTimeout(r, ms));
export async function add(data) { await wait(600); (await cookies()).set('item', String(data.get('item'))); revalidatePath('/forms'); }
export async function check(prev, data) { await wait(400); return { n: prev.n + 1, said: String(data.get('word')) }; }
export async function go() { redirect('/b'); }
export async function fail() { throw new Error('action failed'); }