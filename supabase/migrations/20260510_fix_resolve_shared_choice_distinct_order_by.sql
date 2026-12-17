-- ============================================================================
-- MIGRACIÓN: 20260510_fix_resolve_shared_choice_distinct_order_by.sql
-- ============================================================================
-- Corrige el error PostgreSQL 42P10:
--   "for SELECT DISTINCT, ORDER BY expressions must appear in select list"
-- producido en `public.resolve_shared_choice_stage` cuando ambos participantes
-- habían bloqueado su selección de 2 de 3 juegos en las Etapas 4 y 5.
--
-- Causa raíz:
--   Las subconsultas de canonización de `v_pair1` y `v_pair2` ejecutaban
--   `SELECT DISTINCT g ... ORDER BY array_position(v_valid_games, g)` sin
--   incluir la expresión `array_position(...)` en el `SELECT` list.
--
-- Corrección:
--   1. Sustituye `SELECT DISTINCT g ... ORDER BY array_position(...)` por
--      `unnest(v_valid_games) WITH ORDINALITY AS vg(game_id, ord)` filtrado
--      por pertenencia a `selectedPair`, garantizando deduplicación, validación
--      de catálogo y orden canónico sin conflicto SQL.
--   2. Aplica el mismo patrón seguro para `v_overlap` y `v_tied_pair`, y mueve
--      la extracción de `v_pair1`/`v_pair2` dentro de la rama `v_phase = 'pick_two'`
--      para que la Fase 2 (`tiebreak_one`) no dependa de reenviar `selectedPair`.
--   3. Preserva intactas las reglas de juego, cifrado AES-256 en
--      `private_security`, seguridad `SECURITY DEFINER` y permisos `authenticated`.
-- ============================================================================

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

    -- Si aún falta alguno de los dos participantes, no se revela nada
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

    IF v_phase = 'pick_two' THEN
        -- Extraer y canonizar pares válidos de 2 juegos distintos respetando el orden canónico
        -- sin usar SELECT DISTINCT con expresiones de ORDER BY fuera del SELECT list
        SELECT ARRAY(
            SELECT vg.game_id
            FROM unnest(v_valid_games) WITH ORDINALITY AS vg(game_id, ord)
            WHERE vg.game_id IN (
                SELECT elem
                FROM jsonb_array_elements_text(
                    CASE WHEN jsonb_typeof(v_s1 -> 'selectedPair') = 'array'
                         THEN v_s1 -> 'selectedPair'
                         ELSE '[]'::jsonb
                    END
                ) AS elem
            )
            ORDER BY vg.ord
        ) INTO v_pair1;

        SELECT ARRAY(
            SELECT vg.game_id
            FROM unnest(v_valid_games) WITH ORDINALITY AS vg(game_id, ord)
            WHERE vg.game_id IN (
                SELECT elem
                FROM jsonb_array_elements_text(
                    CASE WHEN jsonb_typeof(v_s2 -> 'selectedPair') = 'array'
                         THEN v_s2 -> 'selectedPair'
                         ELSE '[]'::jsonb
                    END
                ) AS elem
            )
            ORDER BY vg.ord
        ) INTO v_pair2;

        IF cardinality(v_pair1) <> 2 OR cardinality(v_pair2) <> 2 THEN
            RETURN v_row;
        END IF;

        SELECT ARRAY(
            SELECT vg.game_id
            FROM unnest(v_valid_games) WITH ORDINALITY AS vg(game_id, ord)
            WHERE vg.game_id = ANY(v_pair1)
              AND vg.game_id = ANY(v_pair2)
            ORDER BY vg.ord
        ) INTO v_overlap;

        IF cardinality(v_overlap) < 1 THEN
            RETURN v_row;
        END IF;

        IF cardinality(v_overlap) = 2 THEN
            -- Mismo par exacto: abrir Fase 2 de desempate manteniendo is_revealed = FALSE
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
                'forfeit_requested_by', COALESCE(v_existing_stage -> 'forfeit_requested_by', '{}'::jsonb),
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

        -- Intersección única de 1 juego: resolución inmediata autoritativa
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
            SELECT vg.game_id
            FROM unnest(v_valid_games) WITH ORDINALITY AS vg(game_id, ord)
            WHERE vg.game_id IN (
                SELECT elem
                FROM jsonb_array_elements_text(
                    CASE WHEN jsonb_typeof(v_choice -> 'tiedPair') = 'array'
                         THEN v_choice -> 'tiedPair'
                         ELSE '[]'::jsonb
                    END
                ) AS elem
            )
            ORDER BY vg.ord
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
                1 + (abs(hashtext('straikfail:tiebreak:' || v_row.seed || ':' || p_stage_number::text || ':' || v_tied_pair[1] || ':' || v_tied_pair[2])::bigint) % 2)::int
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

    -- Marcar secretos de la etapa como revelados en servidor
    UPDATE public.straik_stage_secrets
    SET is_revealed = TRUE,
        updated_at = NOW()
    WHERE match_id = p_match_id
      AND stage_number = p_stage_number;

    -- Al completar Etapa 4, revelar las propuestas personalizadas de plan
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
        'forfeit_requested_by', '{}'::jsonb,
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

REVOKE ALL ON FUNCTION public.resolve_shared_choice_stage(UUID, SMALLINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_shared_choice_stage(UUID, SMALLINT) TO authenticated;

NOTIFY pgrst, 'reload schema';
