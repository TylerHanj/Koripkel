import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const db = url && key ? createClient(url, key) : null;

// анонимный вход: один браузер = один голос
async function user() {
  const { data } = await db.auth.getSession();
  if (data.session) return data.session.user;
  const res = await db.auth.signInAnonymously();
  if (res.error) throw res.error;
  return res.data.user;
}

export async function loadTickets() {
  if (!db) return [];
  const today = new Date().toLocaleDateString('sv');
  const { data, error } = await db.from('tickets').select('*')
    .gte('ends_on', today).order('created_at', { ascending: false }).limit(200);
  if (error) throw error;
  return data;
}

export async function createTicket({ title, line, endsOn, files }) {
  const { id } = await user();
  const media = [];
  for (const file of files) {
    const path = `${id}/${crypto.randomUUID()}.${file.name.split('.').pop().toLowerCase()}`;
    const { error } = await db.storage.from('proofs').upload(path, file);
    if (error) throw error;
    media.push(path);
  }
  const { error } = await db.from('tickets').insert({ title, line, media, ends_on: endsOn });
  if (error) throw error;
}

export async function vote(ticketId, agree) {
  const me = await user();
  const { error } = await db.from('votes').upsert({ ticket_id: ticketId, user_id: me.id, agree });
  if (error) throw error;
}

export const mediaUrl = (path) => db.storage.from('proofs').getPublicUrl(path).data.publicUrl;
