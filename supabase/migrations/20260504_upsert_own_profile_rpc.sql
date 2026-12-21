-- ============================================================================
-- STRAIKFAIL - MIGRACIÓN INCREMENTAL: GUARDADO SEGURO DEL PERFIL PROPIO
--              (RESOLUCIÓN DEFINITIVA DE `permission denied for table profiles`)
-- ============================================================================
-- Fecha: 2026-05-04
-- Causa raíz técnica:
--   `public.profiles` revoca intencionadamente el permiso `SELECT` sobre 6 columnas
--   privadas/desbloqueables (`favorite_photo_url`, `proud_photo_url`,
--   `proud_photo_caption`, `favorite_cultural_work`, `external_contacts` y
--   `seeking_disciplines`) para impedir que otro usuario autenticado las lea
--   mediante PostgREST antes de desbloquear las 5 etapas del Straik.
--
--   Cuando el cliente ejecuta `supabase.from('profiles').upsert(fullPayload)`,
--   PostgREST genera:
--     INSERT INTO public.profiles (...) VALUES (...)
--     ON CONFLICT (id) DO UPDATE SET external_contacts = EXCLUDED.external_contacts, ...
--   En PostgreSQL, referenciar `EXCLUDED.<columna>` en `ON CONFLICT DO UPDATE`
--   exige permiso `SELECT` sobre esas columnas en la tabla destino, lo que dispara
--   `ERROR 42501: permission denied for table profiles`.
--
-- Solución segura (sin debilitar el aislamiento de columnas ni las políticas RLS):
--   1. Mantener estrictamente intactos el bloqueo de SELECT por columna y las 4
--      políticas RLS de `public.profiles`.
--   2. Crear la RPC `public.upsert_own_profile(...)` (`SECURITY DEFINER`) que
--      valida `auth.uid()`, fuerza `id = auth.uid()` en servidor, valida tipos y
--      esquemas de URL, y realiza el `INSERT ... ON CONFLICT (id) DO UPDATE`
--      exclusivamente sobre la fila del usuario autenticado.
--   3. Recargar el caché de esquema de PostgREST (`NOTIFY pgrst, 'reload schema'`).
--
-- Idempotente y no destructiva: segura para ejecutar en proyectos ya desplegados.
-- ============================================================================

-- 1. Reafirmar permisos de mínimo privilegio sobre public.profiles (sin exponer columnas privadas)
GRANT USAGE ON SCHEMA public TO anon, authenticated;

REVOKE ALL ON TABLE public.profiles FROM anon;
REVOKE SELECT ON TABLE public.profiles FROM anon, authenticated;
GRANT SELECT (
    id,
    full_name,
    bio,
    level,
    city_id,
    instruments,
    genres,
    media_urls,
    disciplines_profile,
    updated_at
) ON TABLE public.profiles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.profiles TO authenticated;

-- 2. RPC autoritativa para guardar/actualizar el perfil propio completo
CREATE OR REPLACE FUNCTION public.upsert_own_profile(
    p_full_name TEXT,
    p_bio TEXT DEFAULT '',
    p_level public.skill_level DEFAULT NULL,
    p_city_id INT DEFAULT NULL,
    p_instruments public.instrument_type[] DEFAULT '{}'::public.instrument_type[],
    p_genres public.genre_type[] DEFAULT '{}'::public.genre_type[],
    p_media_urls JSONB DEFAULT '[]'::jsonb,
    p_favorite_photo_url TEXT DEFAULT NULL,
    p_proud_photo_url TEXT DEFAULT NULL,
    p_proud_photo_caption TEXT DEFAULT NULL,
    p_favorite_cultural_work JSONB DEFAULT NULL,
    p_external_contacts JSONB DEFAULT NULL,
    p_disciplines_profile JSONB DEFAULT '[]'::jsonb,
    p_seeking_disciplines JSONB DEFAULT '[]'::jsonb
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_full_name TEXT := btrim(COALESCE(p_full_name, ''));
    v_bio TEXT := btrim(COALESCE(p_bio, ''));
    v_favorite_photo_url TEXT := NULLIF(btrim(COALESCE(p_favorite_photo_url, '')), '');
    v_proud_photo_url TEXT := NULLIF(btrim(COALESCE(p_proud_photo_url, '')), '');
    v_proud_photo_caption TEXT := NULLIF(btrim(COALESCE(p_proud_photo_caption, '')), '');
    v_media_urls JSONB := COALESCE(p_media_urls, '[]'::jsonb);
    v_disciplines_profile JSONB := COALESCE(p_disciplines_profile, '[]'::jsonb);
    v_seeking_disciplines JSONB := COALESCE(p_seeking_disciplines, '[]'::jsonb);
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF v_full_name = '' THEN
        RAISE EXCEPTION 'El nombre no puede estar vacío.';
    END IF;

    IF p_city_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.cities_spain c WHERE c.id = p_city_id
    ) THEN
        RAISE EXCEPTION 'El municipio seleccionado no es válido.';
    END IF;

    IF jsonb_typeof(v_media_urls) <> 'array' THEN
        RAISE EXCEPTION 'media_urls debe ser un array JSON.';
    END IF;

    IF jsonb_typeof(v_disciplines_profile) <> 'array' THEN
        RAISE EXCEPTION 'disciplines_profile debe ser un array JSON.';
    END IF;

    IF jsonb_typeof(v_seeking_disciplines) <> 'array' THEN
        RAISE EXCEPTION 'seeking_disciplines debe ser un array JSON.';
    END IF;

    IF p_favorite_cultural_work IS NOT NULL AND jsonb_typeof(p_favorite_cultural_work) <> 'object' THEN
        RAISE EXCEPTION 'favorite_cultural_work debe ser un objeto JSON.';
    END IF;

    IF p_external_contacts IS NOT NULL AND jsonb_typeof(p_external_contacts) <> 'object' THEN
        RAISE EXCEPTION 'external_contacts debe ser un objeto JSON.';
    END IF;

    IF v_favorite_photo_url IS NOT NULL AND v_favorite_photo_url !~* '^https?://' THEN
        RAISE EXCEPTION 'La URL de favorite_photo_url debe comenzar por http:// o https://.';
    END IF;

    IF v_proud_photo_url IS NOT NULL AND v_proud_photo_url !~* '^https?://' THEN
        RAISE EXCEPTION 'La URL de proud_photo_url debe comenzar por http:// o https://.';
    END IF;

    INSERT INTO public.profiles (
        id,
        full_name,
        bio,
        level,
        city_id,
        instruments,
        genres,
        media_urls,
        favorite_photo_url,
        proud_photo_url,
        proud_photo_caption,
        favorite_cultural_work,
        external_contacts,
        disciplines_profile,
        seeking_disciplines,
        updated_at
    )
    VALUES (
        v_uid,
        v_full_name,
        v_bio,
        p_level,
        p_city_id,
        COALESCE(p_instruments, '{}'::public.instrument_type[]),
        COALESCE(p_genres, '{}'::public.genre_type[]),
        v_media_urls,
        v_favorite_photo_url,
        v_proud_photo_url,
        v_proud_photo_caption,
        p_favorite_cultural_work,
        p_external_contacts,
        v_disciplines_profile,
        v_seeking_disciplines,
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        bio = EXCLUDED.bio,
        level = EXCLUDED.level,
        city_id = EXCLUDED.city_id,
        instruments = EXCLUDED.instruments,
        genres = EXCLUDED.genres,
        media_urls = EXCLUDED.media_urls,
        favorite_photo_url = EXCLUDED.favorite_photo_url,
        proud_photo_url = EXCLUDED.proud_photo_url,
        proud_photo_caption = EXCLUDED.proud_photo_caption,
        favorite_cultural_work = EXCLUDED.favorite_cultural_work,
        external_contacts = EXCLUDED.external_contacts,
        disciplines_profile = EXCLUDED.disciplines_profile,
        seeking_disciplines = EXCLUDED.seeking_disciplines,
        updated_at = NOW();
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_own_profile(
    TEXT,
    TEXT,
    public.skill_level,
    INT,
    public.instrument_type[],
    public.genre_type[],
    JSONB,
    TEXT,
    TEXT,
    TEXT,
    JSONB,
    JSONB,
    JSONB,
    JSONB
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.upsert_own_profile(
    TEXT,
    TEXT,
    public.skill_level,
    INT,
    public.instrument_type[],
    public.genre_type[],
    JSONB,
    TEXT,
    TEXT,
    TEXT,
    JSONB,
    JSONB,
    JSONB,
    JSONB
) TO authenticated;

-- 3. Refrescar caché de esquema en PostgREST para exponer la nueva RPC al instante
NOTIFY pgrst, 'reload schema';
