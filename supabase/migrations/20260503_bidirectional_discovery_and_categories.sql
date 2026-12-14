-- ============================================================================
-- Migración incremental: Compatibilidad bidireccional real, nueva taxonomía de
-- 3 categorías (Música, Deportes y Cultura y expresión) y renombrado del
-- primer juego a «Piezas y palabras» en resúmenes de servidor.
--
-- Idempotente y no destructiva: mantiene intactas todas las políticas RLS,
-- permisos de columna en public.profiles, private_security y cifrado AES-256.
-- ============================================================================

-- 1. Helper de coincidencia jerárquica de disciplinas
--    - Soporta 'Avanzado/Profesional' y su equivalencia con 'Avanzado'/'Profesional'
--    - Soporta 'musica-estilo-todos' de forma simétrica dentro de Estilos musicales
--    - Actualiza el respaldo legacy de p_profile_instruments a los nuevos IDs de
--      Música -> Instrumentos y especialidades (Piano, Guitarra, Percusión, Voz,
--      Saxofón, Bajo, Otros)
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

    IF p_profile_disciplines IS NOT NULL
       AND jsonb_typeof(p_profile_disciplines) = 'array'
       AND jsonb_array_length(p_profile_disciplines) > 0 THEN
        IF EXISTS (
            SELECT 1
            FROM jsonb_array_elements(p_profile_disciplines) AS cand
            WHERE (
                cand->>'id' = v_crit_id
                -- Opción "Todos" dentro de Estilos musicales (simétrica en ambas direcciones)
                OR (
                    v_crit_id = 'musica-estilo-todos'
                    AND (
                        cand->>'id' = 'musica-estilos'
                        OR cand->>'id' LIKE 'musica-estilo-%'
                        OR cand->>'id' IN ('any-musica-estilos', 'any-musica')
                    )
                )
                OR (
                    cand->>'id' = 'musica-estilo-todos'
                    AND (
                        v_crit_id = 'musica-estilos'
                        OR v_crit_id LIKE 'musica-estilo-%'
                        OR v_crit_id IN ('any-musica-estilos', 'any-musica')
                    )
                )
                -- Comodín de rama en el criterio (`any-*`)
                OR (
                    v_crit_id LIKE 'any-%'
                    AND (
                        cand->>'id' = substring(v_crit_id FROM 5)
                        OR cand->>'id' LIKE (substring(v_crit_id FROM 5) || '-%')
                        OR (v_crit_id = 'any-musica-estilos' AND cand->>'id' LIKE 'musica-estilo-%')
                        OR (v_crit_id = 'any-musica-instrumentos' AND (cand->>'id') = ANY(v_music_instrument_ids))
                        OR (v_crit_id = 'any-cultura-expresion' AND cand->>'id' LIKE 'cultura-%')
                        OR (
                            v_crit_path IS NOT NULL
                            AND jsonb_typeof(cand->'branchPath') = 'array'
                            AND (cand->'branchPath') @> v_crit_path
                        )
                    )
                )
                -- Comodín de rama en el perfil (`any-*`)
                OR (
                    cand->>'id' LIKE 'any-%'
                    AND (
                        v_crit_id = substring(cand->>'id' FROM 5)
                        OR v_crit_id LIKE (substring(cand->>'id' FROM 5) || '-%')
                        OR (cand->>'id' = 'any-musica-estilos' AND v_crit_id LIKE 'musica-estilo-%')
                        OR (cand->>'id' = 'any-musica-instrumentos' AND v_crit_id = ANY(v_music_instrument_ids))
                        OR (cand->>'id' = 'any-cultura-expresion' AND v_crit_id LIKE 'cultura-%')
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
                OR (
                    v_crit_level IN ('Avanzado', 'Avanzado/Profesional', 'Profesional')
                    AND cand->>'level' IN ('Avanzado', 'Avanzado/Profesional', 'Profesional')
                )
            )
        ) THEN
            RETURN TRUE;
        END IF;
    END IF;

    -- Compatibilidad legacy con `p_profile_instruments` usando los nuevos IDs de Música -> Instrumentos y especialidades
    IF (
        p_profile_disciplines IS NULL
        OR jsonb_typeof(p_profile_disciplines) <> 'array'
        OR jsonb_array_length(p_profile_disciplines) = 0
    ) AND cardinality(COALESCE(p_profile_instruments, '{}'::public.instrument_type[])) > 0 THEN
        IF v_crit_level IS NULL
           OR p_profile_level::text = v_crit_level
           OR (
               v_crit_level IN ('Avanzado', 'Avanzado/Profesional', 'Profesional')
               AND p_profile_level::text IN ('Avanzado', 'Profesional')
           ) THEN
            IF v_crit_id IN ('any-musica', 'any-musica-instrumentos') THEN
                RETURN TRUE;
            ELSIF v_crit_id = 'musica-piano'
                  AND 'Piano'::public.instrument_type = ANY(p_profile_instruments) THEN
                RETURN TRUE;
            ELSIF v_crit_id = 'musica-guitarra'
                  AND 'Guitarra'::public.instrument_type = ANY(p_profile_instruments) THEN
                RETURN TRUE;
            ELSIF v_crit_id = 'musica-percusion'
                  AND 'Batería'::public.instrument_type = ANY(p_profile_instruments) THEN
                RETURN TRUE;
            ELSIF v_crit_id = 'musica-voz'
                  AND 'Cantante'::public.instrument_type = ANY(p_profile_instruments) THEN
                RETURN TRUE;
            ELSIF v_crit_id = 'musica-saxofon'
                  AND 'Otro'::public.instrument_type = ANY(p_profile_instruments) THEN
                RETURN TRUE;
            ELSIF v_crit_id = 'musica-bajo'
                  AND 'Bajo'::public.instrument_type = ANY(p_profile_instruments) THEN
                RETURN TRUE;
            ELSIF v_crit_id = 'musica-otros'
                  AND (
                      'Otro'::public.instrument_type = ANY(p_profile_instruments)
                      OR 'Mesa de mezclas'::public.instrument_type = ANY(p_profile_instruments)
                  ) THEN
                RETURN TRUE;
            END IF;
        END IF;
    END IF;

    RETURN FALSE;
END;
$$;

-- 2. RPC get_discovery_feed con compatibilidad bidireccional estricta en servidor
--    (excluye seeking_disciplines del RETURNS TABLE)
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

    -- Sin "Mi perfil" o sin "Qué busco" no existe compatibilidad bidireccional: retornar vacío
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
                (
                    SELECT COUNT(*)::INT
                    FROM jsonb_array_elements(v_user_seeking) AS seek_crit
                    WHERE public.profile_matches_discipline_criterion(
                        p.disciplines_profile,
                        p.instruments,
                        p.level,
                        seek_crit
                    )
                ) + (
                    SELECT COUNT(*)::INT
                    FROM jsonb_array_elements(p.seeking_disciplines) AS cand_seek_crit
                    WHERE public.profile_matches_discipline_criterion(
                        v_user_disciplines,
                        v_user_instruments,
                        v_user_level,
                        cand_seek_crit
                    )
                )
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
              cardinality(p.instruments) > 0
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
          -- Filtros opcionales adicionales del panel lateral dentro del subconjunto mutuamente compatible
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

-- 3. RPC resolve_shared_choice_stage con el nuevo nombre «Piezas y palabras»
CREATE OR REPLACE FUNCTION public.resolve_shared_choice_stage(
    p_match_id UUID,
    p_stage_number SMALLINT
)
RETURNS public.straik_experiences
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private_security
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_user1 UUID;
    v_user2 UUID;
    v_row public.straik_experiences;
    v_stage_key TEXT := p_stage_number::text;
    v_existing_stage JSONB;
    v_choice JSONB;
    v_phase TEXT;
    v_s1 JSONB;
    v_s2 JSONB;
    v_pair1 TEXT[];
    v_pair2 TEXT[];
    v_overlap TEXT[];
    v_tied_pair TEXT[];
    v_pick1 TEXT;
    v_pick2 TEXT;
    v_winner TEXT;
    v_res_mode TEXT;
    v_score INT;
    v_summary TEXT;
    v_stage_label TEXT;
    v_game_title TEXT;
    v_now TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
    v_final_choice JSONB;
    v_next_stage JSONB;
    v_reward JSONB;
    v_next_rewards JSONB;
    v_valid_games CONSTANT TEXT[] := ARRAY['private_word_tetris', 'image_word_association', 'the_impostor'];
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF p_stage_number NOT IN (4, 5) THEN
        RAISE EXCEPTION 'Esta función solo aplica a las Etapas 4 y 5';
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

    IF public.is_straik_stage_completed(v_row.stage_results, p_stage_number) THEN
        RETURN v_row;
    END IF;

    IF v_row.status <> 'active' OR v_row.current_stage <> p_stage_number THEN
        RAISE EXCEPTION 'Solo se puede resolver la etapa activa actual (%)', v_row.current_stage;
    END IF;

    -- Verificar orden secuencial estricto de etapas anteriores
    IF NOT (
        public.is_straik_stage_completed(v_row.stage_results, 1::smallint)
        AND public.is_straik_stage_completed(v_row.stage_results, 2::smallint)
        AND public.is_straik_stage_completed(v_row.stage_results, 3::smallint)
        AND (p_stage_number = 4 OR public.is_straik_stage_completed(v_row.stage_results, 4::smallint))
    ) THEN
        RAISE EXCEPTION 'Debes completar las etapas anteriores antes de resolver la Etapa %', p_stage_number;
    END IF;

    -- Leer y descifrar ambos secretos bloqueados en servidor
    SELECT private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload)
    INTO v_s1
    FROM public.straik_stage_secrets s
    WHERE s.match_id = p_match_id
      AND s.stage_number = p_stage_number
      AND s.user_id = v_user1
      AND s.is_locked = TRUE;

    SELECT private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload)
    INTO v_s2
    FROM public.straik_stage_secrets s
    WHERE s.match_id = p_match_id
      AND s.stage_number = p_stage_number
      AND s.user_id = v_user2
      AND s.is_locked = TRUE;

    IF v_s1 IS NULL OR v_s2 IS NULL THEN
        RETURN v_row;
    END IF;

    v_existing_stage := COALESCE(v_row.stage_results -> v_stage_key, '{}'::jsonb);
    v_choice := COALESCE(
        v_existing_stage -> 'shared_choice_state',
        jsonb_build_object(
            'stageNumber', p_stage_number,
            'seed', v_row.seed,
            'phase', 'pick_two',
            'phase1SubmittedBy', jsonb_build_object(v_user1::text, TRUE, v_user2::text, TRUE),
            'phase2SubmittedBy', '{}'::jsonb
        )
    );
    v_phase := COALESCE(v_choice ->> 'phase', 'pick_two');
    v_stage_label := CASE WHEN p_stage_number = 4 THEN 'Primera elección compartida' ELSE 'Segunda elección compartida' END;

    SELECT ARRAY(
        SELECT DISTINCT g
        FROM jsonb_array_elements_text(COALESCE(v_s1 -> 'selectedPair', '[]'::jsonb)) AS g
        WHERE g = ANY(v_valid_games)
        ORDER BY array_position(v_valid_games, g)
    ) INTO v_pair1;

    SELECT ARRAY(
        SELECT DISTINCT g
        FROM jsonb_array_elements_text(COALESCE(v_s2 -> 'selectedPair', '[]'::jsonb)) AS g
        WHERE g = ANY(v_valid_games)
        ORDER BY array_position(v_valid_games, g)
    ) INTO v_pair2;

    IF cardinality(v_pair1) <> 2 OR cardinality(v_pair2) <> 2 THEN
        RETURN v_row;
    END IF;

    IF v_phase = 'pick_two' THEN
        SELECT ARRAY(
            SELECT g
            FROM unnest(v_pair1) AS g
            WHERE g = ANY(v_pair2)
            ORDER BY array_position(v_valid_games, g)
        ) INTO v_overlap;

        IF cardinality(v_overlap) = 2 THEN
            v_final_choice := v_choice || jsonb_build_object(
                'stageNumber', p_stage_number,
                'seed', v_row.seed,
                'phase', 'tiebreak_one',
                'phase1SubmittedBy', jsonb_build_object(v_user1::text, TRUE, v_user2::text, TRUE),
                'phase1RevealedPairs', jsonb_build_object(
                    v_user1::text, to_jsonb(v_pair1),
                    v_user2::text, to_jsonb(v_pair2)
                ),
                'tiedPair', to_jsonb(v_overlap),
                'phase2SubmittedBy', '{}'::jsonb
            );

            v_next_stage := jsonb_build_object(
                'stage', p_stage_number,
                'outcome', 'pending',
                'submitted_by', jsonb_build_object(v_user1::text, TRUE, v_user2::text, TRUE),
                'revealed', FALSE,
                'score', 0,
                'summary', NULL,
                'shared_choice_state', v_final_choice,
                'completed_at', NULL
            );

            UPDATE public.straik_experiences e
            SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY[v_stage_key], v_next_stage, TRUE),
                updated_at = NOW()
            WHERE e.match_id = p_match_id
            RETURNING * INTO v_row;

            RETURN v_row;
        END IF;

        v_winner := v_overlap[1];
        v_res_mode := 'unique_overlap';
        v_score := 300;
        v_game_title := CASE v_winner
            WHEN 'private_word_tetris' THEN 'Piezas y palabras'
            WHEN 'image_word_association' THEN 'Asociación de imágenes y palabras'
            ELSE 'El impostor'
        END;
        v_summary := v_stage_label || ' resuelta por coincidencia única: «' || v_game_title || '» fue el juego común entre vuestros dos pares.';

        v_final_choice := v_choice || jsonb_build_object(
            'stageNumber', p_stage_number,
            'seed', v_row.seed,
            'phase', 'resolved',
            'phase1SubmittedBy', jsonb_build_object(v_user1::text, TRUE, v_user2::text, TRUE),
            'phase1RevealedPairs', jsonb_build_object(
                v_user1::text, to_jsonb(v_pair1),
                v_user2::text, to_jsonb(v_pair2)
            ),
            'winningGameId', v_winner,
            'resolutionMode', v_res_mode,
            'resolutionSummary', v_summary,
            'resolvedAt', v_now
        );
    ELSIF v_phase = 'tiebreak_one' THEN
        SELECT ARRAY(
            SELECT g
            FROM jsonb_array_elements_text(COALESCE(v_choice -> 'tiedPair', '[]'::jsonb)) AS g
            WHERE g = ANY(v_valid_games)
            ORDER BY array_position(v_valid_games, g)
        ) INTO v_tied_pair;

        v_pick1 := NULLIF(btrim(COALESCE(v_s1 ->> 'tiebreakPick', '')), '');
        v_pick2 := NULLIF(btrim(COALESCE(v_s2 ->> 'tiebreakPick', '')), '');

        IF cardinality(v_tied_pair) <> 2
           OR v_pick1 IS NULL OR NOT (v_pick1 = ANY(v_tied_pair))
           OR v_pick2 IS NULL OR NOT (v_pick2 = ANY(v_tied_pair)) THEN
            RETURN v_row;
        END IF;

        IF v_pick1 = v_pick2 THEN
            v_winner := v_pick1;
            v_res_mode := 'tiebreak_unanimous';
            v_score := 300;
        ELSE
            v_winner := v_tied_pair[
                1 + (abs(hashtext('straikfail:tiebreak:' || v_row.seed || ':' || p_stage_number::text || ':' || v_tied_pair[1] || ':' || v_tied_pair[2])) % 2)
            ];
            v_res_mode := 'tiebreak_random';
            v_score := 250;
        END IF;

        v_game_title := CASE v_winner
            WHEN 'private_word_tetris' THEN 'Piezas y palabras'
            WHEN 'image_word_association' THEN 'Asociación de imágenes y palabras'
            ELSE 'El impostor'
        END;

        IF v_res_mode = 'tiebreak_unanimous' THEN
            v_summary := v_stage_label || ' resuelta por unanimidad en el desempate: ambos elegisteis «' || v_game_title || '» entre las dos opciones empatadas.';
        ELSE
            v_summary := v_stage_label || ' resuelta por desempate aleatorio: como elegisteis opciones distintas en la segunda ronda, el sistema seleccionó «' || v_game_title || '».';
        END IF;

        v_final_choice := v_choice || jsonb_build_object(
            'stageNumber', p_stage_number,
            'seed', v_row.seed,
            'phase', 'resolved',
            'phase2SubmittedBy', jsonb_build_object(v_user1::text, TRUE, v_user2::text, TRUE),
            'phase2RevealedPicks', jsonb_build_object(
                v_user1::text, v_pick1,
                v_user2::text, v_pick2
            ),
            'winningGameId', v_winner,
            'resolutionMode', v_res_mode,
            'resolutionSummary', v_summary,
            'resolvedAt', v_now
        );
    ELSE
        RETURN v_row;
    END IF;

    UPDATE public.straik_stage_secrets
    SET is_revealed = TRUE,
        updated_at = NOW()
    WHERE match_id = p_match_id
      AND stage_number = p_stage_number;

    IF p_stage_number = 4 THEN
        UPDATE public.straik_plan_proposals
        SET is_revealed = TRUE,
            updated_at = NOW()
        WHERE match_id = p_match_id;
    END IF;

    v_next_stage := jsonb_build_object(
        'stage', p_stage_number,
        'outcome', 'won',
        'resolution_type', 'completed',
        'submitted_by', jsonb_build_object(v_user1::text, TRUE, v_user2::text, TRUE),
        'revealed', TRUE,
        'score', v_score,
        'summary', v_summary,
        'revealed_secrets', jsonb_build_object(
            v_user1::text, v_s1,
            v_user2::text, v_s2
        ),
        'shared_choice_state', v_final_choice,
        'completed_at', v_now
    );

    v_reward := private_security.build_stage_reward_json(p_stage_number, 'won');

    SELECT COALESCE(jsonb_agg(elem ORDER BY COALESCE((elem ->> 'stage')::int, 0)), '[]'::jsonb)
    INTO v_next_rewards
    FROM (
        SELECT elem
        FROM jsonb_array_elements(COALESCE(v_row.unlocked_rewards, '[]'::jsonb)) AS elem
        WHERE COALESCE((elem ->> 'stage')::int, -1) <> p_stage_number
        UNION ALL
        SELECT v_reward
    ) AS combined;

    UPDATE public.straik_experiences e
    SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY[v_stage_key], v_next_stage, TRUE),
        unlocked_rewards = v_next_rewards,
        status = CASE WHEN p_stage_number = 5 THEN 'completed' ELSE e.status END,
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

-- 4. Permisos explícitos de mínimo privilegio sobre las RPCs actualizadas
REVOKE ALL ON FUNCTION public.profile_matches_discipline_criterion(
    JSONB,
    public.instrument_type[],
    public.skill_level,
    JSONB
) FROM PUBLIC;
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

REVOKE ALL ON FUNCTION public.resolve_shared_choice_stage(UUID, SMALLINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_shared_choice_stage(UUID, SMALLINT) TO authenticated;

-- Recargar caché de esquema en PostgREST
NOTIFY pgrst, 'reload schema';
