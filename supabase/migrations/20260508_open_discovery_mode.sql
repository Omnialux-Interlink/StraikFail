-- ============================================================================
-- MIGRACIÓN INCREMENTAL: 20260508_open_discovery_mode.sql
-- Modo de descubrimiento abierto ("Ver a todo el mundo") en `get_discovery_feed`
-- manteniendo compatibilidad bidireccional estricta por defecto (`p_browse_all = FALSE`),
-- privacidad de `seeking_disciplines`, bloqueos bidireccionales y filtros manuales.
-- Idempotente y segura para ejecutar sobre proyectos existentes.
-- ============================================================================

DROP FUNCTION IF EXISTS public.get_discovery_feed(
    DOUBLE PRECISION,
    INT,
    public.instrument_type[],
    public.genre_type[],
    JSONB,
    TEXT,
    BOOLEAN
);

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
    v_has_disciplines_filter BOOLEAN := (
        p_disciplines IS NOT NULL
        AND jsonb_typeof(p_disciplines) = 'array'
        AND jsonb_array_length(p_disciplines) > 0
    );
    v_clean_level TEXT := NULLIF(btrim(COALESCE(p_level, '')), '');
    v_all_spain BOOLEAN := COALESCE(p_all_spain, FALSE);
    v_browse_all BOOLEAN := COALESCE(p_browse_all, FALSE);
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF v_clean_level = 'Cualquiera' THEN
        v_clean_level := NULL;
    END IF;

    -- Obtener coordenadas opcionales, disciplinas ofrecidas y preferencias privadas "Qué busco" del usuario autenticado
    SELECT
        c.latitude,
        c.longitude,
        COALESCE(p.disciplines_profile, '[]'::jsonb),
        COALESCE(p.instruments, '{}'::public.instrument_type[]),
        p.level,
        COALESCE(p.seeking_disciplines, '[]'::jsonb)
    INTO
        v_user_lat,
        v_user_lon,
        v_user_disciplines,
        v_user_instruments,
        v_user_level,
        v_user_seeking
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
           OR jsonb_array_length(v_user_seeking) = 0 THEN
            RETURN;
        END IF;

        IF (
            v_user_disciplines IS NULL
            OR jsonb_typeof(v_user_disciplines) <> 'array'
            OR jsonb_array_length(v_user_disciplines) = 0
        ) AND cardinality(COALESCE(v_user_instruments, '{}'::public.instrument_type[])) = 0 THEN
            RETURN;
        END IF;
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
            (
                CASE
                    WHEN v_user_seeking IS NOT NULL
                         AND jsonb_typeof(v_user_seeking) = 'array'
                         AND jsonb_array_length(v_user_seeking) > 0 THEN
                        (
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
                END +
                CASE
                    WHEN p.seeking_disciplines IS NOT NULL
                         AND jsonb_typeof(p.seeking_disciplines) = 'array'
                         AND jsonb_array_length(p.seeking_disciplines) > 0 THEN
                        (
                            SELECT COUNT(*)::INT
                            FROM jsonb_array_elements(p.seeking_disciplines) AS cand_seek_crit
                            WHERE public.profile_matches_discipline_criterion(
                                v_user_disciplines,
                                v_user_instruments,
                                v_user_level,
                                cand_seek_crit
                            )
                        )
                    ELSE 0
                END
            ) AS affinity_score,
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
            END AS raw_distance_km
        FROM public.profiles p
        LEFT JOIN public.cities_spain c ON c.id = p.city_id
        WHERE p.id <> v_user_id
          AND (
              v_all_spain
              OR (p.city_id IS NOT NULL AND c.latitude IS NOT NULL AND c.longitude IS NOT NULL)
          )
          AND (
              v_browse_all
              OR (
                  (
                      cardinality(COALESCE(p.instruments, '{}'::public.instrument_type[])) > 0
                      OR (
                          jsonb_typeof(p.disciplines_profile) = 'array'
                          AND jsonb_array_length(p.disciplines_profile) > 0
                      )
                  )
                  -- Dirección 1 (Usuario -> Candidato): el candidato encaja con al menos una preferencia de v_user_seeking
                  AND jsonb_typeof(v_user_seeking) = 'array'
                  AND jsonb_array_length(v_user_seeking) > 0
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
                  -- Dirección 2 (Candidato -> Usuario): el usuario encaja con al menos una preferencia de p.seeking_disciplines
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
          -- Filtros opcionales adicionales del panel lateral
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
        CASE
            WHEN cd.raw_distance_km IS NOT NULL
                THEN ROUND(cd.raw_distance_km::numeric, 1)
            ELSE NULL::numeric(6, 1)
        END AS distance_km
    FROM candidate_distances cd
    WHERE v_all_spain
       OR p_radius_km IS NULL
       OR (cd.raw_distance_km IS NOT NULL AND cd.raw_distance_km <= p_radius_km)
    ORDER BY
        (CASE WHEN cd.affinity_score > 0 THEN 0 ELSE 1 END) ASC,
        cd.affinity_score DESC,
        cd.raw_distance_km ASC NULLS LAST,
        cd.id ASC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 10), 100));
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

NOTIFY pgrst, 'reload schema';
