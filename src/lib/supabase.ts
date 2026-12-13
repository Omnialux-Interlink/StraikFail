import { createClient, SupabaseClient } from '@supabase/supabase-js';

interface SupabaseImportMetaEnv {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

const env = import.meta.env as ImportMetaEnv & SupabaseImportMetaEnv;

const rawUrl = (env.VITE_SUPABASE_URL || env.SUPABASE_URL || '').trim();
const rawAnonKey = (
  env.VITE_SUPABASE_ANON_KEY ||
  env.SUPABASE_ANON_KEY ||
  ''
).trim();

export const isSupabaseConfigured =
  Boolean(rawUrl && rawAnonKey) &&
  !rawUrl.includes('tu-proyecto.supabase.co') &&
  rawUrl.startsWith('http');

// Inicializa el cliente oficial @supabase/supabase-js
export const supabase: SupabaseClient = createClient(
  isSupabaseConfigured ? rawUrl : 'https://placeholder-project.supabase.co',
  isSupabaseConfigured ? rawAnonKey : 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);
