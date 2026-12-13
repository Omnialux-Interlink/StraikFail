-- ============================================================================
-- STRAIKFAIL - ESQUEMA CONSOLIDADO DE SUPABASE (PROYECTO NUEVO / IDEMPOTENTE)
-- Ejecutable íntegramente desde cero en el SQL Editor de Supabase
-- ============================================================================

-- Habilitar extensión pgcrypto para generación de UUIDs
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. TIPOS ENUM EXACTOS
-- ============================================================================
DO $$ BEGIN
    CREATE TYPE public.skill_level AS ENUM (
        'Principiante',
        'Intermedio',
        'Avanzado',
        'Profesional'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.instrument_type AS ENUM (
        'Cantante',
        'Guitarra',
        'Batería',
        'Bajo',
        'Piano',
        'Mesa de mezclas',
        'Otro'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.genre_type AS ENUM (
        'Rock',
        'Clásica',
        'Reggaetón',
        'Rap',
        'Trap',
        'Indie',
        'Spiritual',
        'Folk'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- ============================================================================
-- 2. TABLAS RELACIONALES PRINCIPALES
-- ============================================================================

-- 2.1. Catálogo de municipios españoles (>10.000 hab.)
CREATE TABLE IF NOT EXISTS public.cities_spain (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    province TEXT NOT NULL,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    CONSTRAINT uq_cities_spain_name_province UNIQUE (name, province)
);

CREATE INDEX IF NOT EXISTS idx_cities_spain_name ON public.cities_spain (name);

-- Semilla inicial idempotente de 28 municipios españoles (>10.000 hab.)
INSERT INTO public.cities_spain (name, province, latitude, longitude) VALUES
    ('Zaragoza', 'Zaragoza', 41.6488, -0.8891),
    ('Teruel', 'Teruel', 40.3456, -1.1065),
    ('Huesca', 'Huesca', 42.1401, -0.4089),
    ('Calatayud', 'Zaragoza', 41.3535, -1.6432),
    ('Alcañiz', 'Teruel', 41.0505, -0.1332),
    ('Madrid', 'Madrid', 40.4168, -3.7038),
    ('Barcelona', 'Barcelona', 41.3874, 2.1686),
    ('Valencia', 'Valencia', 39.4699, -0.3763),
    ('Sevilla', 'Sevilla', 37.3891, -5.9845),
    ('Málaga', 'Málaga', 36.7213, -4.4214),
    ('Murcia', 'Murcia', 37.9922, -1.1307),
    ('Palma de Mallorca', 'Illes Balears', 39.5696, 2.6502),
    ('Las Palmas de Gran Canaria', 'Las Palmas', 28.1235, -15.4363),
    ('Bilbao', 'Bizkaia', 43.2630, -2.9350),
    ('Alicante', 'Alicante', 38.3452, -0.4810),
    ('Córdoba', 'Córdoba', 37.8882, -4.7794),
    ('Valladolid', 'Valladolid', 41.6523, -4.7245),
    ('Vigo', 'Pontevedra', 42.2406, -8.7207),
    ('Gijón', 'Asturias', 43.5322, -5.6611),
    ('Granada', 'Granada', 37.1773, -3.5986),
    ('Vitoria-Gasteiz', 'Álava', 42.8467, -2.6716),
    ('A Coruña', 'A Coruña', 43.3623, -8.4115),
    ('Pamplona', 'Navarra', 42.8125, -1.6458),
    ('Logroño', 'La Rioja', 42.4627, -2.4449),
    ('San Sebastián', 'Gipuzkoa', 43.3183, -1.9812),
    ('Santander', 'Cantabria', 43.4623, -3.8099),
    ('Castellón de la Plana', 'Castellón', 39.9864, -0.0513),
    ('Tarragona', 'Tarragona', 41.1189, 1.2445)
ON CONFLICT (name, province) DO NOTHING;

-- 2.2. Perfiles de usuario (1:1 con auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT,
    bio TEXT,
    level public.skill_level NULL,
    city_id INT REFERENCES public.cities_spain(id) ON DELETE SET NULL NULL,
    instruments public.instrument_type[] NOT NULL DEFAULT '{}',
    genres public.genre_type[] NOT NULL DEFAULT '{}',
    media_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
    favorite_photo_url TEXT NULL,
    proud_photo_url TEXT NULL,
    proud_photo_caption TEXT NULL,
    favorite_cultural_work JSONB NULL,
    external_contacts JSONB NULL,
    disciplines_profile JSONB NOT NULL DEFAULT '[]'::jsonb,
    seeking_disciplines JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS favorite_photo_url TEXT NULL,
    ADD COLUMN IF NOT EXISTS proud_photo_url TEXT NULL,
    ADD COLUMN IF NOT EXISTS proud_photo_caption TEXT NULL,
    ADD COLUMN IF NOT EXISTS favorite_cultural_work JSONB NULL,
    ADD COLUMN IF NOT EXISTS external_contacts JSONB NULL,
    ADD COLUMN IF NOT EXISTS disciplines_profile JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS seeking_disciplines JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_profiles_city_id ON public.profiles (city_id);
CREATE INDEX IF NOT EXISTS idx_profiles_disciplines_profile_gin
    ON public.profiles USING GIN (disciplines_profile);
CREATE INDEX IF NOT EXISTS idx_profiles_seeking_disciplines_gin
    ON public.profiles USING GIN (seeking_disciplines);

-- 2.3. Swipes (like / pass)
CREATE TABLE IF NOT EXISTS public.swipes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    swiper_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    swiped_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    direction TEXT NOT NULL CHECK (direction IN ('like', 'pass')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_swipes_pair UNIQUE (swiper_id, swiped_id),
    CONSTRAINT chk_no_self_swipe CHECK (swiper_id <> swiped_id)
);

CREATE INDEX IF NOT EXISTS idx_swipes_swiper_id ON public.swipes (swiper_id);
CREATE INDEX IF NOT EXISTS idx_swipes_swiped_id ON public.swipes (swiped_id);

-- 2.4. Straiks confirmados (tabla técnica: public.matches)
CREATE TABLE IF NOT EXISTS public.matches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user1_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    user2_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_matches_pair UNIQUE (user1_id, user2_id),
    CONSTRAINT chk_ordered_match_users CHECK (user1_id < user2_id)
);

CREATE INDEX IF NOT EXISTS idx_matches_user1 ON public.matches (user1_id);
CREATE INDEX IF NOT EXISTS idx_matches_user2 ON public.matches (user2_id);

-- 2.5. Bloqueos de usuarios (user_blocks)
CREATE TABLE IF NOT EXISTS public.user_blocks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    blocker_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    blocked_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_user_blocks_pair UNIQUE (blocker_id, blocked_id),
    CONSTRAINT chk_no_self_user_block CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS idx_user_blocks_blocker ON public.user_blocks (blocker_id);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON public.user_blocks (blocked_id);

-- ============================================================================
-- 3. TRIGGERS Y FUNCIONES PL/pgSQL
-- ============================================================================

-- 3.1. Trigger handle_new_user: Crea el perfil automáticamente tras el registro
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.profiles (
        id,
        full_name,
        bio,
        level,
        city_id,
        instruments,
        genres,
        media_urls,
        disciplines_profile,
        seeking_disciplines,
        updated_at
    )
    VALUES (
        NEW.id,
        COALESCE(
            NEW.raw_user_meta_data->>'full_name',
            NEW.raw_user_meta_data->>'name',
            split_part(NEW.email, '@', 1)
        ),
        NULL,
        NULL,
        NULL,
        '{}',
        '{}',
        '[]'::jsonb,
        '[]'::jsonb,
        '[]'::jsonb,
        NOW()
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_user();

-- 3.2. Trigger handle_new_swipe: Detecta like recíproco y crea Straik en matches (si no hay bloqueo bidireccional)
CREATE OR REPLACE FUNCTION public.handle_new_swipe()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_mutual_exists BOOLEAN;
    v_block_exists BOOLEAN;
BEGIN
    IF NEW.direction = 'like' THEN
        SELECT EXISTS (
            SELECT 1
            FROM public.user_blocks ub
            WHERE (ub.blocker_id = NEW.swiper_id AND ub.blocked_id = NEW.swiped_id)
               OR (ub.blocker_id = NEW.swiped_id AND ub.blocked_id = NEW.swiper_id)
        ) INTO v_block_exists;

        IF v_block_exists THEN
            RETURN NEW;
        END IF;

        SELECT EXISTS (
            SELECT 1
            FROM public.swipes s
            WHERE s.swiper_id = NEW.swiped_id
              AND s.swiped_id = NEW.swiper_id
              AND s.direction = 'like'
        ) INTO v_mutual_exists;

        IF v_mutual_exists THEN
            INSERT INTO public.matches (user1_id, user2_id, created_at)
            VALUES (
                LEAST(NEW.swiper_id, NEW.swiped_id),
                GREATEST(NEW.swiper_id, NEW.swiped_id),
                NOW()
            )
            ON CONFLICT (user1_id, user2_id) DO NOTHING;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_swipe_created ON public.swipes;
CREATE TRIGGER on_swipe_created
    AFTER INSERT OR UPDATE ON public.swipes
    FOR EACH ROW
    WHEN (NEW.direction = 'like')
    EXECUTE FUNCTION public.handle_new_swipe();

-- 3.2b. Trigger de limpieza automática de Straiks al registrar un bloqueo en user_blocks
CREATE OR REPLACE FUNCTION public.handle_new_user_block()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    DELETE FROM public.matches
    WHERE user1_id = LEAST(NEW.blocker_id, NEW.blocked_id)
      AND user2_id = GREATEST(NEW.blocker_id, NEW.blocked_id);

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_user_block_created ON public.user_blocks;
CREATE TRIGGER on_user_block_created
    AFTER INSERT ON public.user_blocks
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_user_block();

-- 3.3. Helper de coincidencia jerárquica de disciplinas (ID exacto, comodín any-<rama>, branchPath y respaldo musical)
CREATE OR REPLACE FUNCTION public.profile_matches_discipline_criterion(
    p_profile_disciplines JSONB,
    p_profile_instruments public.instrument_type[],
    p_profile_level public.skill_level,
    p_criterion JSONB
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
    v_crit_id TEXT;
    v_crit_level TEXT;
    v_crit_path JSONB;
BEGIN
    IF p_criterion IS NULL OR jsonb_typeof(p_criterion) <> 'object' THEN
        RETURN FALSE;
    END IF;

    v_crit_id := btrim(COALESCE(p_criterion->>'id', ''));
    IF v_crit_id = '' THEN
        RETURN FALSE;
    END IF;

    v_crit_level := NULLIF(btrim(COALESCE(p_criterion->>'level', '')), '');
    IF v_crit_level = 'Cualquiera' THEN
        v_crit_level := NULL;
    END IF;

    v_crit_path := CASE
        WHEN jsonb_typeof(p_criterion->'branchPath') = 'array'
             AND jsonb_array_length(p_criterion->'branchPath') > 0
            THEN p_criterion->'branchPath'
        ELSE NULL
    END;

    -- 1. Coincidencia directa sobre JSONB disciplines_profile (incluye comodines any-<rama> y rutas jerárquicas)
    IF p_profile_disciplines IS NOT NULL
       AND jsonb_typeof(p_profile_disciplines) = 'array'
       AND jsonb_array_length(p_profile_disciplines) > 0 THEN
        IF EXISTS (
            SELECT 1
            FROM jsonb_array_elements(p_profile_disciplines) AS cand
            WHERE (
                cand->>'id' = v_crit_id
                OR (
                    v_crit_id LIKE 'any-%'
                    AND (
                        cand->>'id' = substring(v_crit_id FROM 5)
                        OR cand->>'id' LIKE (substring(v_crit_id FROM 5) || '-%')
                        OR (
                            v_crit_path IS NOT NULL
                            AND jsonb_typeof(cand->'branchPath') = 'array'
                            AND (cand->'branchPath') @> v_crit_path
                        )
                    )
                )
                OR (
                    cand->>'id' LIKE 'any-%'
                    AND (
                        v_crit_id = substring(cand->>'id' FROM 5)
                        OR v_crit_id LIKE (substring(cand->>'id' FROM 5) || '-%')
                        OR (
                            v_crit_path IS NOT NULL
                            AND jsonb_typeof(cand->'branchPath') = 'array'
                            AND jsonb_array_length(cand->'branchPath') > 0
                            AND v_crit_path @> (cand->'branchPath')
                        )
                    )
                )
            )
            AND (
                v_crit_level IS NULL
                OR cand->>'level' = v_crit_level
                OR (v_crit_level = 'Avanzado' AND cand->>'level' = 'Profesional')
            )
        ) THEN
            RETURN TRUE;
        END IF;
    END IF;

    -- 2. Respaldo compatible con perfiles musicales sin disciplines_profile poblado
    IF (
        p_profile_disciplines IS NULL
        OR jsonb_typeof(p_profile_disciplines) <> 'array'
        OR jsonb_array_length(p_profile_disciplines) = 0
    ) AND cardinality(COALESCE(p_profile_instruments, '{}'::public.instrument_type[])) > 0 THEN
        IF v_crit_level IS NULL
           OR p_profile_level::text = v_crit_level
           OR (v_crit_level = 'Avanzado' AND p_profile_level::text = 'Profesional') THEN
            IF v_crit_id = 'any-musica' THEN
                RETURN TRUE;
            ELSIF v_crit_id IN ('musica-guitarra', 'musica-acustica-jam')
                  AND 'Guitarra'::public.instrument_type = ANY(p_profile_instruments) THEN
                RETURN TRUE;
            ELSIF v_crit_id = 'musica-bajo'
                  AND 'Bajo'::public.instrument_type = ANY(p_profile_instruments) THEN
                RETURN TRUE;
            ELSIF v_crit_id = 'musica-bateria'
                  AND 'Batería'::public.instrument_type = ANY(p_profile_instruments) THEN
                RETURN TRUE;
            ELSIF v_crit_id IN ('musica-piano', 'musica-sintetizadores')
                  AND 'Piano'::public.instrument_type = ANY(p_profile_instruments) THEN
                RETURN TRUE;
            ELSIF v_crit_id IN ('any-musica-canto-coro', 'musica-canto-solista', 'musica-coro', 'musica-rap-freestyle')
                  AND 'Cantante'::public.instrument_type = ANY(p_profile_instruments) THEN
                RETURN TRUE;
            ELSIF (
                v_crit_id IN ('any-musica-produccion-mezcla', 'musica-produccion-musical', 'musica-mezcla-mastering', 'any-musica-dj')
                OR v_crit_id LIKE 'musica-dj-%'
            ) AND 'Mesa de mezclas'::public.instrument_type = ANY(p_profile_instruments) THEN
                RETURN TRUE;
            END IF;
        END IF;
    END IF;

    RETURN FALSE;
END;
$$;

-- 3.3b. RPC get_discovery_feed: Distancia Haversine + búsqueda nacional explícita + filtrado por disciplinas, nivel, instrumentos y géneros + priorización por "Qué busco" (SIN GPS)
DROP FUNCTION IF EXISTS public.get_discovery_feed(DOUBLE PRECISION, INT);
DROP FUNCTION IF EXISTS public.get_discovery_feed(DOUBLE PRECISION, INT, public.instrument_type[], public.genre_type[]);
DROP FUNCTION IF EXISTS public.get_discovery_feed(DOUBLE PRECISION, INT, public.instrument_type[], public.genre_type[], JSONB, TEXT);
DROP FUNCTION IF EXISTS public.get_discovery_feed(DOUBLE PRECISION, INT, public.instrument_type[], public.genre_type[], JSONB, TEXT, BOOLEAN);

CREATE OR REPLACE FUNCTION public.get_discovery_feed(
    p_radius_km DOUBLE PRECISION DEFAULT NULL,
    p_limit INT DEFAULT 10,
    p_instruments public.instrument_type[] DEFAULT NULL,
    p_genres public.genre_type[] DEFAULT NULL,
    p_disciplines JSONB DEFAULT NULL,
    p_level TEXT DEFAULT NULL,
    p_all_spain BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    id UUID,
    full_name TEXT,
    bio TEXT,
    level public.skill_level,
    city_id INT,
    city_name TEXT,
    province TEXT,
    instruments public.instrument_type[],
    genres public.genre_type[],
    media_urls JSONB,
    disciplines_profile JSONB,
    seeking_disciplines JSONB,
    distance_km NUMERIC(6, 1)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_user_lat DOUBLE PRECISION;
    v_user_lon DOUBLE PRECISION;
    v_user_seeking JSONB := '[]'::jsonb;
    v_has_disciplines_filter BOOLEAN := (
        p_disciplines IS NOT NULL
        AND jsonb_typeof(p_disciplines) = 'array'
        AND jsonb_array_length(p_disciplines) > 0
    );
    v_clean_level TEXT := NULLIF(btrim(COALESCE(p_level, '')), '');
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF v_clean_level = 'Cualquiera' THEN
        v_clean_level := NULL;
    END IF;

    -- Obtener coordenadas de la ciudad y preferencias "Qué busco" del usuario autenticado
    SELECT c.latitude, c.longitude, COALESCE(p.seeking_disciplines, '[]'::jsonb)
    INTO v_user_lat, v_user_lon, v_user_seeking
    FROM public.profiles p
    INNER JOIN public.cities_spain c ON c.id = p.city_id
    WHERE p.id = v_user_id;

    -- Si el usuario no tiene ciudad configurada, devuelve conjunto vacío
    IF v_user_lat IS NULL OR v_user_lon IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    WITH candidate_distances AS (
        SELECT
            p.id,
            p.full_name,
            p.bio,
            p.level,
            p.city_id,
            c.name AS city_name,
            c.province,
            p.instruments,
            p.genres,
            p.media_urls,
            COALESCE(p.disciplines_profile, '[]'::jsonb) AS disciplines_profile,
            COALESCE(p.seeking_disciplines, '[]'::jsonb) AS seeking_disciplines,
            -- Puntuación de afinidad respecto a las preferencias "Qué busco" del usuario actual
            CASE
                WHEN jsonb_typeof(v_user_seeking) = 'array'
                     AND jsonb_array_length(v_user_seeking) > 0 THEN (
                    SELECT COUNT(*)::INT
                    FROM jsonb_array_elements(v_user_seeking) AS seek_crit
                    WHERE public.profile_matches_discipline_criterion(
                        p.disciplines_profile,
                        p.instruments,
                        p.level,
                        seek_crit
                    )
                )
                ELSE 0
            END AS affinity_score,
            -- Fórmula de Haversine en kilómetros (Radio medio terrestre R = 6371.0 km)
            (
                6371.0 * 2.0 * ASIN(
                    SQRT(
                        POWER(SIN(RADIANS(c.latitude - v_user_lat) / 2.0), 2) +
                        COS(RADIANS(v_user_lat)) * COS(RADIANS(c.latitude)) *
                        POWER(SIN(RADIANS(c.longitude - v_user_lon) / 2.0), 2)
                    )
                )
            ) AS raw_distance_km
        FROM public.profiles p
        INNER JOIN public.cities_spain c ON c.id = p.city_id
        WHERE p.id <> v_user_id
          AND p.city_id IS NOT NULL
          AND (
              cardinality(p.instruments) > 0
              OR (
                  jsonb_typeof(p.disciplines_profile) = 'array'
                  AND jsonb_array_length(p.disciplines_profile) > 0
              )
          )
          -- Filtrado opcional por instrumentos seleccionados
          AND (
              p_instruments IS NULL
              OR cardinality(p_instruments) = 0
              OR p.instruments && p_instruments
          )
          -- Filtrado opcional por géneros musicales seleccionados
          AND (
              p_genres IS NULL
              OR cardinality(p_genres) = 0
              OR p.genres && p_genres
          )
          -- Filtrado opcional por disciplinas jerárquicas y su nivel
          AND (
              NOT v_has_disciplines_filter
              OR EXISTS (
                  SELECT 1
                  FROM jsonb_array_elements(p_disciplines) AS filt_crit
                  WHERE public.profile_matches_discipline_criterion(
                      p.disciplines_profile,
                      p.instruments,
                      p.level,
                      filt_crit
                  )
              )
          )
          -- Filtrado opcional por nivel general
          AND (
              v_clean_level IS NULL
              OR p.level::text = v_clean_level
              OR (v_clean_level = 'Avanzado' AND p.level::text = 'Profesional')
              OR (
                  jsonb_typeof(p.disciplines_profile) = 'array'
                  AND EXISTS (
                      SELECT 1
                      FROM jsonb_array_elements(p.disciplines_profile) AS d_elem
                      WHERE d_elem->>'level' = v_clean_level
                         OR (v_clean_level = 'Avanzado' AND d_elem->>'level' = 'Profesional')
                  )
              )
          )
          -- Excluir perfiles ya evaluados en swipes por el usuario actual
          AND NOT EXISTS (
              SELECT 1
              FROM public.swipes s
              WHERE s.swiper_id = v_user_id
                AND s.swiped_id = p.id
          )
          -- Excluir perfiles bloqueados bidireccionalmente en user_blocks
          AND NOT EXISTS (
              SELECT 1
              FROM public.user_blocks ub
              WHERE (ub.blocker_id = v_user_id AND ub.blocked_id = p.id)
                 OR (ub.blocker_id = p.id AND ub.blocked_id = v_user_id)
          )
    )
    SELECT
        cd.id,
        cd.full_name,
        cd.bio,
        cd.level,
        cd.city_id,
        cd.city_name,
        cd.province,
        cd.instruments,
        cd.genres,
        cd.media_urls,
        cd.disciplines_profile,
        cd.seeking_disciplines,
        ROUND(cd.raw_distance_km::numeric, 1) AS distance_km
    FROM candidate_distances cd
    WHERE COALESCE(p_all_spain, FALSE)
       OR p_radius_km IS NULL
       OR cd.raw_distance_km <= p_radius_km
    ORDER BY
        (CASE WHEN cd.affinity_score > 0 THEN 0 ELSE 1 END) ASC,
        cd.affinity_score DESC,
        cd.raw_distance_km ASC,
        cd.id ASC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 10), 100));
END;
$$;

-- 3.4. RPC delete_own_account: Eliminación definitiva de la cuenta propia (CASCADE)
CREATE OR REPLACE FUNCTION public.delete_own_account()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Debes iniciar sesión para eliminar tu cuenta.';
    END IF;

    -- Eliminar objetos del usuario en Supabase Storage antes de borrar auth.users
    DELETE FROM storage.objects
    WHERE bucket_id = 'profile-media'
      AND (storage.foldername(name))[1] = v_uid::text;

    -- Eliminar usuario de auth.users (propaga ON DELETE CASCADE a todas las tablas)
    DELETE FROM auth.users
    WHERE id = v_uid;
END;
$$;

-- ============================================================================
-- 4. SEGURIDAD ROW LEVEL SECURITY (RLS) DE TABLAS PRINCIPALES
-- ============================================================================

ALTER TABLE public.cities_spain ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.swipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;

-- Políticas cities_spain (lectura pública/autenticada para el buscador de ciudad)
DROP POLICY IF EXISTS "Cities readable by everyone" ON public.cities_spain;
CREATE POLICY "Cities readable by everyone"
    ON public.cities_spain FOR SELECT
    TO anon, authenticated
    USING (true);

-- Políticas profiles (visibles para autenticados sin bloqueo bidireccional; editables solo por su dueño)
DROP POLICY IF EXISTS "Profiles viewable by authenticated users" ON public.profiles;
CREATE POLICY "Profiles viewable by authenticated users"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (
        auth.uid() = id
        OR NOT EXISTS (
            SELECT 1 FROM public.user_blocks ub
            WHERE (ub.blocker_id = auth.uid() AND ub.blocked_id = profiles.id)
               OR (ub.blocker_id = profiles.id AND ub.blocked_id = auth.uid())
        )
    );

-- Protección a nivel de columna: `external_contacts` NO es legible vía SELECT directo sobre public.profiles
REVOKE SELECT ON public.profiles FROM anon, authenticated;
GRANT SELECT (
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
    disciplines_profile,
    seeking_disciplines,
    updated_at
) ON public.profiles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.profiles TO authenticated;

-- RPC segura para que el usuario autenticado lea únicamente sus propios contactos externos en el editor de perfil
CREATE OR REPLACE FUNCTION public.get_own_external_contacts()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_contacts JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    SELECT p.external_contacts
    INTO v_contacts
    FROM public.profiles p
    WHERE p.id = v_uid;

    RETURN v_contacts;
END;
$$;

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
    ON public.profiles FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
    ON public.profiles FOR UPDATE
    TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can delete own profile" ON public.profiles;
CREATE POLICY "Users can delete own profile"
    ON public.profiles FOR DELETE
    TO authenticated
    USING (auth.uid() = id);

-- Políticas swipes (privados del autor del swipe; incluye UPDATE para upsert seguro)
DROP POLICY IF EXISTS "Users can view own swipes" ON public.swipes;
CREATE POLICY "Users can view own swipes"
    ON public.swipes FOR SELECT
    TO authenticated
    USING (auth.uid() = swiper_id);

DROP POLICY IF EXISTS "Users can create own swipes" ON public.swipes;
CREATE POLICY "Users can create own swipes"
    ON public.swipes FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = swiper_id);

DROP POLICY IF EXISTS "Users can update own swipes" ON public.swipes;
CREATE POLICY "Users can update own swipes"
    ON public.swipes FOR UPDATE
    TO authenticated
    USING (auth.uid() = swiper_id)
    WITH CHECK (auth.uid() = swiper_id);

-- Políticas matches (accesibles y eliminables solo por user1_id o user2_id, excluyendo bloqueos bidireccionales)
DROP POLICY IF EXISTS "Users can view own matches" ON public.matches;
CREATE POLICY "Users can view own matches"
    ON public.matches FOR SELECT
    TO authenticated
    USING (
        (auth.uid() = user1_id OR auth.uid() = user2_id)
        AND NOT EXISTS (
            SELECT 1 FROM public.user_blocks ub
            WHERE (ub.blocker_id = matches.user1_id AND ub.blocked_id = matches.user2_id)
               OR (ub.blocker_id = matches.user2_id AND ub.blocked_id = matches.user1_id)
        )
    );

DROP POLICY IF EXISTS "Users can delete own matches" ON public.matches;
CREATE POLICY "Users can delete own matches"
    ON public.matches FOR DELETE
    TO authenticated
    USING (auth.uid() = user1_id OR auth.uid() = user2_id);

-- Políticas user_blocks (tabla principal de bloqueos: gestión propia y lectura bidireccional)
DROP POLICY IF EXISTS "Users can view blocks involving them" ON public.user_blocks;
CREATE POLICY "Users can view blocks involving them"
    ON public.user_blocks FOR SELECT
    TO authenticated
    USING (auth.uid() = blocker_id OR auth.uid() = blocked_id);

DROP POLICY IF EXISTS "Users can insert own user_blocks" ON public.user_blocks;
CREATE POLICY "Users can insert own user_blocks"
    ON public.user_blocks FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = blocker_id AND blocker_id <> blocked_id);

DROP POLICY IF EXISTS "Users can update own user_blocks" ON public.user_blocks;
CREATE POLICY "Users can update own user_blocks"
    ON public.user_blocks FOR UPDATE
    TO authenticated
    USING (auth.uid() = blocker_id)
    WITH CHECK (auth.uid() = blocker_id AND blocker_id <> blocked_id);

DROP POLICY IF EXISTS "Users can delete own user_blocks" ON public.user_blocks;
CREATE POLICY "Users can delete own user_blocks"
    ON public.user_blocks FOR DELETE
    TO authenticated
    USING (auth.uid() = blocker_id);

-- ============================================================================
-- 5. BUCKET PÚBLICO 'profile-media' EN SUPABASE STORAGE Y POLÍTICAS RLS
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'profile-media',
    'profile-media',
    true,
    15728640, -- 15 MB en bytes
    ARRAY[
        'image/jpeg', 'image/png', 'image/webp', 'image/gif',
        'video/mp4', 'video/webm', 'video/quicktime',
        'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/ogg', 'audio/aac', 'audio/mp4'
    ]
)
ON CONFLICT (id) DO UPDATE SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Lectura pública de archivos multimedia del perfil
DROP POLICY IF EXISTS "Public read access for profile-media" ON storage.objects;
CREATE POLICY "Public read access for profile-media"
    ON storage.objects FOR SELECT
    TO public
    USING (bucket_id = 'profile-media');

-- Subida (INSERT) restringida exclusivamente a la carpeta {auth.uid()}/
DROP POLICY IF EXISTS "Authenticated users upload to own folder" ON storage.objects;
CREATE POLICY "Authenticated users upload to own folder"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'profile-media'
        AND (storage.foldername(name))[1] = auth.uid()::text
    );

-- Actualización (UPDATE) restringida a la carpeta {auth.uid()}/
DROP POLICY IF EXISTS "Authenticated users update own folder" ON storage.objects;
CREATE POLICY "Authenticated users update own folder"
    ON storage.objects FOR UPDATE
    TO authenticated
    USING (
        bucket_id = 'profile-media'
        AND (storage.foldername(name))[1] = auth.uid()::text
    );

-- Borrado (DELETE) restringido exclusivamente a la carpeta {auth.uid()}/
DROP POLICY IF EXISTS "Authenticated users delete from own folder" ON storage.objects;
CREATE POLICY "Authenticated users delete from own folder"
    ON storage.objects FOR DELETE
    TO authenticated
    USING (
        bucket_id = 'profile-media'
        AND (storage.foldername(name))[1] = auth.uid()::text
    );

-- ============================================================================
-- 6. EXPERIENCIA COMPARTIDA DE 5 ETAPAS POR STRAIK
-- ============================================================================

-- 6.1. Estado compartido y progreso de las 5 etapas por match_id (sin datos secretos antes de revelarse)
CREATE TABLE IF NOT EXISTS public.straik_experiences (
    match_id UUID PRIMARY KEY REFERENCES public.matches(id) ON DELETE CASCADE,
    seed TEXT NOT NULL,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    current_stage SMALLINT NOT NULL DEFAULT 1 CHECK (current_stage BETWEEN 1 AND 5),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
    stage_results JSONB NOT NULL DEFAULT '{}'::jsonb,
    unlocked_rewards JSONB NOT NULL DEFAULT '[]'::jsonb,
    plan_ready_by JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.straik_experiences
    ADD COLUMN IF NOT EXISTS plan_ready_by JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_straik_experiences_status
    ON public.straik_experiences (status);

-- 6.2. Secretos privados por jugador y etapa (invisibles para el compañero hasta is_revealed = TRUE)
CREATE TABLE IF NOT EXISTS public.straik_stage_secrets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
    stage_number SMALLINT NOT NULL CHECK (stage_number BETWEEN 1 AND 5),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    secret_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_locked BOOLEAN NOT NULL DEFAULT FALSE,
    is_revealed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_straik_stage_secrets_pair UNIQUE (match_id, stage_number, user_id)
);

CREATE INDEX IF NOT EXISTS idx_straik_stage_secrets_match_stage
    ON public.straik_stage_secrets (match_id, stage_number);

-- 6.3. Propuesta personalizada de plan por Straik concreto (match_id, author_user_id)
-- Privada hasta desbloquearse tras la Etapa 4; independiente para cada Straik y sin contaminar el perfil global
CREATE TABLE IF NOT EXISTS public.straik_plan_proposals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
    author_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    plan_text TEXT NOT NULL CHECK (char_length(trim(plan_text)) > 0 AND char_length(plan_text) <= 240),
    is_revealed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_straik_plan_proposals_pair UNIQUE (match_id, author_user_id)
);

CREATE INDEX IF NOT EXISTS idx_straik_plan_proposals_match
    ON public.straik_plan_proposals (match_id);

-- 6.4. RPC segura para revelar una etapa solo a los participantes del Straik
CREATE OR REPLACE FUNCTION public.reveal_straik_stage(
    p_match_id UUID,
    p_stage_number SMALLINT,
    p_allow_partial BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    user_id UUID,
    secret_payload JSONB,
    is_locked BOOLEAN,
    is_revealed BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_is_participant BOOLEAN;
    v_locked_count INT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF p_stage_number < 1 OR p_stage_number > 5 THEN
        RAISE EXCEPTION 'Etapa inválida';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.matches m
        WHERE m.id = p_match_id
          AND (m.user1_id = v_uid OR m.user2_id = v_uid)
          AND NOT EXISTS (
              SELECT 1 FROM public.user_blocks ub
              WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                 OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
          )
    ) INTO v_is_participant;

    IF NOT v_is_participant THEN
        RAISE EXCEPTION 'No autorizado para este Straik';
    END IF;

    SELECT COUNT(*)
    INTO v_locked_count
    FROM public.straik_stage_secrets s
    WHERE s.match_id = p_match_id
      AND s.stage_number = p_stage_number
      AND s.is_locked = TRUE;

    IF v_locked_count >= 2 OR p_allow_partial THEN
        UPDATE public.straik_stage_secrets
        SET is_revealed = TRUE,
            updated_at = NOW()
        WHERE match_id = p_match_id
          AND stage_number = p_stage_number
          AND (is_locked = TRUE OR user_id = v_uid);
    END IF;

    RETURN QUERY
    SELECT s.user_id, s.secret_payload, s.is_locked, s.is_revealed
    FROM public.straik_stage_secrets s
    WHERE s.match_id = p_match_id
      AND s.stage_number = p_stage_number
      AND (s.user_id = v_uid OR s.is_revealed = TRUE);
END;
$$;

-- 6.5. RPC segura para revelar y consultar las propuestas de plan de un Straik tras la Etapa 4
CREATE OR REPLACE FUNCTION public.reveal_straik_plan_proposals(
    p_match_id UUID
)
RETURNS TABLE (
    match_id UUID,
    author_user_id UUID,
    plan_text TEXT,
    is_revealed BOOLEAN,
    updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_is_participant BOOLEAN;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.matches m
        WHERE m.id = p_match_id
          AND (m.user1_id = v_uid OR m.user2_id = v_uid)
          AND NOT EXISTS (
              SELECT 1 FROM public.user_blocks ub
              WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                 OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
          )
    ) INTO v_is_participant;

    IF NOT v_is_participant THEN
        RAISE EXCEPTION 'No autorizado para este Straik';
    END IF;

    -- Solo desbloquear las propuestas de plan si la Etapa 4 ya está marcada como resuelta en straik_experiences
    IF EXISTS (
        SELECT 1
        FROM public.straik_experiences e
        WHERE e.match_id = p_match_id
          AND COALESCE((e.stage_results -> '4' ->> 'revealed')::boolean, FALSE) = TRUE
    ) THEN
        UPDATE public.straik_plan_proposals p
        SET is_revealed = TRUE,
            updated_at = NOW()
        WHERE p.match_id = p_match_id;
    END IF;

    RETURN QUERY
    SELECT p.match_id, p.author_user_id, p.plan_text, p.is_revealed, p.updated_at
    FROM public.straik_plan_proposals p
    WHERE p.match_id = p_match_id
      AND (p.author_user_id = v_uid OR p.is_revealed = TRUE);
END;
$$;

-- 6.5b. RPC segura para leer contactos externos del Straik SOLO tras completar/revelar la Etapa 5
CREATE OR REPLACE FUNCTION public.get_straik_unlocked_contacts(
    p_match_id UUID
)
RETURNS TABLE (
    user_id UUID,
    external_contacts JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_user1 UUID;
    v_user2 UUID;
    v_stage5_unlocked BOOLEAN;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    SELECT m.user1_id, m.user2_id
    INTO v_user1, v_user2
    FROM public.matches m
    WHERE m.id = p_match_id
      AND (m.user1_id = v_uid OR m.user2_id = v_uid)
      AND NOT EXISTS (
          SELECT 1 FROM public.user_blocks ub
          WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
             OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
      );

    IF v_user1 IS NULL THEN
        RAISE EXCEPTION 'No autorizado para este Straik';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.straik_experiences e
        WHERE e.match_id = p_match_id
          AND (
              e.status = 'completed'
              OR COALESCE((e.stage_results -> '5' ->> 'revealed')::boolean, FALSE) = TRUE
          )
    ) INTO v_stage5_unlocked;

    IF NOT v_stage5_unlocked THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT p.id AS user_id, p.external_contacts
    FROM public.profiles p
    WHERE p.id IN (v_user1, v_user2)
      AND p.external_contacts IS NOT NULL;
END;
$$;

-- 6.5c. RPC atómica para marcar `plan_ready_by[auth.uid()] = true` sin sobrescribir cambios concurrentes
CREATE OR REPLACE FUNCTION public.mark_straik_plan_ready(
    p_match_id UUID
)
RETURNS public.straik_experiences
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_is_participant BOOLEAN;
    v_row public.straik_experiences;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.matches m
        WHERE m.id = p_match_id
          AND (m.user1_id = v_uid OR m.user2_id = v_uid)
          AND NOT EXISTS (
              SELECT 1 FROM public.user_blocks ub
              WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                 OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
          )
    ) INTO v_is_participant;

    IF NOT v_is_participant THEN
        RAISE EXCEPTION 'No autorizado para este Straik';
    END IF;

    UPDATE public.straik_experiences e
    SET plan_ready_by = COALESCE(e.plan_ready_by, '{}'::jsonb) || jsonb_build_object(v_uid::text, TRUE),
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    IF v_row.match_id IS NULL THEN
        RAISE EXCEPTION 'Experiencia del Straik no encontrada';
    END IF;

    RETURN v_row;
END;
$$;

-- 6.5d. RPC atómica con bloqueo de fila (FOR UPDATE) para fusionar cambios de una etapa sin pisar `plan_ready_by` ni jugadas concurrentes
CREATE OR REPLACE FUNCTION public.patch_straik_stage_result(
    p_match_id UUID,
    p_stage_number SMALLINT,
    p_stage_result JSONB,
    p_reward JSONB DEFAULT NULL,
    p_mark_completed BOOLEAN DEFAULT FALSE
)
RETURNS public.straik_experiences
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_user1 UUID;
    v_user2 UUID;
    v_row public.straik_experiences;
    v_stage_key TEXT := p_stage_number::text;
    v_existing_stage JSONB;
    v_merged_stage JSONB;
    v_existing_game JSONB;
    v_incoming_game JSONB;
    v_merged_named_by JSONB;
    v_existing_choice JSONB;
    v_incoming_choice JSONB;
    v_merged_p1 JSONB;
    v_merged_p2 JSONB;
    v_existing_phase_rank INT;
    v_incoming_phase_rank INT;
    v_next_rewards JSONB;
    v_next_status TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF p_stage_number < 1 OR p_stage_number > 5 THEN
        RAISE EXCEPTION 'Etapa inválida';
    END IF;

    IF p_stage_result IS NULL OR jsonb_typeof(p_stage_result) <> 'object' THEN
        RAISE EXCEPTION 'Payload de etapa inválido';
    END IF;

    SELECT m.user1_id, m.user2_id
    INTO v_user1, v_user2
    FROM public.matches m
    WHERE m.id = p_match_id
      AND (m.user1_id = v_uid OR m.user2_id = v_uid)
      AND NOT EXISTS (
          SELECT 1 FROM public.user_blocks ub
          WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
             OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
      );

    IF v_user1 IS NULL THEN
        RAISE EXCEPTION 'No autorizado para este Straik';
    END IF;

    SELECT *
    INTO v_row
    FROM public.straik_experiences e
    WHERE e.match_id = p_match_id
    FOR UPDATE;

    IF v_row.match_id IS NULL THEN
        RAISE EXCEPTION 'Experiencia del Straik no encontrada';
    END IF;

    v_existing_stage := COALESCE(v_row.stage_results -> v_stage_key, '{}'::jsonb);

    -- Si la etapa ya estaba revelada en base de datos, evitar que una escritura concurrente rezagada la deshaga
    IF COALESCE((v_existing_stage ->> 'revealed')::boolean, FALSE) = TRUE THEN
        v_merged_stage := v_existing_stage;
    ELSE
        v_merged_stage := v_existing_stage || p_stage_result;

        -- Fusionar submitted_by de ambos participantes sin perder envíos simultáneos
        v_merged_stage := jsonb_set(
            v_merged_stage,
            '{submitted_by}',
            COALESCE(v_existing_stage -> 'submitted_by', '{}'::jsonb)
                || COALESCE(p_stage_result -> 'submitted_by', '{}'::jsonb),
            TRUE
        );

        -- Fusión concurrente segura para Etapa 1 (namedBy y arranque a 'playing' cuando ambos han nombrado)
        IF p_stage_number = 1
           AND jsonb_typeof(v_existing_stage -> 'game_state') = 'object'
           AND jsonb_typeof(p_stage_result -> 'game_state') = 'object' THEN
            v_existing_game := v_existing_stage -> 'game_state';
            v_incoming_game := p_stage_result -> 'game_state';
            v_merged_named_by :=
                COALESCE(v_existing_game -> 'namedBy', '{}'::jsonb)
                || COALESCE(v_incoming_game -> 'namedBy', '{}'::jsonb);
            v_incoming_game := jsonb_set(v_incoming_game, '{namedBy}', v_merged_named_by, TRUE);

            IF COALESCE(v_incoming_game ->> 'phase', '') = 'naming'
               AND COALESCE((v_merged_named_by ->> v_user1::text)::boolean, FALSE) = TRUE
               AND COALESCE((v_merged_named_by ->> v_user2::text)::boolean, FALSE) = TRUE THEN
                v_incoming_game := jsonb_set(v_incoming_game, '{phase}', '"playing"'::jsonb, TRUE);
            ELSIF COALESCE(v_existing_game ->> 'phase', '') IN ('playing', 'finished')
                  AND COALESCE(v_incoming_game ->> 'phase', '') = 'naming' THEN
                v_incoming_game := v_existing_game || jsonb_build_object('namedBy', v_merged_named_by);
            END IF;

            v_merged_stage := jsonb_set(v_merged_stage, '{game_state}', v_incoming_game, TRUE);
        END IF;

        -- Fusión concurrente segura para Etapas 4 y 5 (phase1SubmittedBy, phase2SubmittedBy y avance monótono de fase)
        IF p_stage_number IN (4, 5)
           AND jsonb_typeof(v_existing_stage -> 'shared_choice_state') = 'object'
           AND jsonb_typeof(p_stage_result -> 'shared_choice_state') = 'object' THEN
            v_existing_choice := v_existing_stage -> 'shared_choice_state';
            v_incoming_choice := p_stage_result -> 'shared_choice_state';

            v_existing_phase_rank := CASE COALESCE(v_existing_choice ->> 'phase', 'pick_two')
                WHEN 'resolved' THEN 3
                WHEN 'tiebreak_one' THEN 2
                ELSE 1
            END;
            v_incoming_phase_rank := CASE COALESCE(v_incoming_choice ->> 'phase', 'pick_two')
                WHEN 'resolved' THEN 3
                WHEN 'tiebreak_one' THEN 2
                ELSE 1
            END;

            v_merged_p1 :=
                COALESCE(v_existing_choice -> 'phase1SubmittedBy', '{}'::jsonb)
                || COALESCE(v_incoming_choice -> 'phase1SubmittedBy', '{}'::jsonb);
            v_merged_p2 :=
                COALESCE(v_existing_choice -> 'phase2SubmittedBy', '{}'::jsonb)
                || COALESCE(v_incoming_choice -> 'phase2SubmittedBy', '{}'::jsonb);

            IF v_existing_phase_rank > v_incoming_phase_rank THEN
                v_incoming_choice := v_existing_choice;
            END IF;

            v_incoming_choice := jsonb_set(v_incoming_choice, '{phase1SubmittedBy}', v_merged_p1, TRUE);
            v_incoming_choice := jsonb_set(v_incoming_choice, '{phase2SubmittedBy}', v_merged_p2, TRUE);

            v_merged_stage := jsonb_set(v_merged_stage, '{shared_choice_state}', v_incoming_choice, TRUE);
        END IF;
    END IF;

    -- Fusionar recompensa de la etapa sin sobrescribir recompensas de otras etapas
    v_next_rewards := COALESCE(v_row.unlocked_rewards, '[]'::jsonb);
    IF p_reward IS NOT NULL AND jsonb_typeof(p_reward) = 'object' THEN
        SELECT COALESCE(jsonb_agg(elem ORDER BY COALESCE((elem ->> 'stage')::int, 0)), '[]'::jsonb)
        INTO v_next_rewards
        FROM (
            SELECT elem
            FROM jsonb_array_elements(v_next_rewards) AS elem
            WHERE COALESCE((elem ->> 'stage')::int, -1) <> p_stage_number
            UNION ALL
            SELECT p_reward
        ) AS combined;
    END IF;

    v_next_status := CASE
        WHEN v_row.status = 'completed' OR p_mark_completed THEN 'completed'
        ELSE v_row.status
    END;

    UPDATE public.straik_experiences e
    SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY[v_stage_key], v_merged_stage, TRUE),
        unlocked_rewards = v_next_rewards,
        status = v_next_status,
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

-- 6.5e. RPC atómica para avanzar `current_stage` de forma monótona sin sobrescribir otros campos
CREATE OR REPLACE FUNCTION public.advance_straik_stage(
    p_match_id UUID,
    p_from_stage SMALLINT
)
RETURNS public.straik_experiences
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_is_participant BOOLEAN;
    v_row public.straik_experiences;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF p_from_stage < 1 OR p_from_stage > 5 THEN
        RAISE EXCEPTION 'Etapa inválida';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.matches m
        WHERE m.id = p_match_id
          AND (m.user1_id = v_uid OR m.user2_id = v_uid)
          AND NOT EXISTS (
              SELECT 1 FROM public.user_blocks ub
              WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                 OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
          )
    ) INTO v_is_participant;

    IF NOT v_is_participant THEN
        RAISE EXCEPTION 'No autorizado para este Straik';
    END IF;

    UPDATE public.straik_experiences e
    SET current_stage = CASE
            WHEN p_from_stage >= 5 THEN 5
            ELSE GREATEST(e.current_stage, LEAST(5, p_from_stage + 1))::smallint
        END,
        status = CASE
            WHEN p_from_stage >= 5 OR e.status = 'completed' THEN 'completed'
            ELSE 'active'
        END,
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    IF v_row.match_id IS NULL THEN
        RAISE EXCEPTION 'Experiencia del Straik no encontrada';
    END IF;

    RETURN v_row;
END;
$$;

-- 6.6. RLS estricta para straik_experiences, straik_stage_secrets y straik_plan_proposals (con validación de bloqueos en todas las políticas)
ALTER TABLE public.straik_experiences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.straik_stage_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.straik_plan_proposals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Match participants can read straik experiences" ON public.straik_experiences;
CREATE POLICY "Match participants can read straik experiences"
    ON public.straik_experiences FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_experiences.match_id
              AND (m.user1_id = auth.uid() OR m.user2_id = auth.uid())
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    );

DROP POLICY IF EXISTS "Match participants can insert straik experiences" ON public.straik_experiences;
CREATE POLICY "Match participants can insert straik experiences"
    ON public.straik_experiences FOR INSERT
    TO authenticated
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_experiences.match_id
              AND (m.user1_id = auth.uid() OR m.user2_id = auth.uid())
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    );

DROP POLICY IF EXISTS "Match participants can update straik experiences" ON public.straik_experiences;
CREATE POLICY "Match participants can update straik experiences"
    ON public.straik_experiences FOR UPDATE
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_experiences.match_id
              AND (m.user1_id = auth.uid() OR m.user2_id = auth.uid())
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_experiences.match_id
              AND (m.user1_id = auth.uid() OR m.user2_id = auth.uid())
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    );

-- Secretos privados: cada jugador solo lee los suyos mientras is_revealed = FALSE, siempre sin bloqueo bidireccional
DROP POLICY IF EXISTS "Users read own secrets or revealed partner secrets" ON public.straik_stage_secrets;
CREATE POLICY "Users read own secrets or revealed partner secrets"
    ON public.straik_stage_secrets FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_stage_secrets.match_id
              AND (m.user1_id = auth.uid() OR m.user2_id = auth.uid())
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
        AND (
            auth.uid() = user_id
            OR is_revealed = TRUE
        )
    );

DROP POLICY IF EXISTS "Users insert own straik secrets" ON public.straik_stage_secrets;
CREATE POLICY "Users insert own straik secrets"
    ON public.straik_stage_secrets FOR INSERT
    TO authenticated
    WITH CHECK (
        auth.uid() = user_id
        AND is_revealed = FALSE
        AND EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_stage_secrets.match_id
              AND (m.user1_id = auth.uid() OR m.user2_id = auth.uid())
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    );

DROP POLICY IF EXISTS "Users update own straik secrets" ON public.straik_stage_secrets;
CREATE POLICY "Users update own straik secrets"
    ON public.straik_stage_secrets FOR UPDATE
    TO authenticated
    USING (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_stage_secrets.match_id
              AND (m.user1_id = auth.uid() OR m.user2_id = auth.uid())
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    )
    WITH CHECK (
        auth.uid() = user_id
        AND is_revealed = FALSE
        AND EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_stage_secrets.match_id
              AND (m.user1_id = auth.uid() OR m.user2_id = auth.uid())
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    );

DROP POLICY IF EXISTS "Users delete own straik secrets" ON public.straik_stage_secrets;
CREATE POLICY "Users delete own straik secrets"
    ON public.straik_stage_secrets FOR DELETE
    TO authenticated
    USING (auth.uid() = user_id);

-- Propuestas personalizadas de plan por Straik: privadas hasta is_revealed = TRUE (tras la Etapa 4) y sin bloqueo bidireccional
DROP POLICY IF EXISTS "Users read own plan or revealed partner plan" ON public.straik_plan_proposals;
CREATE POLICY "Users read own plan or revealed partner plan"
    ON public.straik_plan_proposals FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_plan_proposals.match_id
              AND (m.user1_id = auth.uid() OR m.user2_id = auth.uid())
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
        AND (
            auth.uid() = author_user_id
            OR is_revealed = TRUE
        )
    );

DROP POLICY IF EXISTS "Users insert own straik plan proposal" ON public.straik_plan_proposals;
CREATE POLICY "Users insert own straik plan proposal"
    ON public.straik_plan_proposals FOR INSERT
    TO authenticated
    WITH CHECK (
        auth.uid() = author_user_id
        AND is_revealed = FALSE
        AND EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_plan_proposals.match_id
              AND (m.user1_id = auth.uid() OR m.user2_id = auth.uid())
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    );

DROP POLICY IF EXISTS "Users update own straik plan proposal" ON public.straik_plan_proposals;
CREATE POLICY "Users update own straik plan proposal"
    ON public.straik_plan_proposals FOR UPDATE
    TO authenticated
    USING (
        auth.uid() = author_user_id
        AND EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_plan_proposals.match_id
              AND (m.user1_id = auth.uid() OR m.user2_id = auth.uid())
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    )
    WITH CHECK (
        auth.uid() = author_user_id
        AND is_revealed = FALSE
        AND EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_plan_proposals.match_id
              AND (m.user1_id = auth.uid() OR m.user2_id = auth.uid())
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    );

DROP POLICY IF EXISTS "Users delete own straik plan proposal" ON public.straik_plan_proposals;
CREATE POLICY "Users delete own straik plan proposal"
    ON public.straik_plan_proposals FOR DELETE
    TO authenticated
    USING (auth.uid() = author_user_id);

-- ============================================================================
-- 7. PERMISOS RPC Y PUBLICACIÓN REALTIME
-- ============================================================================

REVOKE ALL ON FUNCTION public.get_own_external_contacts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_own_external_contacts() TO authenticated;

REVOKE ALL ON FUNCTION public.get_straik_unlocked_contacts(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_straik_unlocked_contacts(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.mark_straik_plan_ready(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_straik_plan_ready(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.patch_straik_stage_result(UUID, SMALLINT, JSONB, JSONB, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.patch_straik_stage_result(UUID, SMALLINT, JSONB, JSONB, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.advance_straik_stage(UUID, SMALLINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.advance_straik_stage(UUID, SMALLINT) TO authenticated;

GRANT EXECUTE ON FUNCTION public.profile_matches_discipline_criterion(
    JSONB,
    public.instrument_type[],
    public.skill_level,
    JSONB
) TO authenticated;

REVOKE ALL ON FUNCTION public.get_discovery_feed(
    DOUBLE PRECISION,
    INT,
    public.instrument_type[],
    public.genre_type[],
    JSONB,
    TEXT,
    BOOLEAN
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_discovery_feed(
    DOUBLE PRECISION,
    INT,
    public.instrument_type[],
    public.genre_type[],
    JSONB,
    TEXT,
    BOOLEAN
) TO authenticated;

REVOKE ALL ON FUNCTION public.delete_own_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_own_account() TO authenticated;

REVOKE ALL ON FUNCTION public.reveal_straik_stage(UUID, SMALLINT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reveal_straik_stage(
    UUID,
    SMALLINT,
    BOOLEAN
) TO authenticated;

REVOKE ALL ON FUNCTION public.reveal_straik_plan_proposals(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reveal_straik_plan_proposals(
    UUID
) TO authenticated;

-- Habilitar Realtime de forma idempotente exclusivamente para Straiks y experiencias de 5 etapas
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'matches'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.matches;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'straik_experiences'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.straik_experiences;
    END IF;
END $$;
