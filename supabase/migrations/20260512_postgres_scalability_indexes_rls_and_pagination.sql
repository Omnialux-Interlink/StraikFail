-- ============================================================================
-- STRAIKFAIL - MIGRACIÓN INCREMENTAL: ESCALABILIDAD POSTGRESQL, ÍNDICES,
--              OPTIMIZACIÓN DE `get_discovery_feed`, RLS `(SELECT auth.uid())`,
--              PRESENCIA ESCALABLE (`last_active_at`) Y PAGINACIÓN POR CURSOR
-- ============================================================================
-- Fecha: 2026-05-12
-- Etapa 4 de escalabilidad hacia cientos de miles / millones de usuarios.
--
-- Cambios incluidos (100 % idempotentes y NO destructivos):
--   1. Extensión `pg_trgm` + función `immutable_unaccent(TEXT)` e índices GIN
--      trigram sobre `cities_spain` + índice compuesto `(latitude, longitude)`
--      para prefiltrado geográfico por caja delimitadora (bounding box).
--   2. Función inmutable `extract_discipline_index_tokens(JSONB, instrument_type[])`
--      y columnas generadas almacenadas (`discipline_tokens`, `seeking_tokens`)
--      en `public.profiles` (SIN triggers en `public.profiles`) con índices GIN,
--      permitiendo acelerar `get_discovery_feed` mediante Bitmap Index Scan
--      antes de evaluar afinidad exacta y niveles.
--   3. Optimización de `public.get_discovery_feed`:
--      - Prefiltrado geográfico sobre `cities_spain` (`nearby_cities` CTE con
--        bounding box + Haversine en el catálogo municipal en vez de calcular
--        trigonometría sobre toda la tabla `profiles`).
--      - Prefiltrado indexado con `discipline_tokens && ...` y
--        `seeking_tokens && ...` en modo estricto y filtros manuales.
--      - Conserva exactamente la firma de 8 parámetros, compatibilidad
--        bidireccional, modo `p_browse_all`, privacidad de `seeking_disciplines`
--        y exclusión de swipes/bloqueos.
--   4. Índices compuestos y parciales en `profiles`, `swipes`, `matches`,
--      `user_blocks`, `straik_experiences`, `straik_stage_secrets` y
--      `straik_plan_proposals` (incluidos índices de claves foráneas para evitar
--      bloqueos y sequential scans en `ON DELETE CASCADE` al eliminar cuentas).
--   5. Presencia escalable sin canal global:
--      - Columna `last_active_at` en `public.profiles` (con permiso SELECT).
--      - RPC `touch_own_last_active()` con amortiguación de 60 s en servidor
--        (evita amplificación de escrituras y NO modifica `updated_at`).
--      - RPC `get_match_partners_activity(UUID[])` que expone `last_active_at`
--        únicamente de parejas con Straik activo y sin bloqueo.
--   6. Paginación eficiente en servidor:
--      - RPC `get_own_matches_paginated(INT, TIMESTAMPTZ, UUID)` con paginación
--        keyset y `UNION ALL` sobre `idx_matches_user1_created` y
--        `idx_matches_user2_created` en un único viaje de red (1 round-trip).
--      - RPC `get_own_blocked_users_paginated(INT, INT)` para paginar la lista
--        de usuarios bloqueados, manteniendo `get_own_blocked_users()` intacta.
--   7. Optimización RLS `(SELECT auth.uid())` (InitPlan por consulta en lugar
--      de evaluar `auth.uid()` por cada fila) en todas las tablas y storage.
--   8. Publicación Realtime asegurada para `user_blocks` (`REPLICA IDENTITY FULL`)
--      junto a `matches` y `straik_experiences`.
--
-- Ningún dato existente se borra ni altera destructivamente.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EXTENSIONES E ÍNDICES DE BÚSQUEDA GEOGRÁFICA Y DE MUNICIPIOS
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

CREATE OR REPLACE FUNCTION public.immutable_unaccent(p_text TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, extensions
AS $$
    SELECT unaccent(COALESCE(p_text, ''));
$$;

REVOKE ALL ON FUNCTION public.immutable_unaccent(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.immutable_unaccent(TEXT) TO anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_cities_spain_lat_lon
    ON public.cities_spain (latitude, longitude);

CREATE INDEX IF NOT EXISTS idx_cities_spain_name_trgm
    ON public.cities_spain
    USING GIN (public.immutable_unaccent(lower(name)) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_cities_spain_province_trgm
    ON public.cities_spain
    USING GIN (public.immutable_unaccent(lower(province)) gin_trgm_ops);

-- Actualizar search_cities_spain para aprovechar los índices trigram GIN
CREATE OR REPLACE FUNCTION public.search_cities_spain(
    p_query TEXT DEFAULT '',
    p_limit INT DEFAULT 30
)
RETURNS TABLE (
    id INT,
    name TEXT,
    province TEXT,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_clean_query TEXT := btrim(COALESCE(p_query, ''));
    v_norm_query TEXT := public.immutable_unaccent(lower(v_clean_query));
    v_safe_limit INT := GREATEST(1, LEAST(COALESCE(p_limit, 30), 200));
BEGIN
    IF v_clean_query = '' THEN
        RETURN QUERY
        SELECT c.id, c.name, c.province, c.latitude, c.longitude
        FROM public.cities_spain c
        ORDER BY c.is_custom ASC, c.name ASC
        LIMIT v_safe_limit;
        RETURN;
    END IF;

    RETURN QUERY
    SELECT c.id, c.name, c.province, c.latitude, c.longitude
    FROM public.cities_spain c
    WHERE public.immutable_unaccent(lower(c.name)) LIKE ('%' || v_norm_query || '%')
       OR public.immutable_unaccent(lower(c.province)) LIKE ('%' || v_norm_query || '%')
       OR public.immutable_unaccent(lower(c.name || ' (' || c.province || ')')) LIKE ('%' || v_norm_query || '%')
    ORDER BY
        CASE
            WHEN public.immutable_unaccent(lower(c.name)) = v_norm_query THEN 0
            WHEN public.immutable_unaccent(lower(c.name)) LIKE (v_norm_query || '%') THEN 1
            ELSE 2
        END ASC,
        c.is_custom ASC,
        c.name ASC
    LIMIT v_safe_limit;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. TOKENIZADOR INMUTABLE DE DISCIPLINAS Y COLUMNAS GENERADAS (SIN TRIGGERS)
-- ----------------------------------------------------------------------------
-- Garantiza matemáticamente que si `profile_matches_discipline_criterion(A, B)`
-- devuelve TRUE, entonces `extract_discipline_index_tokens(A) && extract_discipline_index_tokens(B)`
-- es SIEMPRE TRUE (cero falsos negativos), permitiendo usar índices GIN en `profiles`.
CREATE OR REPLACE FUNCTION public.extract_discipline_index_tokens(
    p_disciplines JSONB,
    p_instruments public.instrument_type[] DEFAULT '{}'::public.instrument_type[]
)
RETURNS TEXT[]
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
SET search_path = public
AS $$
DECLARE
    v_tokens TEXT[] := ARRAY[]::TEXT[];
    v_item JSONB;
    v_id TEXT;
    v_base TEXT;
    v_parts TEXT[];
    v_prefix TEXT;
    v_i INT;
    v_bp TEXT;
    v_music_instrument_ids CONSTANT TEXT[] := ARRAY[
        'musica-piano',
        'musica-guitarra',
        'musica-percusion',
        'musica-voz',
        'musica-saxofon',
        'musica-bajo',
        'musica-otros'
    ];
BEGIN
    IF p_disciplines IS NOT NULL
       AND jsonb_typeof(p_disciplines) = 'array'
       AND jsonb_array_length(p_disciplines) > 0 THEN
        FOR v_item IN SELECT jsonb_array_elements(p_disciplines)
        LOOP
            IF jsonb_typeof(v_item) <> 'object' THEN
                CONTINUE;
            END IF;

            v_id := btrim(COALESCE(v_item ->> 'id', ''));
            IF v_id = '' THEN
                CONTINUE;
            END IF;

            v_tokens := array_append(v_tokens, v_id);

            -- Expandir prefijos jerárquicos para coincidir con comodines `any-*` en ambos sentidos
            IF v_id LIKE 'any-%' THEN
                v_base := substring(v_id FROM 5);
                IF v_base <> '' THEN
                    v_tokens := array_append(v_tokens, v_base);
                END IF;
            ELSE
                v_base := v_id;
            END IF;

            v_parts := string_to_array(v_base, '-');
            IF v_parts IS NOT NULL AND cardinality(v_parts) > 0 THEN
                v_prefix := '';
                FOR v_i IN 1..cardinality(v_parts) LOOP
                    v_prefix := CASE
                        WHEN v_i = 1 THEN v_parts[v_i]
                        ELSE v_prefix || '-' || v_parts[v_i]
                    END;
                    v_tokens := array_append(v_tokens, 'any-' || v_prefix);
                END LOOP;
            END IF;

            -- Reglas de equivalencia explícitas de Música -> Instrumentos / Estilos y Cultura
            IF v_id = ANY(v_music_instrument_ids) THEN
                v_tokens := array_append(v_tokens, 'any-musica-instrumentos');
                v_tokens := array_append(v_tokens, 'any-musica');
            ELSIF v_id = 'any-musica-instrumentos' THEN
                v_tokens := array_append(v_tokens, 'any-musica');
            ELSIF v_id = 'musica-estilo-todos'
                  OR v_id = 'musica-estilos'
                  OR v_id LIKE 'musica-estilo-%'
                  OR v_id = 'any-musica-estilos' THEN
                v_tokens := array_append(v_tokens, 'musica-estilo-todos');
                v_tokens := array_append(v_tokens, 'any-musica-estilos');
                v_tokens := array_append(v_tokens, 'any-musica');
            ELSIF v_id = 'any-musica' THEN
                v_tokens := array_append(v_tokens, 'musica-estilo-todos');
                v_tokens := array_append(v_tokens, 'any-musica-estilos');
                v_tokens := array_append(v_tokens, 'any-musica-instrumentos');
            ELSIF v_id LIKE 'cultura-%' THEN
                v_tokens := array_append(v_tokens, 'any-cultura-expresion');
            END IF;

            -- Expandir branchPath si existe para soportar coincidencias por rama en comodines
            IF jsonb_typeof(v_item -> 'branchPath') = 'array' THEN
                FOR v_bp IN SELECT jsonb_array_elements_text(v_item -> 'branchPath')
                LOOP
                    IF btrim(COALESCE(v_bp, '')) <> '' THEN
                        v_tokens := array_append(v_tokens, 'bp:' || btrim(v_bp));
                    END IF;
                END LOOP;
            END IF;
        END LOOP;
    ELSIF cardinality(COALESCE(p_instruments, '{}'::public.instrument_type[])) > 0 THEN
        -- Compatibilidad legacy con `instruments` cuando `disciplines_profile` está vacío
        v_tokens := array_append(v_tokens, 'any-musica');
        v_tokens := array_append(v_tokens, 'any-musica-instrumentos');
        IF 'Piano'::public.instrument_type = ANY(p_instruments) THEN
            v_tokens := array_append(v_tokens, 'musica-piano');
        END IF;
        IF 'Guitarra'::public.instrument_type = ANY(p_instruments) THEN
            v_tokens := array_append(v_tokens, 'musica-guitarra');
        END IF;
        IF 'Batería'::public.instrument_type = ANY(p_instruments) THEN
            v_tokens := array_append(v_tokens, 'musica-percusion');
        END IF;
        IF 'Cantante'::public.instrument_type = ANY(p_instruments) THEN
            v_tokens := array_append(v_tokens, 'musica-voz');
        END IF;
        IF 'Bajo'::public.instrument_type = ANY(p_instruments) THEN
            v_tokens := array_append(v_tokens, 'musica-bajo');
        END IF;
        IF 'Otro'::public.instrument_type = ANY(p_instruments)
           OR 'Mesa de mezclas'::public.instrument_type = ANY(p_instruments) THEN
            v_tokens := array_append(v_tokens, 'musica-otros');
        END IF;
    END IF;

    IF cardinality(v_tokens) = 0 THEN
        RETURN ARRAY[]::TEXT[];
    END IF;

    RETURN ARRAY(SELECT DISTINCT t FROM unnest(v_tokens) AS t WHERE t <> '' ORDER BY t);
END;
$$;

REVOKE ALL ON FUNCTION public.extract_discipline_index_tokens(JSONB, public.instrument_type[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.extract_discipline_index_tokens(JSONB, public.instrument_type[]) TO authenticated;

-- Añadir columna escalable de actividad y columnas generadas almacenadas (SIN triggers en public.profiles)
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'discipline_tokens'
    ) THEN
        ALTER TABLE public.profiles
            ADD COLUMN discipline_tokens TEXT[]
            GENERATED ALWAYS AS (
                public.extract_discipline_index_tokens(disciplines_profile, instruments)
            ) STORED;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'seeking_tokens'
    ) THEN
        ALTER TABLE public.profiles
            ADD COLUMN seeking_tokens TEXT[]
            GENERATED ALWAYS AS (
                public.extract_discipline_index_tokens(seeking_disciplines, '{}'::public.instrument_type[])
            ) STORED;
    END IF;
END $$;

-- Reafirmar permisos de columna de mínimo privilegio en public.profiles:
-- Se añade `last_active_at` para actividad; `seeking_disciplines`, `seeking_tokens`,
-- `discipline_tokens` y los campos desbloqueables privados siguen bloqueados a SELECT directo.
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
    updated_at,
    last_active_at
) ON TABLE public.profiles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.profiles TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. ÍNDICES DE ALTA CONCURRENCIA, PAGINACIÓN Y PREVENCIÓN DE BLOQUEOS FK
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_profiles_discipline_tokens_gin
    ON public.profiles USING GIN (discipline_tokens);

CREATE INDEX IF NOT EXISTS idx_profiles_seeking_tokens_gin
    ON public.profiles USING GIN (seeking_tokens);

CREATE INDEX IF NOT EXISTS idx_profiles_instruments_gin
    ON public.profiles USING GIN (instruments);

CREATE INDEX IF NOT EXISTS idx_profiles_genres_gin
    ON public.profiles USING GIN (genres);

CREATE INDEX IF NOT EXISTS idx_profiles_city_active
    ON public.profiles (city_id, last_active_at DESC)
    WHERE city_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_last_active_at
    ON public.profiles (last_active_at DESC);

-- Índice parcial compacto para la detección de like recíproco en handle_new_swipe()
CREATE INDEX IF NOT EXISTS idx_swipes_mutual_like
    ON public.swipes (swiped_id, swiper_id)
    WHERE direction = 'like';

-- Índices compuestos para paginación keyset de Straiks sin ordenación en memoria
CREATE INDEX IF NOT EXISTS idx_matches_user1_created
    ON public.matches (user1_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_matches_user2_created
    ON public.matches (user2_id, created_at DESC, id DESC);

-- Índices compuestos para bloqueos bidireccionales y listado paginado de bloqueados
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocker_created
    ON public.user_blocks (blocker_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked_blocker
    ON public.user_blocks (blocked_id, blocker_id);

-- Índice compuesto para mantenimiento/monitorización de experiencias activas
CREATE INDEX IF NOT EXISTS idx_straik_experiences_status_updated
    ON public.straik_experiences (status, updated_at DESC);

-- Índices en FKs de tablas hijas para evitar sequential scans y bloqueos en ON DELETE CASCADE
CREATE INDEX IF NOT EXISTS idx_straik_stage_secrets_user_id
    ON public.straik_stage_secrets (user_id);

CREATE INDEX IF NOT EXISTS idx_straik_plan_proposals_author
    ON public.straik_plan_proposals (author_user_id);

-- ----------------------------------------------------------------------------
-- 4. OPTIMIZACIÓN DE `public.get_discovery_feed` (BOUNDING BOX + GIN TOKENS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_discovery_feed(
    p_radius_km DOUBLE PRECISION DEFAULT NULL,
    p_limit INT DEFAULT 10,
    p_instruments public.instrument_type[] DEFAULT NULL,
    p_genres public.genre_type[] DEFAULT NULL,
    p_disciplines JSONB DEFAULT NULL,
    p_level TEXT DEFAULT NULL,
    p_all_spain BOOLEAN DEFAULT FALSE,
    p_browse_all BOOLEAN DEFAULT FALSE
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
    v_user_disciplines JSONB := '[]'::jsonb;
    v_user_instruments public.instrument_type[] := '{}'::public.instrument_type[];
    v_user_level public.skill_level := NULL;
    v_user_seeking JSONB := '[]'::jsonb;
    v_user_offer_tokens TEXT[] := ARRAY[]::TEXT[];
    v_user_seek_tokens TEXT[] := ARRAY[]::TEXT[];
    v_filter_tokens TEXT[] := ARRAY[]::TEXT[];
    v_has_disciplines_filter BOOLEAN := (
        p_disciplines IS NOT NULL
        AND jsonb_typeof(p_disciplines) = 'array'
        AND jsonb_array_length(p_disciplines) > 0
    );
    v_clean_level TEXT := NULLIF(btrim(COALESCE(p_level, '')), '');
    v_all_spain BOOLEAN := COALESCE(p_all_spain, FALSE);
    v_browse_all BOOLEAN := COALESCE(p_browse_all, FALSE);
    v_safe_radius_km DOUBLE PRECISION := CASE
        WHEN p_radius_km IS NULL THEN NULL
        ELSE GREATEST(1.0, LEAST(p_radius_km, 2500.0))
    END;
    v_lat_delta DOUBLE PRECISION;
    v_lon_delta DOUBLE PRECISION;
    v_min_lat DOUBLE PRECISION;
    v_max_lat DOUBLE PRECISION;
    v_min_lon DOUBLE PRECISION;
    v_max_lon DOUBLE PRECISION;
    v_use_geo_box BOOLEAN := FALSE;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF v_clean_level = 'Cualquiera' THEN
        v_clean_level := NULL;
    END IF;

    SELECT
        c.latitude,
        c.longitude,
        COALESCE(p.disciplines_profile, '[]'::jsonb),
        COALESCE(p.instruments, '{}'::public.instrument_type[]),
        p.level,
        COALESCE(p.seeking_disciplines, '[]'::jsonb),
        COALESCE(p.discipline_tokens, ARRAY[]::TEXT[]),
        COALESCE(p.seeking_tokens, ARRAY[]::TEXT[])
    INTO
        v_user_lat,
        v_user_lon,
        v_user_disciplines,
        v_user_instruments,
        v_user_level,
        v_user_seeking,
        v_user_offer_tokens,
        v_user_seek_tokens
    FROM public.profiles p
    LEFT JOIN public.cities_spain c ON c.id = p.city_id
    WHERE p.id = v_user_id;

    -- En búsqueda por radio geográfico se requiere localidad del usuario; en Toda España funciona aunque aún no tenga coordenadas
    IF (v_user_lat IS NULL OR v_user_lon IS NULL) AND NOT v_all_spain THEN
        RETURN;
    END IF;

    -- En modo de compatibilidad bidireccional (p_browse_all = FALSE), se exigen "Mi perfil" y "Qué busco"
    IF NOT v_browse_all THEN
        IF v_user_seeking IS NULL
           OR jsonb_typeof(v_user_seeking) <> 'array'
           OR jsonb_array_length(v_user_seeking) = 0
           OR cardinality(v_user_seek_tokens) = 0 THEN
            RETURN;
        END IF;

        IF (
            v_user_disciplines IS NULL
            OR jsonb_typeof(v_user_disciplines) <> 'array'
            OR jsonb_array_length(v_user_disciplines) = 0
        ) AND cardinality(COALESCE(v_user_instruments, '{}'::public.instrument_type[])) = 0 THEN
            RETURN;
        END IF;

        IF cardinality(v_user_offer_tokens) = 0 THEN
            RETURN;
        END IF;
    END IF;

    IF v_has_disciplines_filter THEN
        v_filter_tokens := public.extract_discipline_index_tokens(
            p_disciplines,
            '{}'::public.instrument_type[]
        );
    END IF;

    -- Caja delimitadora geográfica sobre `cities_spain` para evitar calcular Haversine sobre toda la tabla `profiles`
    IF NOT v_all_spain
       AND v_safe_radius_km IS NOT NULL
       AND v_user_lat IS NOT NULL
       AND v_user_lon IS NOT NULL THEN
        v_use_geo_box := TRUE;
        v_lat_delta := (v_safe_radius_km / 111.045) + 0.05;
        v_lon_delta := (
            v_safe_radius_km / (111.045 * GREATEST(0.2, COS(RADIANS(v_user_lat))))
        ) + 0.05;
        v_min_lat := v_user_lat - v_lat_delta;
        v_max_lat := v_user_lat + v_lat_delta;
        v_min_lon := v_user_lon - v_lon_delta;
        v_max_lon := v_user_lon + v_lon_delta;
    END IF;

    RETURN QUERY
    WITH nearby_cities AS (
        SELECT
            c.id AS city_id,
            c.name AS city_name,
            c.province,
            CASE
                WHEN v_user_lat IS NOT NULL
                     AND v_user_lon IS NOT NULL
                     AND c.latitude IS NOT NULL
                     AND c.longitude IS NOT NULL THEN
                    (
                        6371.0 * 2.0 * ASIN(
                            LEAST(
                                1.0,
                                GREATEST(
                                    0.0,
                                    SQRT(
                                        POWER(SIN(RADIANS(c.latitude - v_user_lat) / 2.0), 2) +
                                        COS(RADIANS(v_user_lat)) * COS(RADIANS(c.latitude)) *
                                        POWER(SIN(RADIANS(c.longitude - v_user_lon) / 2.0), 2)
                                    )
                                )
                            )
                        )
                    )
                ELSE NULL
            END AS city_distance_km
        FROM public.cities_spain c
        WHERE NOT v_use_geo_box
           OR (
               c.latitude BETWEEN v_min_lat AND v_max_lat
               AND c.longitude BETWEEN v_min_lon AND v_max_lon
           )
    ),
    eligible_cities AS (
        SELECT
            nc.city_id,
            nc.city_name,
            nc.province,
            nc.city_distance_km
        FROM nearby_cities nc
        WHERE v_all_spain
           OR v_safe_radius_km IS NULL
           OR (nc.city_distance_km IS NOT NULL AND nc.city_distance_km <= v_safe_radius_km)
    ),
    filtered_candidates AS (
        SELECT
            p.id,
            p.full_name,
            p.bio,
            p.level,
            p.city_id,
            ec.city_name,
            ec.province,
            p.instruments,
            p.genres,
            p.media_urls,
            COALESCE(p.disciplines_profile, '[]'::jsonb) AS disciplines_profile,
            p.seeking_disciplines,
            p.last_active_at,
            ec.city_distance_km AS raw_distance_km
        FROM public.profiles p
        LEFT JOIN eligible_cities ec ON ec.city_id = p.city_id
        WHERE p.id <> v_user_id
          -- En modo radio geográfico solo pasan perfiles cuya ciudad esté dentro de `eligible_cities`
          AND (
              v_all_spain
              OR ec.city_id IS NOT NULL
          )
          -- Prefiltro rápido por índices GIN (`discipline_tokens`, `seeking_tokens`) antes de verificar niveles exactos
          AND (
              v_browse_all
              OR (
                  p.discipline_tokens && v_user_seek_tokens
                  AND p.seeking_tokens && v_user_offer_tokens
                  -- Dirección 1 (Usuario -> Candidato): verificación exacta de disciplina y nivel
                  AND EXISTS (
                      SELECT 1
                      FROM jsonb_array_elements(v_user_seeking) AS user_seek_crit
                      WHERE public.profile_matches_discipline_criterion(
                          p.disciplines_profile,
                          p.instruments,
                          p.level,
                          user_seek_crit
                      )
                  )
                  -- Dirección 2 (Candidato -> Usuario): verificación exacta de disciplina y nivel
                  AND p.seeking_disciplines IS NOT NULL
                  AND jsonb_typeof(p.seeking_disciplines) = 'array'
                  AND jsonb_array_length(p.seeking_disciplines) > 0
                  AND EXISTS (
                      SELECT 1
                      FROM jsonb_array_elements(p.seeking_disciplines) AS cand_seek_crit
                      WHERE public.profile_matches_discipline_criterion(
                          v_user_disciplines,
                          v_user_instruments,
                          v_user_level,
                          cand_seek_crit
                      )
                  )
              )
          )
          -- Filtros opcionales adicionales del panel lateral (aprovechando índices GIN)
          AND (
              p_instruments IS NULL
              OR cardinality(p_instruments) = 0
              OR p.instruments && p_instruments
          )
          AND (
              p_genres IS NULL
              OR cardinality(p_genres) = 0
              OR p.genres && p_genres
          )
          AND (
              NOT v_has_disciplines_filter
              OR (
                  p.discipline_tokens && v_filter_tokens
                  AND EXISTS (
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
          )
          AND (
              v_clean_level IS NULL
              OR p.level::text = v_clean_level
              OR (
                  v_clean_level IN ('Avanzado', 'Avanzado/Profesional', 'Profesional')
                  AND p.level::text IN ('Avanzado', 'Profesional')
              )
              OR (
                  jsonb_typeof(p.disciplines_profile) = 'array'
                  AND EXISTS (
                      SELECT 1
                      FROM jsonb_array_elements(p.disciplines_profile) AS d_elem
                      WHERE d_elem->>'level' = v_clean_level
                         OR (
                             v_clean_level IN ('Avanzado', 'Avanzado/Profesional', 'Profesional')
                             AND d_elem->>'level' IN ('Avanzado', 'Avanzado/Profesional', 'Profesional')
                         )
                  )
              )
          )
          AND NOT EXISTS (
              SELECT 1
              FROM public.swipes s
              WHERE s.swiper_id = v_user_id
                AND s.swiped_id = p.id
          )
          AND NOT EXISTS (
              SELECT 1
              FROM public.user_blocks ub
              WHERE (ub.blocker_id = v_user_id AND ub.blocked_id = p.id)
                 OR (ub.blocker_id = p.id AND ub.blocked_id = v_user_id)
          )
    ),
    scored_candidates AS (
        SELECT
            fc.id,
            fc.full_name,
            fc.bio,
            fc.level,
            fc.city_id,
            fc.city_name,
            fc.province,
            fc.instruments,
            fc.genres,
            fc.media_urls,
            fc.disciplines_profile,
            fc.last_active_at,
            fc.raw_distance_km,
            (
                CASE
                    WHEN cardinality(v_user_seek_tokens) > 0
                         AND v_user_seeking IS NOT NULL
                         AND jsonb_typeof(v_user_seeking) = 'array'
                         AND jsonb_array_length(v_user_seeking) > 0 THEN
                        (
                            SELECT COUNT(*)::INT
                            FROM jsonb_array_elements(v_user_seeking) AS seek_crit
                            WHERE public.profile_matches_discipline_criterion(
                                fc.disciplines_profile,
                                fc.instruments,
                                fc.level,
                                seek_crit
                            )
                        )
                    ELSE 0
                END +
                CASE
                    WHEN cardinality(v_user_offer_tokens) > 0
                         AND fc.seeking_disciplines IS NOT NULL
                         AND jsonb_typeof(fc.seeking_disciplines) = 'array'
                         AND jsonb_array_length(fc.seeking_disciplines) > 0 THEN
                        (
                            SELECT COUNT(*)::INT
                            FROM jsonb_array_elements(fc.seeking_disciplines) AS cand_seek_crit
                            WHERE public.profile_matches_discipline_criterion(
                                v_user_disciplines,
                                v_user_instruments,
                                v_user_level,
                                cand_seek_crit
                            )
                        )
                    ELSE 0
                END
            ) AS affinity_score
        FROM filtered_candidates fc
    )
    SELECT
        sc.id,
        sc.full_name,
        sc.bio,
        sc.level,
        sc.city_id,
        sc.city_name,
        sc.province,
        sc.instruments,
        sc.genres,
        sc.media_urls,
        sc.disciplines_profile,
        CASE
            WHEN sc.raw_distance_km IS NOT NULL
                THEN ROUND(sc.raw_distance_km::numeric, 1)
            ELSE NULL::numeric(6, 1)
        END AS distance_km
    FROM scored_candidates sc
    ORDER BY
        (CASE WHEN sc.affinity_score > 0 THEN 0 ELSE 1 END) ASC,
        sc.affinity_score DESC,
        sc.raw_distance_km ASC NULLS LAST,
        sc.last_active_at DESC,
        sc.id ASC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 10), 50));
END;
$$;

REVOKE ALL ON FUNCTION public.get_discovery_feed(
    DOUBLE PRECISION,
    INT,
    public.instrument_type[],
    public.genre_type[],
    JSONB,
    TEXT,
    BOOLEAN,
    BOOLEAN
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_discovery_feed(
    DOUBLE PRECISION,
    INT,
    public.instrument_type[],
    public.genre_type[],
    JSONB,
    TEXT,
    BOOLEAN,
    BOOLEAN
) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. PRESENCIA ESCALABLE (`last_active_at`) SIN CANAL GLOBAL DE PRESENCIA
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_own_last_active()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    -- Actualiza únicamente si han pasado al menos 60 segundos para evitar amplificación de escrituras
    -- y NO toca `updated_at` para no disparar recargas innecesarias de perfil/feed.
    UPDATE public.profiles
    SET last_active_at = NOW()
    WHERE id = v_uid
      AND (last_active_at IS NULL OR last_active_at < NOW() - INTERVAL '60 seconds');
END;
$$;

REVOKE ALL ON FUNCTION public.touch_own_last_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.touch_own_last_active() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_match_partners_activity(
    p_partner_ids UUID[]
)
RETURNS TABLE (
    user_id UUID,
    last_active_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_capped_ids UUID[];
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF p_partner_ids IS NULL OR cardinality(p_partner_ids) = 0 THEN
        RETURN;
    END IF;

    v_capped_ids := p_partner_ids[1:LEAST(cardinality(p_partner_ids), 100)];

    RETURN QUERY
    SELECT
        p.id AS user_id,
        p.last_active_at
    FROM public.profiles p
    WHERE p.id = ANY(v_capped_ids)
      AND EXISTS (
          SELECT 1
          FROM public.matches m
          WHERE (
              (m.user1_id = v_uid AND m.user2_id = p.id)
              OR (m.user2_id = v_uid AND m.user1_id = p.id)
          )
            AND NOT EXISTS (
                SELECT 1
                FROM public.user_blocks ub
                WHERE (ub.blocker_id = v_uid AND ub.blocked_id = p.id)
                   OR (ub.blocker_id = p.id AND ub.blocked_id = v_uid)
            )
      );
END;
$$;

REVOKE ALL ON FUNCTION public.get_match_partners_activity(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_match_partners_activity(UUID[]) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. PAGINACIÓN EN SERVIDOR PARA STRAIKS (`matches`) Y USUARIOS BLOQUEADOS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_own_matches_paginated(
    p_limit INT DEFAULT 25,
    p_cursor_created_at TIMESTAMPTZ DEFAULT NULL,
    p_cursor_id UUID DEFAULT NULL
)
RETURNS TABLE (
    match_id UUID,
    user1_id UUID,
    user2_id UUID,
    created_at TIMESTAMPTZ,
    partner_id UUID,
    partner_full_name TEXT,
    partner_bio TEXT,
    partner_level public.skill_level,
    partner_city_id INT,
    partner_city_name TEXT,
    partner_province TEXT,
    partner_instruments public.instrument_type[],
    partner_genres public.genre_type[],
    partner_media_urls JSONB,
    partner_disciplines_profile JSONB,
    partner_updated_at TIMESTAMPTZ,
    partner_last_active_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_safe_limit INT := GREATEST(1, LEAST(COALESCE(p_limit, 25), 51));
    v_cursor_id UUID := COALESCE(p_cursor_id, '00000000-0000-0000-0000-000000000000'::uuid);
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    RETURN QUERY
    WITH user_matches AS (
        SELECT m.id, m.user1_id, m.user2_id, m.created_at, m.user2_id AS partner_uid
        FROM public.matches m
        WHERE m.user1_id = v_uid
          AND (
              p_cursor_created_at IS NULL
              OR (m.created_at, m.id) < (p_cursor_created_at, v_cursor_id)
          )
        UNION ALL
        SELECT m.id, m.user1_id, m.user2_id, m.created_at, m.user1_id AS partner_uid
        FROM public.matches m
        WHERE m.user2_id = v_uid
          AND (
              p_cursor_created_at IS NULL
              OR (m.created_at, m.id) < (p_cursor_created_at, v_cursor_id)
          )
    )
    SELECT
        um.id AS match_id,
        um.user1_id,
        um.user2_id,
        um.created_at,
        p.id AS partner_id,
        p.full_name AS partner_full_name,
        p.bio AS partner_bio,
        p.level AS partner_level,
        p.city_id AS partner_city_id,
        c.name AS partner_city_name,
        c.province AS partner_province,
        p.instruments AS partner_instruments,
        p.genres AS partner_genres,
        p.media_urls AS partner_media_urls,
        COALESCE(p.disciplines_profile, '[]'::jsonb) AS partner_disciplines_profile,
        p.updated_at AS partner_updated_at,
        p.last_active_at AS partner_last_active_at
    FROM user_matches um
    JOIN public.profiles p ON p.id = um.partner_uid
    LEFT JOIN public.cities_spain c ON c.id = p.city_id
    WHERE NOT EXISTS (
        SELECT 1
        FROM public.user_blocks ub
        WHERE (ub.blocker_id = v_uid AND ub.blocked_id = um.partner_uid)
           OR (ub.blocker_id = um.partner_uid AND ub.blocked_id = v_uid)
    )
    ORDER BY um.created_at DESC, um.id DESC
    LIMIT v_safe_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.get_own_matches_paginated(INT, TIMESTAMPTZ, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_own_matches_paginated(INT, TIMESTAMPTZ, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_own_blocked_users_paginated(
    p_limit INT DEFAULT 30,
    p_offset INT DEFAULT 0
)
RETURNS TABLE (
    blocked_id UUID,
    full_name TEXT,
    created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_safe_limit INT := GREATEST(1, LEAST(COALESCE(p_limit, 30), 101));
    v_safe_offset INT := GREATEST(0, COALESCE(p_offset, 0));
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    RETURN QUERY
    SELECT
        ub.blocked_id,
        p.full_name,
        ub.created_at
    FROM public.user_blocks ub
    LEFT JOIN public.profiles p ON p.id = ub.blocked_id
    WHERE ub.blocker_id = v_uid
    ORDER BY ub.created_at DESC, ub.blocked_id ASC
    LIMIT v_safe_limit
    OFFSET v_safe_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.get_own_blocked_users_paginated(INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_own_blocked_users_paginated(INT, INT) TO authenticated;

-- Mantener get_own_blocked_users() compatible con límite de seguridad acotado
CREATE OR REPLACE FUNCTION public.get_own_blocked_users()
RETURNS TABLE (
    blocked_id UUID,
    full_name TEXT,
    created_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    RETURN QUERY
    SELECT
        ub.blocked_id,
        p.full_name,
        ub.created_at
    FROM public.user_blocks ub
    LEFT JOIN public.profiles p ON p.id = ub.blocked_id
    WHERE ub.blocker_id = v_uid
    ORDER BY ub.created_at DESC
    LIMIT 500;
END;
$$;

REVOKE ALL ON FUNCTION public.get_own_blocked_users() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_own_blocked_users() TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. OPTIMIZACIÓN DE POLÍTICAS RLS CON `(SELECT auth.uid())` (INITPLAN)
-- ----------------------------------------------------------------------------
-- Reemplazar `auth.uid()` directo por `(SELECT auth.uid())` para evaluarlo una
-- sola vez por consulta (InitPlan) en vez de por cada fila inspeccionada.

-- 7.1. public.profiles
DROP POLICY IF EXISTS "Profiles viewable by authenticated users" ON public.profiles;
CREATE POLICY "Profiles viewable by authenticated users"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (
        (SELECT auth.uid()) = id
        OR NOT EXISTS (
            SELECT 1 FROM public.user_blocks ub
            WHERE (ub.blocker_id = (SELECT auth.uid()) AND ub.blocked_id = profiles.id)
               OR (ub.blocker_id = profiles.id AND ub.blocked_id = (SELECT auth.uid()))
        )
    );

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
    ON public.profiles FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
    ON public.profiles FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = id)
    WITH CHECK ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "Users can delete own profile" ON public.profiles;
CREATE POLICY "Users can delete own profile"
    ON public.profiles FOR DELETE
    TO authenticated
    USING ((SELECT auth.uid()) = id);

-- 7.2. public.swipes
DROP POLICY IF EXISTS "Users can view own swipes" ON public.swipes;
CREATE POLICY "Users can view own swipes"
    ON public.swipes FOR SELECT
    TO authenticated
    USING ((SELECT auth.uid()) = swiper_id);

DROP POLICY IF EXISTS "Users can create own swipes" ON public.swipes;
CREATE POLICY "Users can create own swipes"
    ON public.swipes FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = swiper_id);

DROP POLICY IF EXISTS "Users can update own swipes" ON public.swipes;
CREATE POLICY "Users can update own swipes"
    ON public.swipes FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = swiper_id)
    WITH CHECK ((SELECT auth.uid()) = swiper_id);

-- 7.3. public.matches
DROP POLICY IF EXISTS "Users can view own matches" ON public.matches;
CREATE POLICY "Users can view own matches"
    ON public.matches FOR SELECT
    TO authenticated
    USING (
        ((SELECT auth.uid()) = user1_id OR (SELECT auth.uid()) = user2_id)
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
    USING ((SELECT auth.uid()) = user1_id OR (SELECT auth.uid()) = user2_id);

-- 7.4. public.user_blocks
DROP POLICY IF EXISTS "Users can view blocks involving them" ON public.user_blocks;
CREATE POLICY "Users can view blocks involving them"
    ON public.user_blocks FOR SELECT
    TO authenticated
    USING ((SELECT auth.uid()) = blocker_id OR (SELECT auth.uid()) = blocked_id);

DROP POLICY IF EXISTS "Users can insert own user_blocks" ON public.user_blocks;
CREATE POLICY "Users can insert own user_blocks"
    ON public.user_blocks FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = blocker_id AND blocker_id <> blocked_id);

DROP POLICY IF EXISTS "Users can update own user_blocks" ON public.user_blocks;
CREATE POLICY "Users can update own user_blocks"
    ON public.user_blocks FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = blocker_id)
    WITH CHECK ((SELECT auth.uid()) = blocker_id AND blocker_id <> blocked_id);

DROP POLICY IF EXISTS "Users can delete own user_blocks" ON public.user_blocks;
CREATE POLICY "Users can delete own user_blocks"
    ON public.user_blocks FOR DELETE
    TO authenticated
    USING ((SELECT auth.uid()) = blocker_id);

-- 7.5. public.straik_experiences
DROP POLICY IF EXISTS "Match participants can read straik experiences" ON public.straik_experiences;
CREATE POLICY "Match participants can read straik experiences"
    ON public.straik_experiences FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_experiences.match_id
              AND (m.user1_id = (SELECT auth.uid()) OR m.user2_id = (SELECT auth.uid()))
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    );

-- 7.6. public.straik_plan_proposals
DROP POLICY IF EXISTS "Users read own plan or revealed partner plan" ON public.straik_plan_proposals;
CREATE POLICY "Users read own plan or revealed partner plan"
    ON public.straik_plan_proposals FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_plan_proposals.match_id
              AND (m.user1_id = (SELECT auth.uid()) OR m.user2_id = (SELECT auth.uid()))
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
        AND (
            (SELECT auth.uid()) = author_user_id
            OR is_revealed = TRUE
        )
    );

DROP POLICY IF EXISTS "Users insert own straik plan proposal" ON public.straik_plan_proposals;
CREATE POLICY "Users insert own straik plan proposal"
    ON public.straik_plan_proposals FOR INSERT
    TO authenticated
    WITH CHECK (
        (SELECT auth.uid()) = author_user_id
        AND is_revealed = FALSE
        AND EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_plan_proposals.match_id
              AND (m.user1_id = (SELECT auth.uid()) OR m.user2_id = (SELECT auth.uid()))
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
        (SELECT auth.uid()) = author_user_id
        AND is_revealed = FALSE
        AND EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_plan_proposals.match_id
              AND (m.user1_id = (SELECT auth.uid()) OR m.user2_id = (SELECT auth.uid()))
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    )
    WITH CHECK (
        (SELECT auth.uid()) = author_user_id
        AND is_revealed = FALSE
        AND EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_plan_proposals.match_id
              AND (m.user1_id = (SELECT auth.uid()) OR m.user2_id = (SELECT auth.uid()))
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
    USING ((SELECT auth.uid()) = author_user_id AND is_revealed = FALSE);

-- 7.7. storage.objects (muestras audio/vídeo en profile-media)
DROP POLICY IF EXISTS "Authenticated users upload to own folder" ON storage.objects;
CREATE POLICY "Authenticated users upload to own folder"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'profile-media'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Authenticated users update own folder" ON storage.objects;
CREATE POLICY "Authenticated users update own folder"
    ON storage.objects FOR UPDATE
    TO authenticated
    USING (
        bucket_id = 'profile-media'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Authenticated users delete from own folder" ON storage.objects;
CREATE POLICY "Authenticated users delete from own folder"
    ON storage.objects FOR DELETE
    TO authenticated
    USING (
        bucket_id = 'profile-media'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

-- ----------------------------------------------------------------------------
-- 8. REALTIME FILTRADO POR USUARIO EN `matches` Y `user_blocks`
-- ----------------------------------------------------------------------------
ALTER TABLE public.matches REPLICA IDENTITY FULL;
ALTER TABLE public.user_blocks REPLICA IDENTITY FULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'user_blocks'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.user_blocks;
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';
