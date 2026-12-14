-- ============================================================================
-- STRAIKFAIL - MIGRACIÓN INCREMENTAL (2026-05-07)
-- Autoridad en servidor, resolución asíncrona Etapas 2/3, atomicidad/idempotencia
-- de save_straik_stage_secret, validación estricta de victoria y limpieza legacy
-- ============================================================================
-- Migración idempotente que mantiene intactos:
--   - Esquema `private_security` y cifrado AES-256 en reposo (`pgcrypto` / Vault)
--   - Políticas RLS y permisos de columna en `public.profiles`
--   - Resto de tablas, triggers y RPCs existentes
-- ============================================================================

-- 1. Alineación legacy en `public.profile_matches_discipline_criterion`:
--    Elimina la rama `musica-saxofon` <-> `'Otro'` para que `'Otro'` solo coincida
--    con `'musica-otros'`, `'any-musica'` y `'any-musica-instrumentos'`.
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

-- 2. Eliminación de RPCs redundantes
DROP FUNCTION IF EXISTS public.get_own_external_contacts();
DROP FUNCTION IF EXISTS public.get_straik_unlocked_contacts(UUID);

-- 3. Atomicidad e idempotencia en `public.save_straik_stage_secret`
CREATE OR REPLACE FUNCTION public.save_straik_stage_secret(
    p_match_id UUID,
    p_stage_number SMALLINT,
    p_secret_payload JSONB,
    p_is_locked BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    match_id UUID,
    stage_number SMALLINT,
    user_id UUID,
    secret_payload JSONB,
    is_locked BOOLEAN,
    is_revealed BOOLEAN,
    updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private_security
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_user1 UUID;
    v_user2 UUID;
    v_exp public.straik_experiences;
    v_encrypted BYTEA;
    v_has_existing BOOLEAN := FALSE;
    v_existing_locked BOOLEAN := FALSE;
    v_existing_revealed BOOLEAN := FALSE;
    v_existing_decrypted JSONB;
    v_existing_updated_at TIMESTAMPTZ;
    v_is_idempotent_locked BOOLEAN := FALSE;
    v_saved_updated_at TIMESTAMPTZ;
    v_effective_locked BOOLEAN := FALSE;
    v_stage_key TEXT := p_stage_number::text;
    v_existing_stage JSONB;
    v_next_stage JSONB;
    v_existing_submitted JSONB;
    v_existing_game JSONB;
    v_named_by JSONB;
    v_choice JSONB;
    v_choice_phase TEXT;
    v_valid_pair_count INT;
    v_tied_pair JSONB;
    v_tiebreak_pick TEXT;
    v_p1_submitted JSONB;
    v_p2_submitted JSONB;
    v_valid_games CONSTANT TEXT[] := ARRAY['private_word_tetris', 'image_word_association', 'the_impostor'];
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF p_stage_number < 1 OR p_stage_number > 5 THEN
        RAISE EXCEPTION 'Etapa inválida';
    END IF;

    IF p_secret_payload IS NULL OR jsonb_typeof(p_secret_payload) <> 'object' THEN
        RAISE EXCEPTION 'Payload secreto inválido';
    END IF;

    IF COALESCE(p_secret_payload ->> 'kind', '') <> ('stage' || p_stage_number::text) THEN
        RAISE EXCEPTION 'El tipo de secreto no corresponde a la etapa indicada';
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
    INTO v_exp
    FROM public.straik_experiences e
    WHERE e.match_id = p_match_id
    FOR UPDATE;

    IF v_exp.match_id IS NULL THEN
        RAISE EXCEPTION 'Experiencia del Straik no encontrada';
    END IF;

    IF v_exp.status <> 'active' OR v_exp.current_stage <> p_stage_number THEN
        RAISE EXCEPTION 'Solo se pueden guardar secretos en la etapa activa actual';
    END IF;

    IF public.is_straik_stage_completed(v_exp.stage_results, p_stage_number) THEN
        RAISE EXCEPTION 'La etapa ya está completada y sus secretos son inmutables';
    END IF;

    SELECT
        TRUE,
        COALESCE(s.is_locked, FALSE),
        COALESCE(s.is_revealed, FALSE),
        private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload),
        s.updated_at
    INTO
        v_has_existing,
        v_existing_locked,
        v_existing_revealed,
        v_existing_decrypted,
        v_existing_updated_at
    FROM public.straik_stage_secrets s
    WHERE s.match_id = p_match_id
      AND s.stage_number = p_stage_number
      AND s.user_id = v_uid
    FOR UPDATE;

    IF COALESCE(v_existing_revealed, FALSE) = TRUE THEN
        RAISE EXCEPTION 'No se puede modificar un secreto ya revelado';
    END IF;

    -- Idempotencia: si ya existe una fila bloqueada con exactamente el mismo secreto descifrado,
    -- no lanzar error; garantizar sincronización de flags en straik_experiences y devolver la fila existente.
    v_is_idempotent_locked := (
        COALESCE(v_has_existing, FALSE) = TRUE
        AND COALESCE(v_existing_locked, FALSE) = TRUE
        AND v_existing_decrypted IS NOT NULL
        AND v_existing_decrypted = p_secret_payload
    );

    IF COALESCE(v_existing_locked, FALSE) = TRUE AND NOT v_is_idempotent_locked THEN
        IF p_stage_number = 1 THEN
            RAISE EXCEPTION 'Tus nombres secretos de la Etapa 1 ya están bloqueados';
        ELSIF p_stage_number IN (4, 5)
              AND COALESCE(v_exp.stage_results -> v_stage_key -> 'shared_choice_state' ->> 'phase', 'pick_two') <> 'tiebreak_one' THEN
            RAISE EXCEPTION 'Tu elección de Fase 1 ya está bloqueada';
        END IF;
    END IF;

    IF v_is_idempotent_locked THEN
        v_saved_updated_at := v_existing_updated_at;
        v_effective_locked := TRUE;
    ELSE
        v_encrypted := private_security.encrypt_stage_secret(p_secret_payload);
        v_effective_locked := COALESCE(p_is_locked, FALSE);

        INSERT INTO public.straik_stage_secrets (
            match_id,
            stage_number,
            user_id,
            secret_payload,
            encrypted_payload,
            encryption_version,
            is_locked,
            is_revealed,
            updated_at
        )
        VALUES (
            p_match_id,
            p_stage_number,
            v_uid,
            NULL,
            v_encrypted,
            1,
            v_effective_locked,
            FALSE,
            NOW()
        )
        ON CONFLICT ON CONSTRAINT uq_straik_stage_secrets_pair DO UPDATE SET
            secret_payload = NULL,
            encrypted_payload = EXCLUDED.encrypted_payload,
            encryption_version = 1,
            is_locked = EXCLUDED.is_locked,
            updated_at = NOW()
        RETURNING straik_stage_secrets.updated_at INTO v_saved_updated_at;
    END IF;

    -- Sincronización atómica de flags en public.straik_experiences cuando el secreto queda bloqueado
    IF v_effective_locked THEN
        IF p_stage_number = 1 THEN
            v_existing_stage := jsonb_build_object(
                'stage', 1,
                'outcome', 'pending',
                'submitted_by', '{}'::jsonb,
                'forfeit_requested_by', '{}'::jsonb,
                'revealed', FALSE,
                'score', 0,
                'summary', NULL,
                'completed_at', NULL
            ) || COALESCE(v_exp.stage_results -> '1', '{}'::jsonb);

            v_existing_submitted := COALESCE(v_existing_stage -> 'submitted_by', '{}'::jsonb)
                || jsonb_build_object(v_uid::text, TRUE);
            v_next_stage := jsonb_set(v_existing_stage, '{submitted_by}', v_existing_submitted, TRUE);

            v_existing_game := CASE
                WHEN jsonb_typeof(v_next_stage -> 'game_state') = 'object' THEN v_next_stage -> 'game_state'
                ELSE '{}'::jsonb
            END;
            v_named_by := COALESCE(v_existing_game -> 'namedBy', '{}'::jsonb)
                || jsonb_build_object(v_uid::text, TRUE);
            v_existing_game := jsonb_set(v_existing_game, '{namedBy}', v_named_by, TRUE);

            IF COALESCE((v_named_by ->> v_user1::text)::boolean, FALSE) = TRUE
               AND COALESCE((v_named_by ->> v_user2::text)::boolean, FALSE) = TRUE THEN
                v_existing_game := jsonb_set(v_existing_game, '{phase}', '"playing"'::jsonb, TRUE);
            ELSIF COALESCE(v_existing_game ->> 'phase', '') = '' THEN
                v_existing_game := jsonb_set(v_existing_game, '{phase}', '"naming"'::jsonb, TRUE);
            END IF;

            v_next_stage := jsonb_set(v_next_stage, '{game_state}', v_existing_game, TRUE);

            UPDATE public.straik_experiences e
            SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY['1'], v_next_stage, TRUE),
                updated_at = NOW()
            WHERE e.match_id = p_match_id;
        ELSIF p_stage_number IN (4, 5) THEN
            v_existing_stage := jsonb_build_object(
                'stage', p_stage_number,
                'outcome', 'pending',
                'submitted_by', '{}'::jsonb,
                'forfeit_requested_by', '{}'::jsonb,
                'revealed', FALSE,
                'score', 0,
                'summary', NULL,
                'completed_at', NULL
            ) || COALESCE(v_exp.stage_results -> v_stage_key, '{}'::jsonb);

            v_choice := CASE
                WHEN jsonb_typeof(v_existing_stage -> 'shared_choice_state') = 'object' THEN v_existing_stage -> 'shared_choice_state'
                ELSE jsonb_build_object(
                    'stageNumber', p_stage_number,
                    'seed', v_exp.seed,
                    'phase', 'pick_two',
                    'phase1SubmittedBy', '{}'::jsonb,
                    'phase2SubmittedBy', '{}'::jsonb
                )
            END;
            v_choice_phase := COALESCE(v_choice ->> 'phase', 'pick_two');

            IF v_choice_phase = 'pick_two' THEN
                SELECT COUNT(DISTINCT g)
                INTO v_valid_pair_count
                FROM jsonb_array_elements_text(
                    CASE WHEN jsonb_typeof(p_secret_payload -> 'selectedPair') = 'array'
                         THEN p_secret_payload -> 'selectedPair'
                         ELSE '[]'::jsonb
                    END
                ) AS g
                WHERE g = ANY(v_valid_games);

                IF v_valid_pair_count = 2 THEN
                    v_existing_submitted := COALESCE(v_existing_stage -> 'submitted_by', '{}'::jsonb)
                        || jsonb_build_object(v_uid::text, TRUE);
                    v_next_stage := jsonb_set(v_existing_stage, '{submitted_by}', v_existing_submitted, TRUE);
                    v_p1_submitted := COALESCE(v_choice -> 'phase1SubmittedBy', '{}'::jsonb)
                        || jsonb_build_object(v_uid::text, TRUE);
                    v_choice := jsonb_set(v_choice, '{phase1SubmittedBy}', v_p1_submitted, TRUE);
                    v_next_stage := jsonb_set(v_next_stage, '{shared_choice_state}', v_choice, TRUE);

                    UPDATE public.straik_experiences e
                    SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY[v_stage_key], v_next_stage, TRUE),
                        updated_at = NOW()
                    WHERE e.match_id = p_match_id;
                END IF;
            ELSIF v_choice_phase = 'tiebreak_one' THEN
                v_tied_pair := v_choice -> 'tiedPair';
                v_tiebreak_pick := NULLIF(btrim(COALESCE(p_secret_payload ->> 'tiebreakPick', '')), '');

                IF v_tiebreak_pick IS NOT NULL
                   AND jsonb_typeof(v_tied_pair) = 'array'
                   AND (v_tied_pair @> to_jsonb(v_tiebreak_pick)) THEN
                    v_p2_submitted := COALESCE(v_choice -> 'phase2SubmittedBy', '{}'::jsonb)
                        || jsonb_build_object(v_uid::text, TRUE);
                    v_choice := jsonb_set(v_choice, '{phase2SubmittedBy}', v_p2_submitted, TRUE);
                    v_next_stage := jsonb_set(v_existing_stage, '{shared_choice_state}', v_choice, TRUE);

                    UPDATE public.straik_experiences e
                    SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY[v_stage_key], v_next_stage, TRUE),
                        updated_at = NOW()
                    WHERE e.match_id = p_match_id;
                END IF;
            END IF;
        END IF;
    END IF;

    RETURN QUERY
    SELECT
        p_match_id,
        p_stage_number,
        v_uid,
        CASE WHEN v_is_idempotent_locked THEN v_existing_decrypted ELSE p_secret_payload END,
        v_effective_locked,
        FALSE,
        v_saved_updated_at;
END;
$$;

-- 4. Resolución en servidor de rondas de Etapa 2 (juego asíncrono sin depender del emisor)
CREATE OR REPLACE FUNCTION public.resolve_association_round(
    p_match_id UUID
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
    v_existing_stage JSONB;
    v_assoc JSONB;
    v_round_number INT;
    v_total_rounds INT;
    v_guessed_photo_id TEXT;
    v_clue_giver_text TEXT;
    v_clue_giver_id UUID;
    v_guesser_id UUID;
    v_clue_word TEXT;
    v_clue_secret JSONB;
    v_target_photo_id TEXT;
    v_is_hit BOOLEAN;
    v_completed_rounds_arr JSONB;
    v_existing_hits INT;
    v_next_hits_count INT;
    v_visible_photos TEXT[];
    v_deck_photos TEXT[];
    v_next_cursor INT;
    v_slot_pos INT;
    v_resolved_slot INT;
    v_candidate_photo TEXT;
    v_replacement_photo_id TEXT;
    v_idx INT;
    v_completed_round JSONB;
    v_next_completed_rounds JSONB;
    v_next_assoc JSONB;
    v_next_stage JSONB;
    v_outcome TEXT;
    v_resolution_type TEXT;
    v_score INT;
    v_finish_reason TEXT;
    v_revealed_secrets JSONB := '{}'::jsonb;
    v_reward JSONB;
    v_next_rewards JSONB;
    v_now TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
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

    SELECT *
    INTO v_row
    FROM public.straik_experiences e
    WHERE e.match_id = p_match_id
    FOR UPDATE;

    IF v_row.match_id IS NULL THEN
        RAISE EXCEPTION 'Experiencia del Straik no encontrada';
    END IF;

    IF public.is_straik_stage_completed(v_row.stage_results, 2::smallint) THEN
        RETURN v_row;
    END IF;

    IF v_row.status <> 'active' OR v_row.current_stage <> 2 THEN
        RAISE EXCEPTION 'La Etapa 2 no está activa actualmente';
    END IF;

    IF NOT public.is_straik_stage_completed(v_row.stage_results, 1::smallint) THEN
        RAISE EXCEPTION 'La Etapa 1 debe completarse antes de la Etapa 2';
    END IF;

    v_existing_stage := COALESCE(v_row.stage_results -> '2', '{}'::jsonb);
    v_assoc := v_existing_stage -> 'association_state';

    IF v_assoc IS NULL OR jsonb_typeof(v_assoc) <> 'object' THEN
        RAISE EXCEPTION 'Estado de la Etapa 2 no encontrado';
    END IF;

    v_round_number := COALESCE((v_assoc ->> 'roundNumber')::int, 1);
    v_total_rounds := GREATEST(1, COALESCE((v_assoc ->> 'totalRounds')::int, 6));
    v_completed_rounds_arr := CASE
        WHEN jsonb_typeof(v_assoc -> 'completedRounds') = 'array' THEN v_assoc -> 'completedRounds'
        ELSE '[]'::jsonb
    END;

    -- Idempotencia si la ronda actual ya fue resuelta por una llamada concurrente
    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(v_completed_rounds_arr) AS cr
        WHERE COALESCE((cr ->> 'roundNumber')::int, -1) = v_round_number
    ) THEN
        RETURN v_row;
    END IF;

    IF COALESCE(v_assoc ->> 'turnStep', '') <> 'confirm_reveal' THEN
        RAISE EXCEPTION 'La ronda actual de Etapa 2 no está en paso confirm_reveal';
    END IF;

    v_guessed_photo_id := NULLIF(btrim(COALESCE(v_assoc ->> 'guessedPhotoId', '')), '');
    IF v_guessed_photo_id IS NULL THEN
        RAISE EXCEPTION 'Falta guessedPhotoId para resolver la ronda de Etapa 2';
    END IF;

    v_clue_giver_text := NULLIF(btrim(COALESCE(v_assoc ->> 'clueGiverId', '')), '');
    IF v_clue_giver_text IS NULL THEN
        RAISE EXCEPTION 'Falta clueGiverId en association_state';
    END IF;

    v_clue_giver_id := v_clue_giver_text::uuid;
    IF v_clue_giver_id NOT IN (v_user1, v_user2) THEN
        RAISE EXCEPTION 'clueGiverId no pertenece a este Straik';
    END IF;

    v_guesser_id := CASE WHEN v_clue_giver_id = v_user1 THEN v_user2 ELSE v_user1 END;
    v_clue_word := COALESCE(NULLIF(btrim(v_assoc ->> 'publishedClueWord'), ''), '');

    SELECT private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload)
    INTO v_clue_secret
    FROM public.straik_stage_secrets s
    WHERE s.match_id = p_match_id
      AND s.stage_number = 2
      AND s.user_id = v_clue_giver_id;

    IF v_clue_secret IS NULL THEN
        RAISE EXCEPTION 'Secreto privado del emisor no encontrado para la Etapa 2';
    END IF;

    v_target_photo_id := NULLIF(
        btrim(
            COALESCE(
                v_clue_secret -> 'playerState' -> 'assignedTargetsByRound' -> (v_round_number::text) ->> 'targetPhotoId',
                ''
            )
        ),
        ''
    );

    IF v_target_photo_id IS NULL THEN
        RAISE EXCEPTION 'No se encontró targetPhotoId secreto para la ronda %', v_round_number;
    END IF;

    v_is_hit := (v_guessed_photo_id = v_target_photo_id);

    SELECT COUNT(*)
    INTO v_existing_hits
    FROM jsonb_array_elements(v_completed_rounds_arr) AS cr
    WHERE jsonb_typeof(cr -> 'isHit') = 'boolean'
      AND (cr -> 'isHit') = 'true'::jsonb;

    v_next_hits_count := v_existing_hits + CASE WHEN v_is_hit THEN 1 ELSE 0 END;

    SELECT COALESCE(ARRAY(
        SELECT jsonb_array_elements_text(
            CASE WHEN jsonb_typeof(v_assoc -> 'visiblePhotoIds') = 'array'
                 THEN v_assoc -> 'visiblePhotoIds'
                 ELSE '[]'::jsonb
            END
        )
    ), '{}'::text[])
    INTO v_visible_photos;

    SELECT COALESCE(ARRAY(
        SELECT jsonb_array_elements_text(
            CASE WHEN jsonb_typeof(v_assoc -> 'deckPhotoIds') = 'array'
                 THEN v_assoc -> 'deckPhotoIds'
                 ELSE '[]'::jsonb
            END
        )
    ), '{}'::text[])
    INTO v_deck_photos;

    v_next_cursor := GREATEST(0, COALESCE((v_assoc ->> 'nextDeckCursor')::int, 0));
    v_slot_pos := array_position(v_visible_photos, v_target_photo_id);
    IF v_slot_pos IS NULL THEN
        v_slot_pos := 1;
    END IF;
    v_resolved_slot := v_slot_pos - 1;

    v_replacement_photo_id := NULL;
    WHILE v_next_cursor < COALESCE(array_length(v_deck_photos, 1), 0) LOOP
        v_candidate_photo := v_deck_photos[v_next_cursor + 1];
        v_next_cursor := v_next_cursor + 1;
        IF v_candidate_photo IS NOT NULL AND NOT (v_candidate_photo = ANY(v_visible_photos)) THEN
            v_replacement_photo_id := v_candidate_photo;
            EXIT;
        END IF;
    END LOOP;

    IF v_replacement_photo_id IS NULL THEN
        FOR v_idx IN 1..100 LOOP
            v_candidate_photo := 'hist-' || lpad(v_idx::text, 3, '0');
            IF NOT (v_candidate_photo = ANY(v_visible_photos)) THEN
                v_replacement_photo_id := v_candidate_photo;
                EXIT;
            END IF;
        END LOOP;
    END IF;

    IF v_replacement_photo_id IS NULL THEN
        v_replacement_photo_id := v_target_photo_id;
    END IF;

    IF COALESCE(array_length(v_visible_photos, 1), 0) >= v_slot_pos THEN
        v_visible_photos[v_slot_pos] := v_replacement_photo_id;
    END IF;

    v_completed_round := jsonb_build_object(
        'roundNumber', v_round_number,
        'clueGiverId', v_clue_giver_id::text,
        'guesserId', v_guesser_id::text,
        'clueWord', v_clue_word,
        'targetPhotoId', v_target_photo_id,
        'guessedPhotoId', v_guessed_photo_id,
        'isHit', v_is_hit,
        'replacedSlotIndex', v_resolved_slot,
        'replacementPhotoId', v_replacement_photo_id
    );
    v_next_completed_rounds := v_completed_rounds_arr || jsonb_build_array(v_completed_round);

    IF v_round_number < v_total_rounds THEN
        v_next_assoc := v_assoc || jsonb_build_object(
            'visiblePhotoIds', to_jsonb(v_visible_photos),
            'nextDeckCursor', v_next_cursor,
            'completedRounds', v_next_completed_rounds,
            'hitsCount', v_next_hits_count,
            'turnStep', 'round_summary'
        );

        v_next_stage := jsonb_build_object(
            'stage', 2,
            'outcome', 'pending',
            'submitted_by', COALESCE(v_existing_stage -> 'submitted_by', '{}'::jsonb),
            'forfeit_requested_by', COALESCE(v_existing_stage -> 'forfeit_requested_by', '{}'::jsonb),
            'revealed', FALSE,
            'score', 0,
            'summary', NULL,
            'completed_at', NULL,
            'association_state', v_next_assoc
        );

        UPDATE public.straik_experiences e
        SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY['2'], v_next_stage, TRUE),
            updated_at = NOW()
        WHERE e.match_id = p_match_id
        RETURNING * INTO v_row;

        RETURN v_row;
    END IF;

    -- Última ronda completada: cerrar etapa de forma autoritativa y revelar secretos de Etapa 2
    v_outcome := CASE WHEN v_next_hits_count >= 3 THEN 'won' ELSE 'lost' END;
    v_resolution_type := CASE WHEN v_outcome = 'won' THEN 'completed' ELSE 'defeat' END;
    v_score := LEAST(1000, GREATEST(0, v_next_hits_count * 120 + jsonb_array_length(v_next_completed_rounds) * 20));
    v_finish_reason := CASE
        WHEN v_outcome = 'won' THEN
            '¡Sintonía visual lograda! Acertasteis ' || v_next_hits_count || ' de ' || v_total_rounds || ' fotografías históricas con vuestras pistas privadas.'
        ELSE
            'Acertasteis ' || v_next_hits_count || ' de ' || v_total_rounds || ' fotografías históricas. Diferentes asociaciones, pero el recorrido avanza a la Etapa 3 sin bloqueo.'
    END;

    UPDATE public.straik_stage_secrets
    SET is_locked = TRUE,
        is_revealed = TRUE,
        updated_at = NOW()
    WHERE match_id = p_match_id
      AND stage_number = 2;

    SELECT COALESCE(
        jsonb_object_agg(
            s.user_id::text,
            private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload)
        ),
        '{}'::jsonb
    )
    INTO v_revealed_secrets
    FROM public.straik_stage_secrets s
    WHERE s.match_id = p_match_id
      AND s.stage_number = 2
      AND s.is_revealed = TRUE;

    v_next_assoc := v_assoc || jsonb_build_object(
        'visiblePhotoIds', to_jsonb(v_visible_photos),
        'nextDeckCursor', v_next_cursor,
        'completedRounds', v_next_completed_rounds,
        'hitsCount', v_next_hits_count,
        'phase', 'finished',
        'turnStep', 'finished',
        'outcome', v_outcome,
        'finishReason', v_finish_reason
    );

    v_next_stage := jsonb_build_object(
        'stage', 2,
        'outcome', v_outcome,
        'resolution_type', v_resolution_type,
        'submitted_by', jsonb_build_object(v_user1::text, TRUE, v_user2::text, TRUE),
        'forfeit_requested_by', '{}'::jsonb,
        'revealed', TRUE,
        'score', v_score,
        'summary', v_finish_reason,
        'revealed_secrets', v_revealed_secrets,
        'association_state', v_next_assoc,
        'completed_at', v_now
    );

    v_reward := private_security.build_stage_reward_json(2::smallint, v_outcome);

    SELECT COALESCE(jsonb_agg(elem ORDER BY COALESCE((elem ->> 'stage')::int, 0)), '[]'::jsonb)
    INTO v_next_rewards
    FROM (
        SELECT elem
        FROM jsonb_array_elements(COALESCE(v_row.unlocked_rewards, '[]'::jsonb)) AS elem
        WHERE COALESCE((elem ->> 'stage')::int, -1) <> 2
        UNION ALL
        SELECT v_reward
    ) AS combined;

    UPDATE public.straik_experiences e
    SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY['2'], v_next_stage, TRUE),
        unlocked_rewards = v_next_rewards,
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

-- 5. Resolución en servidor de turnos de Etapa 3 (juego asíncrono sin depender del emisor)
CREATE OR REPLACE FUNCTION public.resolve_impostor_turn(
    p_match_id UUID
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
    v_existing_stage JSONB;
    v_impostor JSONB;
    v_turn_number INT;
    v_total_turns INT;
    v_guessed_char_id TEXT;
    v_clue_giver_text TEXT;
    v_clue_giver_id UUID;
    v_guesser_id UUID;
    v_published_words JSONB;
    v_clue_secret JSONB;
    v_secret_char_id TEXT;
    v_is_hit BOOLEAN;
    v_completed_turns_arr JSONB;
    v_existing_hits INT;
    v_next_hits_count INT;
    v_completed_turn JSONB;
    v_next_completed_turns JSONB;
    v_next_impostor JSONB;
    v_next_stage JSONB;
    v_outcome TEXT;
    v_resolution_type TEXT;
    v_score INT;
    v_finish_reason TEXT;
    v_revealed_secrets JSONB := '{}'::jsonb;
    v_reward JSONB;
    v_next_rewards JSONB;
    v_now TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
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

    SELECT *
    INTO v_row
    FROM public.straik_experiences e
    WHERE e.match_id = p_match_id
    FOR UPDATE;

    IF v_row.match_id IS NULL THEN
        RAISE EXCEPTION 'Experiencia del Straik no encontrada';
    END IF;

    IF public.is_straik_stage_completed(v_row.stage_results, 3::smallint) THEN
        RETURN v_row;
    END IF;

    IF v_row.status <> 'active' OR v_row.current_stage <> 3 THEN
        RAISE EXCEPTION 'La Etapa 3 no está activa actualmente';
    END IF;

    IF NOT public.is_straik_stage_completed(v_row.stage_results, 2::smallint) THEN
        RAISE EXCEPTION 'La Etapa 2 debe completarse antes de la Etapa 3';
    END IF;

    v_existing_stage := COALESCE(v_row.stage_results -> '3', '{}'::jsonb);
    v_impostor := v_existing_stage -> 'impostor_state';

    IF v_impostor IS NULL OR jsonb_typeof(v_impostor) <> 'object' THEN
        RAISE EXCEPTION 'Estado de la Etapa 3 no encontrado';
    END IF;

    v_turn_number := COALESCE((v_impostor ->> 'turnNumber')::int, 1);
    v_total_turns := GREATEST(1, COALESCE((v_impostor ->> 'totalTurns')::int, 2));
    v_completed_turns_arr := CASE
        WHEN jsonb_typeof(v_impostor -> 'completedTurns') = 'array' THEN v_impostor -> 'completedTurns'
        ELSE '[]'::jsonb
    END;

    -- Idempotencia si el turno actual ya fue resuelto por una llamada concurrente
    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(v_completed_turns_arr) AS ct
        WHERE COALESCE((ct ->> 'turnNumber')::int, -1) = v_turn_number
    ) THEN
        RETURN v_row;
    END IF;

    IF COALESCE(v_impostor ->> 'turnStep', '') <> 'confirm_reveal' THEN
        RAISE EXCEPTION 'El turno actual de Etapa 3 no está en paso confirm_reveal';
    END IF;

    v_guessed_char_id := NULLIF(btrim(COALESCE(v_impostor ->> 'guessedCharacterId', '')), '');
    IF v_guessed_char_id IS NULL THEN
        RAISE EXCEPTION 'Falta guessedCharacterId para resolver el turno de Etapa 3';
    END IF;

    v_clue_giver_text := NULLIF(btrim(COALESCE(v_impostor ->> 'clueGiverId', '')), '');
    IF v_clue_giver_text IS NULL THEN
        RAISE EXCEPTION 'Falta clueGiverId en impostor_state';
    END IF;

    v_clue_giver_id := v_clue_giver_text::uuid;
    IF v_clue_giver_id NOT IN (v_user1, v_user2) THEN
        RAISE EXCEPTION 'clueGiverId no pertenece a este Straik';
    END IF;

    v_guesser_id := CASE WHEN v_clue_giver_id = v_user1 THEN v_user2 ELSE v_user1 END;
    v_published_words := CASE
        WHEN jsonb_typeof(v_impostor -> 'publishedWords') = 'array' THEN v_impostor -> 'publishedWords'
        ELSE '[]'::jsonb
    END;

    SELECT private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload)
    INTO v_clue_secret
    FROM public.straik_stage_secrets s
    WHERE s.match_id = p_match_id
      AND s.stage_number = 3
      AND s.user_id = v_clue_giver_id;

    IF v_clue_secret IS NULL THEN
        RAISE EXCEPTION 'Secreto privado del emisor no encontrado para la Etapa 3';
    END IF;

    v_secret_char_id := NULLIF(
        btrim(
            COALESCE(
                v_clue_secret -> 'playerState' -> 'turns' -> (v_turn_number::text) ->> 'secretCharacterId',
                ''
            )
        ),
        ''
    );

    IF v_secret_char_id IS NULL THEN
        RAISE EXCEPTION 'No se encontró secretCharacterId secreto para el turno %', v_turn_number;
    END IF;

    v_is_hit := (v_guessed_char_id = v_secret_char_id);

    SELECT COUNT(*)
    INTO v_existing_hits
    FROM jsonb_array_elements(v_completed_turns_arr) AS ct
    WHERE jsonb_typeof(ct -> 'isHit') = 'boolean'
      AND (ct -> 'isHit') = 'true'::jsonb;

    v_next_hits_count := v_existing_hits + CASE WHEN v_is_hit THEN 1 ELSE 0 END;

    v_completed_turn := jsonb_build_object(
        'turnNumber', v_turn_number,
        'clueGiverId', v_clue_giver_id::text,
        'guesserId', v_guesser_id::text,
        'chosenWords', v_published_words,
        'secretCharacterId', v_secret_char_id,
        'guessedCharacterId', v_guessed_char_id,
        'isHit', v_is_hit
    );
    v_next_completed_turns := v_completed_turns_arr || jsonb_build_array(v_completed_turn);

    IF v_turn_number < v_total_turns THEN
        v_next_impostor := v_impostor || jsonb_build_object(
            'completedTurns', v_next_completed_turns,
            'hitsCount', v_next_hits_count,
            'turnStep', 'turn_summary'
        );

        v_next_stage := jsonb_build_object(
            'stage', 3,
            'outcome', 'pending',
            'submitted_by', COALESCE(v_existing_stage -> 'submitted_by', '{}'::jsonb),
            'forfeit_requested_by', COALESCE(v_existing_stage -> 'forfeit_requested_by', '{}'::jsonb),
            'revealed', FALSE,
            'score', 0,
            'summary', NULL,
            'completed_at', NULL,
            'impostor_state', v_next_impostor
        );

        UPDATE public.straik_experiences e
        SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY['3'], v_next_stage, TRUE),
            updated_at = NOW()
        WHERE e.match_id = p_match_id
        RETURNING * INTO v_row;

        RETURN v_row;
    END IF;

    -- Último turno completado: cerrar etapa de forma autoritativa y revelar secretos de Etapa 3
    v_outcome := CASE WHEN v_next_hits_count >= 1 THEN 'won' ELSE 'lost' END;
    v_resolution_type := CASE WHEN v_outcome = 'won' THEN 'completed' ELSE 'defeat' END;
    v_score := LEAST(1000, GREATEST(0, v_next_hits_count * 200 + jsonb_array_length(v_next_completed_turns) * 40));
    v_finish_reason := CASE
        WHEN v_next_hits_count >= 2 THEN
            '¡Doble supervivencia! Ambos identificasteis con exactitud al personaje asesino usando solo 2 palabras.'
        WHEN v_next_hits_count = 1 THEN
            '¡Misión superada! Desenmascarasteis a 1 de los 2 personajes secretos y desbloqueáis la Etapa 4.'
        ELSE
            'Los dos asesinos lograron ocultarse entre los 10 sospechosos. Derrota registrada sin bloqueo hacia la Etapa 4.'
    END;

    UPDATE public.straik_stage_secrets
    SET is_locked = TRUE,
        is_revealed = TRUE,
        updated_at = NOW()
    WHERE match_id = p_match_id
      AND stage_number = 3;

    SELECT COALESCE(
        jsonb_object_agg(
            s.user_id::text,
            private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload)
        ),
        '{}'::jsonb
    )
    INTO v_revealed_secrets
    FROM public.straik_stage_secrets s
    WHERE s.match_id = p_match_id
      AND s.stage_number = 3
      AND s.is_revealed = TRUE;

    v_next_impostor := v_impostor || jsonb_build_object(
        'completedTurns', v_next_completed_turns,
        'hitsCount', v_next_hits_count,
        'phase', 'finished',
        'turnStep', 'finished',
        'outcome', v_outcome,
        'finishReason', v_finish_reason
    );

    v_next_stage := jsonb_build_object(
        'stage', 3,
        'outcome', v_outcome,
        'resolution_type', v_resolution_type,
        'submitted_by', jsonb_build_object(v_user1::text, TRUE, v_user2::text, TRUE),
        'forfeit_requested_by', '{}'::jsonb,
        'revealed', TRUE,
        'score', v_score,
        'summary', v_finish_reason,
        'revealed_secrets', v_revealed_secrets,
        'impostor_state', v_next_impostor,
        'completed_at', v_now
    );

    v_reward := private_security.build_stage_reward_json(3::smallint, v_outcome);

    SELECT COALESCE(jsonb_agg(elem ORDER BY COALESCE((elem ->> 'stage')::int, 0)), '[]'::jsonb)
    INTO v_next_rewards
    FROM (
        SELECT elem
        FROM jsonb_array_elements(COALESCE(v_row.unlocked_rewards, '[]'::jsonb)) AS elem
        WHERE COALESCE((elem ->> 'stage')::int, -1) <> 3
        UNION ALL
        SELECT v_reward
    ) AS combined;

    UPDATE public.straik_experiences e
    SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY['3'], v_next_stage, TRUE),
        unlocked_rewards = v_next_rewards,
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

-- 6. Validación estricta de victoria en `public.complete_straik_stage`
CREATE OR REPLACE FUNCTION public.complete_straik_stage(
    p_match_id UUID,
    p_stage_number SMALLINT,
    p_outcome TEXT,
    p_score INT DEFAULT 0,
    p_summary TEXT DEFAULT NULL,
    p_final_state JSONB DEFAULT NULL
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
    v_locked_count INT;
    v_secret_count INT;
    v_existing_game JSONB;
    v_target_cells JSONB;
    v_target_cell_count INT;
    v_unique_covered_count INT;
    v_invalid_cell_count INT;
    v_existing_assoc JSONB;
    v_existing_impostor JSONB;
    v_required_rounds INT;
    v_completed_rounds INT;
    v_effective_rounds JSONB;
    v_required_turns INT;
    v_completed_turns INT;
    v_effective_turns JSONB;
    v_real_hits_count INT;
    v_revealed_secrets JSONB := '{}'::jsonb;
    v_reward JSONB;
    v_next_rewards JSONB;
    v_next_stage JSONB;
    v_resolution_type TEXT;
    v_now TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
    v_safe_score INT := GREATEST(0, LEAST(COALESCE(p_score, 0), 1000));
    v_safe_summary TEXT := left(COALESCE(NULLIF(btrim(p_summary), ''), 'Etapa completada.'), 500);
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF p_stage_number NOT IN (1, 2, 3) THEN
        RAISE EXCEPTION 'Esta función solo aplica a las Etapas 1, 2 y 3 (usa resolve_shared_choice_stage para Etapas 4 y 5)';
    END IF;

    IF p_outcome NOT IN ('won', 'lost') THEN
        RAISE EXCEPTION 'Resultado de etapa inválido (usa request_straik_stage_forfeit para abandono consensuado)';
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
        RAISE EXCEPTION 'No puedes completar la Etapa % mientras la etapa activa es %', p_stage_number, v_row.current_stage;
    END IF;

    IF p_stage_number >= 2 AND NOT public.is_straik_stage_completed(v_row.stage_results, 1::smallint) THEN
        RAISE EXCEPTION 'La Etapa 1 debe completarse antes de la Etapa 2';
    END IF;
    IF p_stage_number >= 3 AND NOT public.is_straik_stage_completed(v_row.stage_results, 2::smallint) THEN
        RAISE EXCEPTION 'La Etapa 2 debe completarse antes de la Etapa 3';
    END IF;

    v_existing_stage := COALESCE(v_row.stage_results -> v_stage_key, '{}'::jsonb);

    IF p_stage_number = 1 THEN
        SELECT COUNT(*)
        INTO v_locked_count
        FROM public.straik_stage_secrets s
        WHERE s.match_id = p_match_id
          AND s.stage_number = 1
          AND s.is_locked = TRUE
          AND s.user_id IN (v_user1, v_user2);

        v_existing_game := COALESCE(v_existing_stage -> 'game_state', '{}'::jsonb);

        IF v_locked_count < 2 OR COALESCE(v_existing_game ->> 'phase', 'naming') <> 'playing' THEN
            RAISE EXCEPTION 'Ambos participantes deben bloquear sus palabras privadas y comenzar el tablero antes de cerrar la Etapa 1';
        END IF;

        IF p_outcome = 'won' THEN
            v_target_cells := v_existing_game -> 'board' -> 'targetCells';

            IF p_final_state IS NULL
               OR jsonb_typeof(p_final_state -> 'placements') <> 'array'
               OR jsonb_array_length(p_final_state -> 'placements') < 1
               OR v_target_cells IS NULL
               OR jsonb_typeof(v_target_cells) <> 'array'
               OR jsonb_array_length(v_target_cells) < 1 THEN
                RAISE EXCEPTION 'Estado final de victoria inválido para la Etapa 1';
            END IF;

            v_target_cell_count := jsonb_array_length(v_target_cells);

            WITH target_set AS (
                SELECT DISTINCT
                    (tc ->> 0)::int AS r,
                    (tc ->> 1)::int AS c
                FROM jsonb_array_elements(v_target_cells) AS tc
                WHERE jsonb_typeof(tc) = 'array'
                  AND jsonb_array_length(tc) = 2
                  AND (tc ->> 0) ~ '^-?[0-9]+$'
                  AND (tc ->> 1) ~ '^-?[0-9]+$'
            ),
            raw_placed AS (
                SELECT cell
                FROM jsonb_array_elements(p_final_state -> 'placements') AS pl
                CROSS JOIN LATERAL jsonb_array_elements(
                    CASE WHEN jsonb_typeof(pl -> 'cells') = 'array' THEN pl -> 'cells' ELSE '[]'::jsonb END
                ) AS cell
            ),
            valid_placed AS (
                SELECT DISTINCT
                    (cell ->> 0)::int AS r,
                    (cell ->> 1)::int AS c
                FROM raw_placed
                WHERE jsonb_typeof(cell) = 'array'
                  AND jsonb_array_length(cell) = 2
                  AND (cell ->> 0) ~ '^-?[0-9]+$'
                  AND (cell ->> 1) ~ '^-?[0-9]+$'
            )
            SELECT
                (SELECT COUNT(*) FROM valid_placed),
                (SELECT COUNT(*) FROM raw_placed WHERE NOT (
                    jsonb_typeof(cell) = 'array'
                    AND jsonb_array_length(cell) = 2
                    AND (cell ->> 0) ~ '^-?[0-9]+$'
                    AND (cell ->> 1) ~ '^-?[0-9]+$'
                )) + (SELECT COUNT(*) FROM valid_placed vp WHERE NOT EXISTS (
                    SELECT 1 FROM target_set ts WHERE ts.r = vp.r AND ts.c = vp.c
                ))
            INTO v_unique_covered_count, v_invalid_cell_count;

            IF v_invalid_cell_count > 0 OR v_unique_covered_count <> v_target_cell_count THEN
                RAISE EXCEPTION 'Estado final de victoria inválido para la Etapa 1: celdas cubiertas (%) distintas de targetCells (%) o fuera de tablero', v_unique_covered_count, v_target_cell_count;
            END IF;
        END IF;

        IF p_outcome = 'lost' AND (
            p_final_state IS NULL
            OR (
                jsonb_array_length(COALESCE(p_final_state -> 'turnHistory', '[]'::jsonb)) < 1
                AND jsonb_array_length(COALESCE(v_existing_game -> 'turnHistory', '[]'::jsonb)) < 1
                AND NULLIF(btrim(COALESCE(p_final_state ->> 'assignedPieceId', v_existing_game ->> 'assignedPieceId', '')), '') IS NULL
            )
        ) THEN
            RAISE EXCEPTION 'Para registrar derrota en la Etapa 1 debe haberse producido una jugada real; usa el cierre consensuado para abandonar antes';
        END IF;
    ELSIF p_stage_number = 2 THEN
        SELECT COUNT(*)
        INTO v_secret_count
        FROM public.straik_stage_secrets s
        WHERE s.match_id = p_match_id
          AND s.stage_number = 2
          AND s.user_id IN (v_user1, v_user2);

        v_existing_assoc := COALESCE(v_existing_stage -> 'association_state', '{}'::jsonb);
        v_required_rounds := GREATEST(1, COALESCE((p_final_state ->> 'totalRounds')::int, (v_existing_assoc ->> 'totalRounds')::int, 6));
        v_completed_rounds := GREATEST(
            jsonb_array_length(COALESCE(p_final_state -> 'completedRounds', '[]'::jsonb)),
            jsonb_array_length(COALESCE(v_existing_assoc -> 'completedRounds', '[]'::jsonb))
        );

        IF v_secret_count < 2
           OR v_completed_rounds < v_required_rounds
           OR COALESCE(p_final_state ->> 'turnStep', v_existing_assoc ->> 'turnStep', '') NOT IN ('round_summary', 'finished') THEN
            RAISE EXCEPTION 'La Etapa 2 solo se cierra de forma natural al completar las % rondas; para terminar antes ambos deben confirmar abandono', v_required_rounds;
        END IF;

        IF p_outcome = 'won' THEN
            v_effective_rounds := CASE
                WHEN jsonb_typeof(v_existing_assoc -> 'completedRounds') = 'array'
                     AND jsonb_array_length(v_existing_assoc -> 'completedRounds') >= v_required_rounds
                    THEN v_existing_assoc -> 'completedRounds'
                WHEN jsonb_typeof(p_final_state -> 'completedRounds') = 'array'
                    THEN p_final_state -> 'completedRounds'
                ELSE COALESCE(v_existing_assoc -> 'completedRounds', '[]'::jsonb)
            END;

            SELECT COUNT(*)
            INTO v_real_hits_count
            FROM jsonb_array_elements(v_effective_rounds) AS r
            WHERE jsonb_typeof(r -> 'isHit') = 'boolean'
              AND (r -> 'isHit') = 'true'::jsonb;

            IF v_real_hits_count < 3 THEN
                RAISE EXCEPTION 'Estado final de victoria inválido para la Etapa 2: se requieren al menos 3 aciertos reales (obtenidos: %)', v_real_hits_count;
            END IF;
        END IF;

        UPDATE public.straik_stage_secrets
        SET is_locked = TRUE,
            updated_at = NOW()
        WHERE match_id = p_match_id
          AND stage_number = 2;
    ELSIF p_stage_number = 3 THEN
        SELECT COUNT(*)
        INTO v_secret_count
        FROM public.straik_stage_secrets s
        WHERE s.match_id = p_match_id
          AND s.stage_number = 3
          AND s.user_id IN (v_user1, v_user2);

        v_existing_impostor := COALESCE(v_existing_stage -> 'impostor_state', '{}'::jsonb);
        v_required_turns := GREATEST(1, COALESCE((p_final_state ->> 'totalTurns')::int, (v_existing_impostor ->> 'totalTurns')::int, 2));
        v_completed_turns := GREATEST(
            jsonb_array_length(COALESCE(p_final_state -> 'completedTurns', '[]'::jsonb)),
            jsonb_array_length(COALESCE(v_existing_impostor -> 'completedTurns', '[]'::jsonb))
        );

        IF v_secret_count < 2
           OR v_completed_turns < v_required_turns
           OR COALESCE(p_final_state ->> 'turnStep', v_existing_impostor ->> 'turnStep', '') NOT IN ('turn_summary', 'finished') THEN
            RAISE EXCEPTION 'La Etapa 3 solo se cierra de forma natural al completar los % turnos; para terminar antes ambos deben confirmar abandono', v_required_turns;
        END IF;

        IF p_outcome = 'won' THEN
            v_effective_turns := CASE
                WHEN jsonb_typeof(v_existing_impostor -> 'completedTurns') = 'array'
                     AND jsonb_array_length(v_existing_impostor -> 'completedTurns') >= v_required_turns
                    THEN v_existing_impostor -> 'completedTurns'
                WHEN jsonb_typeof(p_final_state -> 'completedTurns') = 'array'
                    THEN p_final_state -> 'completedTurns'
                ELSE COALESCE(v_existing_impostor -> 'completedTurns', '[]'::jsonb)
            END;

            SELECT COUNT(*)
            INTO v_real_hits_count
            FROM jsonb_array_elements(v_effective_turns) AS t
            WHERE jsonb_typeof(t -> 'isHit') = 'boolean'
              AND (t -> 'isHit') = 'true'::jsonb;

            IF v_real_hits_count < 1 THEN
                RAISE EXCEPTION 'Estado final de victoria inválido para la Etapa 3: se requiere al menos 1 acierto real (obtenidos: %)', v_real_hits_count;
            END IF;
        END IF;

        UPDATE public.straik_stage_secrets
        SET is_locked = TRUE,
            updated_at = NOW()
        WHERE match_id = p_match_id
          AND stage_number = 3;
    END IF;

    UPDATE public.straik_stage_secrets
    SET is_revealed = TRUE,
        updated_at = NOW()
    WHERE match_id = p_match_id
      AND stage_number = p_stage_number;

    SELECT COALESCE(
        jsonb_object_agg(
            s.user_id::text,
            private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload)
        ),
        '{}'::jsonb
    )
    INTO v_revealed_secrets
    FROM public.straik_stage_secrets s
    WHERE s.match_id = p_match_id
      AND s.stage_number = p_stage_number
      AND s.is_revealed = TRUE;

    v_resolution_type := CASE WHEN p_outcome = 'won' THEN 'completed' ELSE 'defeat' END;

    v_next_stage := jsonb_build_object(
        'stage', p_stage_number,
        'outcome', p_outcome,
        'resolution_type', v_resolution_type,
        'submitted_by', jsonb_build_object(v_user1::text, TRUE, v_user2::text, TRUE),
        'forfeit_requested_by', '{}'::jsonb,
        'revealed', TRUE,
        'score', v_safe_score,
        'summary', v_safe_summary,
        'revealed_secrets', v_revealed_secrets,
        'completed_at', v_now
    );

    IF p_stage_number = 1 AND p_final_state IS NOT NULL AND jsonb_typeof(p_final_state) = 'object' THEN
        v_next_stage := jsonb_set(v_next_stage, '{game_state}', p_final_state || jsonb_build_object('phase', 'finished', 'outcome', p_outcome), TRUE);
    ELSIF p_stage_number = 2 AND p_final_state IS NOT NULL AND jsonb_typeof(p_final_state) = 'object' THEN
        v_next_stage := jsonb_set(v_next_stage, '{association_state}', p_final_state || jsonb_build_object('phase', 'finished', 'turnStep', 'finished', 'outcome', p_outcome), TRUE);
    ELSIF p_stage_number = 3 AND p_final_state IS NOT NULL AND jsonb_typeof(p_final_state) = 'object' THEN
        v_next_stage := jsonb_set(v_next_stage, '{impostor_state}', p_final_state || jsonb_build_object('phase', 'finished', 'turnStep', 'finished', 'outcome', p_outcome), TRUE);
    END IF;

    v_reward := private_security.build_stage_reward_json(p_stage_number, p_outcome);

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
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

-- 7. Permisos explícitos de mínimo privilegio (solo authenticated)
REVOKE ALL ON FUNCTION public.profile_matches_discipline_criterion(
    JSONB,
    public.instrument_type[],
    public.skill_level,
    JSONB
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.profile_matches_discipline_criterion(
    JSONB,
    public.instrument_type[],
    public.skill_level,
    JSONB
) TO authenticated;

REVOKE ALL ON FUNCTION public.save_straik_stage_secret(UUID, SMALLINT, JSONB, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_straik_stage_secret(UUID, SMALLINT, JSONB, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.resolve_association_round(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_association_round(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.resolve_impostor_turn(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_impostor_turn(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.complete_straik_stage(UUID, SMALLINT, TEXT, INT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_straik_stage(UUID, SMALLINT, TEXT, INT, TEXT, JSONB) TO authenticated;

NOTIFY pgrst, 'reload schema';
