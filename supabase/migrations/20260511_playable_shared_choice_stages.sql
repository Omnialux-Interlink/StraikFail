-- ============================================================================
-- MIGRATION: 20260511_playable_shared_choice_stages.sql
-- Purpose: Separate shared-choice voting from gameplay in Stages 4 and 5 so
--          resolving the vote enters phase = 'playing_winner' with rewards
--          locked, runs an independent match of the winning minigame, and
--          unlocks Stage 4 plans / Stage 5 external contacts only when the
--          winning minigame finishes naturally or via mutual forfeit.
-- ============================================================================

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
    v_active_game TEXT;
    v_preserved_vote JSONB := '{}'::jsonb;
    v_payload_to_store JSONB;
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

    v_choice_phase := COALESCE(v_exp.stage_results -> v_stage_key -> 'shared_choice_state' ->> 'phase', 'pick_two');
    v_active_game := CASE
        WHEN p_stage_number = 1 THEN 'private_word_tetris'
        WHEN p_stage_number = 2 THEN 'image_word_association'
        WHEN p_stage_number = 3 THEN 'the_impostor'
        WHEN p_stage_number IN (4, 5) AND v_choice_phase = 'playing_winner'
            THEN NULLIF(btrim(COALESCE(v_exp.stage_results -> v_stage_key -> 'shared_choice_state' ->> 'winningGameId', '')), '')
        ELSE NULL
    END;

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

    v_payload_to_store := p_secret_payload;
    IF p_stage_number IN (4, 5) AND v_existing_decrypted IS NOT NULL THEN
        IF v_choice_phase = 'playing_winner' THEN
            IF v_existing_decrypted ? 'phase' THEN
                v_preserved_vote := v_preserved_vote || jsonb_build_object('phase', v_existing_decrypted -> 'phase');
            END IF;
            IF v_existing_decrypted ? 'selectedPair' THEN
                v_preserved_vote := v_preserved_vote || jsonb_build_object('selectedPair', v_existing_decrypted -> 'selectedPair');
            END IF;
            IF v_existing_decrypted ? 'tiebreakPick' THEN
                v_preserved_vote := v_preserved_vote || jsonb_build_object('tiebreakPick', v_existing_decrypted -> 'tiebreakPick');
            END IF;
            v_payload_to_store := p_secret_payload || v_preserved_vote;
        ELSIF v_choice_phase = 'tiebreak_one'
              AND NOT (p_secret_payload ? 'selectedPair')
              AND (v_existing_decrypted ? 'selectedPair') THEN
            v_payload_to_store := p_secret_payload || jsonb_build_object('selectedPair', v_existing_decrypted -> 'selectedPair');
        END IF;
    END IF;

    v_is_idempotent_locked := (
        COALESCE(v_has_existing, FALSE) = TRUE
        AND COALESCE(v_existing_locked, FALSE) = TRUE
        AND v_existing_decrypted IS NOT NULL
        AND (
            v_existing_decrypted = p_secret_payload
            OR v_existing_decrypted = v_payload_to_store
        )
    );

    IF COALESCE(v_existing_locked, FALSE) = TRUE AND NOT v_is_idempotent_locked THEN
        IF p_stage_number = 1
           OR (p_stage_number IN (4, 5) AND v_choice_phase = 'playing_winner' AND v_active_game = 'private_word_tetris') THEN
            RAISE EXCEPTION 'Tus nombres secretos de esta etapa ya están bloqueados';
        ELSIF p_stage_number IN (4, 5)
              AND v_choice_phase NOT IN ('tiebreak_one', 'playing_winner') THEN
            RAISE EXCEPTION 'Tu elección de Fase 1 ya está bloqueada';
        END IF;
    END IF;

    IF v_is_idempotent_locked THEN
        v_saved_updated_at := v_existing_updated_at;
        v_effective_locked := TRUE;
    ELSE
        v_encrypted := private_security.encrypt_stage_secret(v_payload_to_store);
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

    IF v_effective_locked THEN
        IF v_active_game = 'private_word_tetris' THEN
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
            SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY[v_stage_key], v_next_stage, TRUE),
                updated_at = NOW()
            WHERE e.match_id = p_match_id;
        ELSIF p_stage_number IN (4, 5) AND v_choice_phase IN ('pick_two', 'tiebreak_one') THEN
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

            IF v_choice_phase = 'pick_two' THEN
                SELECT COUNT(DISTINCT g)
                INTO v_valid_pair_count
                FROM jsonb_array_elements_text(
                    CASE WHEN jsonb_typeof(v_payload_to_store -> 'selectedPair') = 'array'
                         THEN v_payload_to_store -> 'selectedPair'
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
                v_tiebreak_pick := NULLIF(btrim(COALESCE(v_payload_to_store ->> 'tiebreakPick', '')), '');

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
        CASE WHEN v_is_idempotent_locked THEN v_existing_decrypted ELSE v_payload_to_store END,
        v_effective_locked,
        FALSE,
        v_saved_updated_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.patch_straik_stage_result(
    p_match_id UUID,
    p_stage_number SMALLINT,
    p_stage_result JSONB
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
    v_partner_id UUID;
    v_row public.straik_experiences;
    v_stage_key TEXT := p_stage_number::text;
    v_existing_stage JSONB;
    v_merged_stage JSONB;
    v_existing_submitted JSONB;
    v_existing_forfeit JSONB;
    v_own_has_locked_secret BOOLEAN;
    v_own_secret JSONB;
    v_active_game TEXT;
    v_existing_game JSONB;
    v_incoming_game JSONB;
    v_merged_named_by JSONB;
    v_incoming_assoc JSONB;
    v_incoming_impostor JSONB;
    v_existing_choice JSONB;
    v_incoming_choice JSONB;
    v_existing_phase TEXT;
    v_merged_p1 JSONB;
    v_merged_p2 JSONB;
    v_tied_pair JSONB;
    v_tiebreak_pick TEXT;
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

    v_partner_id := CASE WHEN v_user1 = v_uid THEN v_user2 ELSE v_user1 END;

    SELECT *
    INTO v_row
    FROM public.straik_experiences e
    WHERE e.match_id = p_match_id
    FOR UPDATE;

    IF v_row.match_id IS NULL THEN
        RAISE EXCEPTION 'Experiencia del Straik no encontrada';
    END IF;

    IF v_row.status <> 'active' OR v_row.current_stage <> p_stage_number THEN
        RAISE EXCEPTION 'Solo se puede actualizar la etapa activa actual (%)', v_row.current_stage;
    END IF;

    v_existing_stage := COALESCE(v_row.stage_results -> v_stage_key, '{}'::jsonb);

    IF public.is_straik_stage_completed(v_row.stage_results, p_stage_number) THEN
        RETURN v_row;
    END IF;

    SELECT
        COALESCE(s.is_locked, FALSE),
        private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload)
    INTO v_own_has_locked_secret, v_own_secret
    FROM public.straik_stage_secrets s
    WHERE s.match_id = p_match_id
      AND s.stage_number = p_stage_number
      AND s.user_id = v_uid;

    v_own_has_locked_secret := COALESCE(v_own_has_locked_secret, FALSE);

    v_existing_submitted := COALESCE(v_existing_stage -> 'submitted_by', '{}'::jsonb);
    IF v_own_has_locked_secret AND COALESCE((p_stage_result -> 'submitted_by' ->> v_uid::text)::boolean, FALSE) = TRUE THEN
        v_existing_submitted := v_existing_submitted || jsonb_build_object(v_uid::text, TRUE);
    END IF;
    v_existing_forfeit := COALESCE(v_existing_stage -> 'forfeit_requested_by', '{}'::jsonb);

    v_merged_stage := jsonb_build_object(
        'stage', p_stage_number,
        'outcome', 'pending',
        'submitted_by', v_existing_submitted,
        'forfeit_requested_by', v_existing_forfeit,
        'revealed', FALSE,
        'score', 0,
        'summary', NULL,
        'completed_at', NULL
    );

    IF p_stage_number = 1 THEN
        v_active_game := 'private_word_tetris';
    ELSIF p_stage_number = 2 THEN
        v_active_game := 'image_word_association';
    ELSIF p_stage_number = 3 THEN
        v_active_game := 'the_impostor';
    ELSE
        v_existing_choice := COALESCE(
            v_existing_stage -> 'shared_choice_state',
            jsonb_build_object(
                'stageNumber', p_stage_number,
                'seed', v_row.seed,
                'phase', 'pick_two',
                'phase1SubmittedBy', '{}'::jsonb,
                'phase2SubmittedBy', '{}'::jsonb
            )
        );
        v_existing_phase := COALESCE(v_existing_choice ->> 'phase', 'pick_two');

        IF v_existing_phase = 'resolved' THEN
            RETURN v_row;
        END IF;

        IF v_existing_phase = 'playing_winner' THEN
            v_active_game := NULLIF(btrim(COALESCE(v_existing_choice ->> 'winningGameId', '')), '');
            v_merged_stage := jsonb_set(v_merged_stage, '{shared_choice_state}', v_existing_choice, TRUE);
        ELSE
            v_active_game := NULL;
            v_incoming_choice := v_existing_choice;
            v_merged_p1 := COALESCE(v_existing_choice -> 'phase1SubmittedBy', '{}'::jsonb);
            v_merged_p2 := COALESCE(v_existing_choice -> 'phase2SubmittedBy', '{}'::jsonb);

            IF v_existing_phase = 'pick_two' THEN
                IF v_own_has_locked_secret
                   AND v_own_secret IS NOT NULL
                   AND jsonb_typeof(v_own_secret -> 'selectedPair') = 'array'
                   AND jsonb_array_length(v_own_secret -> 'selectedPair') = 2 THEN
                    v_merged_p1 := v_merged_p1 || jsonb_build_object(v_uid::text, TRUE);
                    v_merged_stage := jsonb_set(
                        v_merged_stage,
                        '{submitted_by}',
                        v_existing_submitted || jsonb_build_object(v_uid::text, TRUE),
                        TRUE
                    );
                END IF;
                v_incoming_choice := jsonb_set(v_incoming_choice, '{phase1SubmittedBy}', v_merged_p1, TRUE);
            ELSIF v_existing_phase = 'tiebreak_one' THEN
                v_tied_pair := v_existing_choice -> 'tiedPair';
                v_tiebreak_pick := NULLIF(btrim(COALESCE(v_own_secret ->> 'tiebreakPick', '')), '');
                IF v_own_has_locked_secret
                   AND v_tiebreak_pick IS NOT NULL
                   AND jsonb_typeof(v_tied_pair) = 'array'
                   AND (v_tied_pair @> to_jsonb(v_tiebreak_pick)) THEN
                    v_merged_p2 := v_merged_p2 || jsonb_build_object(v_uid::text, TRUE);
                END IF;
                v_incoming_choice := jsonb_set(v_incoming_choice, '{phase2SubmittedBy}', v_merged_p2, TRUE);
            END IF;

            v_merged_stage := jsonb_set(v_merged_stage, '{shared_choice_state}', v_incoming_choice, TRUE);
        END IF;
    END IF;

    IF v_active_game = 'private_word_tetris' AND jsonb_typeof(p_stage_result -> 'game_state') = 'object' THEN
        v_existing_game := COALESCE(v_existing_stage -> 'game_state', '{}'::jsonb);
        v_incoming_game := p_stage_result -> 'game_state';

        IF COALESCE(v_incoming_game ->> 'phase', 'naming') = 'finished' THEN
            RAISE EXCEPTION 'Para finalizar la Etapa % debes usar complete_straik_stage', p_stage_number;
        END IF;

        v_merged_named_by := '{}'::jsonb;
        IF COALESCE((v_existing_game -> 'namedBy' ->> v_partner_id::text)::boolean, FALSE) = TRUE THEN
            v_merged_named_by := v_merged_named_by || jsonb_build_object(v_partner_id::text, TRUE);
        END IF;
        IF COALESCE((v_existing_game -> 'namedBy' ->> v_uid::text)::boolean, FALSE) = TRUE
           OR (v_own_has_locked_secret AND COALESCE((v_incoming_game -> 'namedBy' ->> v_uid::text)::boolean, FALSE) = TRUE) THEN
            v_merged_named_by := v_merged_named_by || jsonb_build_object(v_uid::text, TRUE);
        END IF;

        v_incoming_game := jsonb_set(v_incoming_game, '{namedBy}', v_merged_named_by, TRUE);

        IF COALESCE((v_merged_named_by ->> v_user1::text)::boolean, FALSE) = TRUE
           AND COALESCE((v_merged_named_by ->> v_user2::text)::boolean, FALSE) = TRUE THEN
            v_incoming_game := jsonb_set(v_incoming_game, '{phase}', '"playing"'::jsonb, TRUE);
        ELSE
            v_incoming_game := jsonb_set(v_incoming_game, '{phase}', '"naming"'::jsonb, TRUE);
        END IF;

        v_merged_stage := jsonb_set(v_merged_stage, '{game_state}', v_incoming_game, TRUE);
    ELSIF v_active_game = 'private_word_tetris' AND jsonb_typeof(v_existing_stage -> 'game_state') = 'object' THEN
        v_merged_stage := jsonb_set(v_merged_stage, '{game_state}', v_existing_stage -> 'game_state', TRUE);
    END IF;

    IF v_active_game = 'image_word_association' AND jsonb_typeof(p_stage_result -> 'association_state') = 'object' THEN
        v_incoming_assoc := p_stage_result -> 'association_state';
        IF COALESCE(v_incoming_assoc ->> 'phase', 'playing') = 'finished'
           OR COALESCE(v_incoming_assoc ->> 'turnStep', '') = 'finished' THEN
            RAISE EXCEPTION 'Para finalizar la Etapa % debes usar complete_straik_stage', p_stage_number;
        END IF;
        v_merged_stage := jsonb_set(v_merged_stage, '{association_state}', v_incoming_assoc, TRUE);
    ELSIF v_active_game = 'image_word_association' AND jsonb_typeof(v_existing_stage -> 'association_state') = 'object' THEN
        v_merged_stage := jsonb_set(v_merged_stage, '{association_state}', v_existing_stage -> 'association_state', TRUE);
    END IF;

    IF v_active_game = 'the_impostor' AND jsonb_typeof(p_stage_result -> 'impostor_state') = 'object' THEN
        v_incoming_impostor := p_stage_result -> 'impostor_state';
        IF COALESCE(v_incoming_impostor ->> 'phase', 'playing') = 'finished'
           OR COALESCE(v_incoming_impostor ->> 'turnStep', '') = 'finished' THEN
            RAISE EXCEPTION 'Para finalizar la Etapa % debes usar complete_straik_stage', p_stage_number;
        END IF;
        v_merged_stage := jsonb_set(v_merged_stage, '{impostor_state}', v_incoming_impostor, TRUE);
    ELSIF v_active_game = 'the_impostor' AND jsonb_typeof(v_existing_stage -> 'impostor_state') = 'object' THEN
        v_merged_stage := jsonb_set(v_merged_stage, '{impostor_state}', v_existing_stage -> 'impostor_state', TRUE);
    END IF;

    UPDATE public.straik_experiences e
    SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY[v_stage_key], v_merged_stage, TRUE),
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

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
    v_stage_num SMALLINT;
    v_stage_key TEXT;
    v_existing_stage JSONB;
    v_existing_choice JSONB;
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

    v_stage_num := v_row.current_stage;
    v_stage_key := v_stage_num::text;

    IF v_stage_num NOT IN (2, 4, 5) THEN
        RAISE EXCEPTION 'Asociación de imágenes y palabras no corresponde a la Etapa %', v_stage_num;
    END IF;

    IF public.is_straik_stage_completed(v_row.stage_results, v_stage_num) THEN
        RETURN v_row;
    END IF;

    IF v_row.status <> 'active' THEN
        RAISE EXCEPTION 'La experiencia del Straik no está activa actualmente';
    END IF;

    IF NOT public.is_straik_stage_completed(v_row.stage_results, 1::smallint) THEN
        RAISE EXCEPTION 'La Etapa 1 debe completarse antes de continuar';
    END IF;
    IF v_stage_num >= 4 AND (
        NOT public.is_straik_stage_completed(v_row.stage_results, 2::smallint)
        OR NOT public.is_straik_stage_completed(v_row.stage_results, 3::smallint)
    ) THEN
        RAISE EXCEPTION 'Debes completar las etapas anteriores antes de jugar la Etapa %', v_stage_num;
    END IF;
    IF v_stage_num = 5 AND NOT public.is_straik_stage_completed(v_row.stage_results, 4::smallint) THEN
        RAISE EXCEPTION 'La Etapa 4 debe completarse antes de la Etapa 5';
    END IF;

    v_existing_stage := COALESCE(v_row.stage_results -> v_stage_key, '{}'::jsonb);

    IF v_stage_num IN (4, 5) THEN
        v_existing_choice := v_existing_stage -> 'shared_choice_state';
        IF v_existing_choice IS NULL
           OR COALESCE(v_existing_choice ->> 'phase', '') <> 'playing_winner'
           OR COALESCE(v_existing_choice ->> 'winningGameId', '') <> 'image_word_association' THEN
            RAISE EXCEPTION 'Asociación de imágenes y palabras no es el minijuego ganador activo en la Etapa %', v_stage_num;
        END IF;
    END IF;

    v_assoc := v_existing_stage -> 'association_state';

    IF v_assoc IS NULL OR jsonb_typeof(v_assoc) <> 'object' THEN
        RAISE EXCEPTION 'Estado de Asociación de imágenes y palabras no encontrado en la Etapa %', v_stage_num;
    END IF;

    v_round_number := COALESCE((v_assoc ->> 'roundNumber')::int, 1);
    v_total_rounds := GREATEST(1, COALESCE((v_assoc ->> 'totalRounds')::int, 6));
    v_completed_rounds_arr := CASE
        WHEN jsonb_typeof(v_assoc -> 'completedRounds') = 'array' THEN v_assoc -> 'completedRounds'
        ELSE '[]'::jsonb
    END;

    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(v_completed_rounds_arr) AS cr
        WHERE COALESCE((cr ->> 'roundNumber')::int, -1) = v_round_number
    ) THEN
        RETURN v_row;
    END IF;

    IF COALESCE(v_assoc ->> 'turnStep', '') <> 'confirm_reveal' THEN
        RAISE EXCEPTION 'La ronda actual de la Etapa % no está en paso confirm_reveal', v_stage_num;
    END IF;

    v_guessed_photo_id := NULLIF(btrim(COALESCE(v_assoc ->> 'guessedPhotoId', '')), '');
    IF v_guessed_photo_id IS NULL THEN
        RAISE EXCEPTION 'Falta guessedPhotoId para resolver la ronda de la Etapa %', v_stage_num;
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
      AND s.stage_number = v_stage_num
      AND s.user_id = v_clue_giver_id;

    IF v_clue_secret IS NULL THEN
        RAISE EXCEPTION 'Secreto privado del emisor no encontrado para la Etapa %', v_stage_num;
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
            'stage', v_stage_num,
            'outcome', 'pending',
            'submitted_by', COALESCE(v_existing_stage -> 'submitted_by', '{}'::jsonb),
            'forfeit_requested_by', COALESCE(v_existing_stage -> 'forfeit_requested_by', '{}'::jsonb),
            'revealed', FALSE,
            'score', 0,
            'summary', NULL,
            'completed_at', NULL,
            'association_state', v_next_assoc
        );

        IF v_stage_num IN (4, 5) AND v_existing_choice IS NOT NULL THEN
            v_next_stage := jsonb_set(v_next_stage, '{shared_choice_state}', v_existing_choice, TRUE);
        END IF;

        UPDATE public.straik_experiences e
        SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY[v_stage_key], v_next_stage, TRUE),
            updated_at = NOW()
        WHERE e.match_id = p_match_id
        RETURNING * INTO v_row;

        RETURN v_row;
    END IF;

    v_outcome := CASE WHEN v_next_hits_count >= 3 THEN 'won' ELSE 'lost' END;
    v_resolution_type := CASE WHEN v_outcome = 'won' THEN 'completed' ELSE 'defeat' END;
    v_score := LEAST(1000, GREATEST(0, v_next_hits_count * 120 + jsonb_array_length(v_next_completed_rounds) * 20));
    v_finish_reason := CASE
        WHEN v_outcome = 'won' THEN
            '¡Sintonía visual lograda! Acertasteis ' || v_next_hits_count || ' de ' || v_total_rounds || ' fotografías históricas con vuestras pistas privadas.'
        ELSE
            'Acertasteis ' || v_next_hits_count || ' de ' || v_total_rounds || ' fotografías históricas. Diferentes asociaciones, pero el recorrido avanza sin bloqueo.'
    END;

    UPDATE public.straik_stage_secrets
    SET is_locked = TRUE,
        is_revealed = TRUE,
        updated_at = NOW()
    WHERE match_id = p_match_id
      AND stage_number = v_stage_num;

    IF v_stage_num = 4 THEN
        UPDATE public.straik_plan_proposals
        SET is_revealed = TRUE,
            updated_at = NOW()
        WHERE match_id = p_match_id;
    END IF;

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
      AND s.stage_number = v_stage_num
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
        'stage', v_stage_num,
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

    IF v_stage_num IN (4, 5) AND v_existing_choice IS NOT NULL THEN
        v_next_stage := jsonb_set(
            v_next_stage,
            '{shared_choice_state}',
            v_existing_choice || jsonb_build_object('phase', 'resolved'),
            TRUE
        );
    END IF;

    v_reward := private_security.build_stage_reward_json(v_stage_num, v_outcome);

    SELECT COALESCE(jsonb_agg(elem ORDER BY COALESCE((elem ->> 'stage')::int, 0)), '[]'::jsonb)
    INTO v_next_rewards
    FROM (
        SELECT elem
        FROM jsonb_array_elements(COALESCE(v_row.unlocked_rewards, '[]'::jsonb)) AS elem
        WHERE COALESCE((elem ->> 'stage')::int, -1) <> v_stage_num
        UNION ALL
        SELECT v_reward
    ) AS combined;

    UPDATE public.straik_experiences e
    SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY[v_stage_key], v_next_stage, TRUE),
        unlocked_rewards = v_next_rewards,
        status = CASE WHEN v_stage_num = 5 THEN 'completed' ELSE e.status END,
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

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
    v_stage_num SMALLINT;
    v_stage_key TEXT;
    v_existing_stage JSONB;
    v_existing_choice JSONB;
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

    v_stage_num := v_row.current_stage;
    v_stage_key := v_stage_num::text;

    IF v_stage_num NOT IN (3, 4, 5) THEN
        RAISE EXCEPTION 'El impostor no corresponde a la Etapa %', v_stage_num;
    END IF;

    IF public.is_straik_stage_completed(v_row.stage_results, v_stage_num) THEN
        RETURN v_row;
    END IF;

    IF v_row.status <> 'active' THEN
        RAISE EXCEPTION 'La experiencia del Straik no está activa actualmente';
    END IF;

    IF NOT public.is_straik_stage_completed(v_row.stage_results, 1::smallint)
       OR NOT public.is_straik_stage_completed(v_row.stage_results, 2::smallint) THEN
        RAISE EXCEPTION 'Debes completar las Etapas 1 y 2 antes de continuar';
    END IF;
    IF v_stage_num >= 4 AND NOT public.is_straik_stage_completed(v_row.stage_results, 3::smallint) THEN
        RAISE EXCEPTION 'La Etapa 3 debe completarse antes de la Etapa %', v_stage_num;
    END IF;
    IF v_stage_num = 5 AND NOT public.is_straik_stage_completed(v_row.stage_results, 4::smallint) THEN
        RAISE EXCEPTION 'La Etapa 4 debe completarse antes de la Etapa 5';
    END IF;

    v_existing_stage := COALESCE(v_row.stage_results -> v_stage_key, '{}'::jsonb);

    IF v_stage_num IN (4, 5) THEN
        v_existing_choice := v_existing_stage -> 'shared_choice_state';
        IF v_existing_choice IS NULL
           OR COALESCE(v_existing_choice ->> 'phase', '') <> 'playing_winner'
           OR COALESCE(v_existing_choice ->> 'winningGameId', '') <> 'the_impostor' THEN
            RAISE EXCEPTION 'El impostor no es el minijuego ganador activo en la Etapa %', v_stage_num;
        END IF;
    END IF;

    v_impostor := v_existing_stage -> 'impostor_state';

    IF v_impostor IS NULL OR jsonb_typeof(v_impostor) <> 'object' THEN
        RAISE EXCEPTION 'Estado de El impostor no encontrado en la Etapa %', v_stage_num;
    END IF;

    v_turn_number := COALESCE((v_impostor ->> 'turnNumber')::int, 1);
    v_total_turns := GREATEST(1, COALESCE((v_impostor ->> 'totalTurns')::int, 2));
    v_completed_turns_arr := CASE
        WHEN jsonb_typeof(v_impostor -> 'completedTurns') = 'array' THEN v_impostor -> 'completedTurns'
        ELSE '[]'::jsonb
    END;

    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(v_completed_turns_arr) AS ct
        WHERE COALESCE((ct ->> 'turnNumber')::int, -1) = v_turn_number
    ) THEN
        RETURN v_row;
    END IF;

    IF COALESCE(v_impostor ->> 'turnStep', '') <> 'confirm_reveal' THEN
        RAISE EXCEPTION 'El turno actual de la Etapa % no está en paso confirm_reveal', v_stage_num;
    END IF;

    v_guessed_char_id := NULLIF(btrim(COALESCE(v_impostor ->> 'guessedCharacterId', '')), '');
    IF v_guessed_char_id IS NULL THEN
        RAISE EXCEPTION 'Falta guessedCharacterId para resolver el turno de la Etapa %', v_stage_num;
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
      AND s.stage_number = v_stage_num
      AND s.user_id = v_clue_giver_id;

    IF v_clue_secret IS NULL THEN
        RAISE EXCEPTION 'Secreto privado del emisor no encontrado para la Etapa %', v_stage_num;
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
            'stage', v_stage_num,
            'outcome', 'pending',
            'submitted_by', COALESCE(v_existing_stage -> 'submitted_by', '{}'::jsonb),
            'forfeit_requested_by', COALESCE(v_existing_stage -> 'forfeit_requested_by', '{}'::jsonb),
            'revealed', FALSE,
            'score', 0,
            'summary', NULL,
            'completed_at', NULL,
            'impostor_state', v_next_impostor
        );

        IF v_stage_num IN (4, 5) AND v_existing_choice IS NOT NULL THEN
            v_next_stage := jsonb_set(v_next_stage, '{shared_choice_state}', v_existing_choice, TRUE);
        END IF;

        UPDATE public.straik_experiences e
        SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY[v_stage_key], v_next_stage, TRUE),
            updated_at = NOW()
        WHERE e.match_id = p_match_id
        RETURNING * INTO v_row;

        RETURN v_row;
    END IF;

    v_outcome := CASE WHEN v_next_hits_count >= 1 THEN 'won' ELSE 'lost' END;
    v_resolution_type := CASE WHEN v_outcome = 'won' THEN 'completed' ELSE 'defeat' END;
    v_score := LEAST(1000, GREATEST(0, v_next_hits_count * 200 + jsonb_array_length(v_next_completed_turns) * 40));
    v_finish_reason := CASE
        WHEN v_next_hits_count >= 2 THEN
            '¡Doble supervivencia! Ambos identificasteis con exactitud al personaje asesino usando solo 2 palabras.'
        WHEN v_next_hits_count = 1 THEN
            '¡Misión superada! Desenmascarasteis a 1 de los 2 personajes secretos.'
        ELSE
            'Los dos asesinos lograron ocultarse entre los 10 sospechosos. Derrota registrada sin bloqueo.'
    END;

    UPDATE public.straik_stage_secrets
    SET is_locked = TRUE,
        is_revealed = TRUE,
        updated_at = NOW()
    WHERE match_id = p_match_id
      AND stage_number = v_stage_num;

    IF v_stage_num = 4 THEN
        UPDATE public.straik_plan_proposals
        SET is_revealed = TRUE,
            updated_at = NOW()
        WHERE match_id = p_match_id;
    END IF;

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
      AND s.stage_number = v_stage_num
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
        'stage', v_stage_num,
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

    IF v_stage_num IN (4, 5) AND v_existing_choice IS NOT NULL THEN
        v_next_stage := jsonb_set(
            v_next_stage,
            '{shared_choice_state}',
            v_existing_choice || jsonb_build_object('phase', 'resolved'),
            TRUE
        );
    END IF;

    v_reward := private_security.build_stage_reward_json(v_stage_num, v_outcome);

    SELECT COALESCE(jsonb_agg(elem ORDER BY COALESCE((elem ->> 'stage')::int, 0)), '[]'::jsonb)
    INTO v_next_rewards
    FROM (
        SELECT elem
        FROM jsonb_array_elements(COALESCE(v_row.unlocked_rewards, '[]'::jsonb)) AS elem
        WHERE COALESCE((elem ->> 'stage')::int, -1) <> v_stage_num
        UNION ALL
        SELECT v_reward
    ) AS combined;

    UPDATE public.straik_experiences e
    SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY[v_stage_key], v_next_stage, TRUE),
        unlocked_rewards = v_next_rewards,
        status = CASE WHEN v_stage_num = 5 THEN 'completed' ELSE e.status END,
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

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
    v_existing_choice JSONB;
    v_active_game TEXT;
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

    IF p_stage_number NOT IN (1, 2, 3, 4, 5) THEN
        RAISE EXCEPTION 'Etapa inválida';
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
    IF p_stage_number >= 4 AND NOT public.is_straik_stage_completed(v_row.stage_results, 3::smallint) THEN
        RAISE EXCEPTION 'La Etapa 3 debe completarse antes de la Etapa 4';
    END IF;
    IF p_stage_number = 5 AND NOT public.is_straik_stage_completed(v_row.stage_results, 4::smallint) THEN
        RAISE EXCEPTION 'La Etapa 4 debe completarse antes de la Etapa 5';
    END IF;

    v_existing_stage := COALESCE(v_row.stage_results -> v_stage_key, '{}'::jsonb);

    IF p_stage_number = 1 THEN
        v_active_game := 'private_word_tetris';
    ELSIF p_stage_number = 2 THEN
        v_active_game := 'image_word_association';
    ELSIF p_stage_number = 3 THEN
        v_active_game := 'the_impostor';
    ELSE
        v_existing_choice := v_existing_stage -> 'shared_choice_state';
        IF v_existing_choice IS NULL
           OR COALESCE(v_existing_choice ->> 'phase', '') <> 'playing_winner' THEN
            RAISE EXCEPTION 'Primero debéis completar la votación compartida de la Etapa % y jugar el minijuego ganador', p_stage_number;
        END IF;
        v_active_game := NULLIF(btrim(COALESCE(v_existing_choice ->> 'winningGameId', '')), '');
        IF v_active_game NOT IN ('private_word_tetris', 'image_word_association', 'the_impostor') THEN
            RAISE EXCEPTION 'No se encontró un minijuego ganador válido para la Etapa %', p_stage_number;
        END IF;
    END IF;

    IF v_active_game = 'private_word_tetris' THEN
        SELECT COUNT(*)
        INTO v_locked_count
        FROM public.straik_stage_secrets s
        WHERE s.match_id = p_match_id
          AND s.stage_number = p_stage_number
          AND s.is_locked = TRUE
          AND s.user_id IN (v_user1, v_user2)
          AND jsonb_typeof(private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload) -> 'pieceNames') = 'object';

        v_existing_game := COALESCE(v_existing_stage -> 'game_state', '{}'::jsonb);

        IF v_locked_count < 2 OR COALESCE(v_existing_game ->> 'phase', 'naming') <> 'playing' THEN
            RAISE EXCEPTION 'Ambos participantes deben bloquear sus palabras privadas y comenzar el tablero antes de cerrar la Etapa %', p_stage_number;
        END IF;

        IF p_outcome = 'won' THEN
            v_target_cells := v_existing_game -> 'board' -> 'targetCells';

            IF p_final_state IS NULL
               OR jsonb_typeof(p_final_state -> 'placements') <> 'array'
               OR jsonb_array_length(p_final_state -> 'placements') < 1
               OR v_target_cells IS NULL
               OR jsonb_typeof(v_target_cells) <> 'array'
               OR jsonb_array_length(v_target_cells) < 1 THEN
                RAISE EXCEPTION 'Estado final de victoria inválido para la Etapa %', p_stage_number;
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
                RAISE EXCEPTION 'Estado final de victoria inválido para la Etapa %: celdas cubiertas (%) distintas de targetCells (%) o fuera de tablero', p_stage_number, v_unique_covered_count, v_target_cell_count;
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
            RAISE EXCEPTION 'Para registrar derrota en la Etapa % debe haberse producido una jugada real; usa el cierre consensuado para abandonar antes', p_stage_number;
        END IF;
    ELSIF v_active_game = 'image_word_association' THEN
        SELECT COUNT(*)
        INTO v_secret_count
        FROM public.straik_stage_secrets s
        WHERE s.match_id = p_match_id
          AND s.stage_number = p_stage_number
          AND s.user_id IN (v_user1, v_user2)
          AND (
              p_stage_number = 2
              OR jsonb_typeof(private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload) -> 'playerState') = 'object'
          );

        v_existing_assoc := COALESCE(v_existing_stage -> 'association_state', '{}'::jsonb);
        v_required_rounds := GREATEST(1, COALESCE((p_final_state ->> 'totalRounds')::int, (v_existing_assoc ->> 'totalRounds')::int, 6));
        v_completed_rounds := GREATEST(
            jsonb_array_length(COALESCE(p_final_state -> 'completedRounds', '[]'::jsonb)),
            jsonb_array_length(COALESCE(v_existing_assoc -> 'completedRounds', '[]'::jsonb))
        );

        IF v_secret_count < 2
           OR v_completed_rounds < v_required_rounds
           OR COALESCE(p_final_state ->> 'turnStep', v_existing_assoc ->> 'turnStep', '') NOT IN ('round_summary', 'finished') THEN
            RAISE EXCEPTION 'La Etapa % solo se cierra de forma natural al completar las % rondas; para terminar antes ambos deben confirmar abandono', p_stage_number, v_required_rounds;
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
                RAISE EXCEPTION 'Estado final de victoria inválido para la Etapa %: se requieren al menos 3 aciertos reales (obtenidos: %)', p_stage_number, v_real_hits_count;
            END IF;
        END IF;

        UPDATE public.straik_stage_secrets
        SET is_locked = TRUE,
            updated_at = NOW()
        WHERE match_id = p_match_id
          AND stage_number = p_stage_number;
    ELSIF v_active_game = 'the_impostor' THEN
        SELECT COUNT(*)
        INTO v_secret_count
        FROM public.straik_stage_secrets s
        WHERE s.match_id = p_match_id
          AND s.stage_number = p_stage_number
          AND s.user_id IN (v_user1, v_user2)
          AND (
              p_stage_number = 3
              OR jsonb_typeof(private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload) -> 'playerState') = 'object'
          );

        v_existing_impostor := COALESCE(v_existing_stage -> 'impostor_state', '{}'::jsonb);
        v_required_turns := GREATEST(1, COALESCE((p_final_state ->> 'totalTurns')::int, (v_existing_impostor ->> 'totalTurns')::int, 2));
        v_completed_turns := GREATEST(
            jsonb_array_length(COALESCE(p_final_state -> 'completedTurns', '[]'::jsonb)),
            jsonb_array_length(COALESCE(v_existing_impostor -> 'completedTurns', '[]'::jsonb))
        );

        IF v_secret_count < 2
           OR v_completed_turns < v_required_turns
           OR COALESCE(p_final_state ->> 'turnStep', v_existing_impostor ->> 'turnStep', '') NOT IN ('turn_summary', 'finished') THEN
            RAISE EXCEPTION 'La Etapa % solo se cierra de forma natural al completar los % turnos; para terminar antes ambos deben confirmar abandono', p_stage_number, v_required_turns;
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
                RAISE EXCEPTION 'Estado final de victoria inválido para la Etapa %: se requiere al menos 1 acierto real (obtenidos: %)', p_stage_number, v_real_hits_count;
            END IF;
        END IF;

        UPDATE public.straik_stage_secrets
        SET is_locked = TRUE,
            updated_at = NOW()
        WHERE match_id = p_match_id
          AND stage_number = p_stage_number;
    END IF;

    UPDATE public.straik_stage_secrets
    SET is_locked = TRUE,
        is_revealed = TRUE,
        updated_at = NOW()
    WHERE match_id = p_match_id
      AND stage_number = p_stage_number;

    IF p_stage_number = 4 THEN
        UPDATE public.straik_plan_proposals
        SET is_revealed = TRUE,
            updated_at = NOW()
        WHERE match_id = p_match_id;
    END IF;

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

    IF v_active_game = 'private_word_tetris' AND p_final_state IS NOT NULL AND jsonb_typeof(p_final_state) = 'object' THEN
        v_next_stage := jsonb_set(v_next_stage, '{game_state}', p_final_state || jsonb_build_object('phase', 'finished', 'outcome', p_outcome), TRUE);
    ELSIF v_active_game = 'image_word_association' AND p_final_state IS NOT NULL AND jsonb_typeof(p_final_state) = 'object' THEN
        v_next_stage := jsonb_set(v_next_stage, '{association_state}', p_final_state || jsonb_build_object('phase', 'finished', 'turnStep', 'finished', 'outcome', p_outcome), TRUE);
    ELSIF v_active_game = 'the_impostor' AND p_final_state IS NOT NULL AND jsonb_typeof(p_final_state) = 'object' THEN
        v_next_stage := jsonb_set(v_next_stage, '{impostor_state}', p_final_state || jsonb_build_object('phase', 'finished', 'turnStep', 'finished', 'outcome', p_outcome), TRUE);
    END IF;

    IF p_stage_number IN (4, 5) AND v_existing_choice IS NOT NULL THEN
        v_next_stage := jsonb_set(
            v_next_stage,
            '{shared_choice_state}',
            v_existing_choice || jsonb_build_object('phase', 'resolved'),
            TRUE
        );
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
        status = CASE WHEN p_stage_number = 5 THEN 'completed' ELSE e.status END,
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.request_straik_stage_forfeit(
    p_match_id UUID,
    p_stage_number SMALLINT,
    p_cancel BOOLEAN DEFAULT FALSE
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
    v_existing_choice JSONB;
    v_active_game TEXT;
    v_existing_game JSONB;
    v_existing_assoc JSONB;
    v_existing_impostor JSONB;
    v_forfeit_by JSONB;
    v_both_confirmed BOOLEAN;
    v_locked_count INT;
    v_secret_count INT;
    v_revealed_secrets JSONB := '{}'::jsonb;
    v_reward JSONB;
    v_next_rewards JSONB;
    v_next_stage JSONB;
    v_now TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
    v_summary CONSTANT TEXT := 'Partida cerrada por acuerdo mutuo de abandono. Secretos revelados y etapa desbloqueada para avanzar.';
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF p_stage_number NOT IN (1, 2, 3, 4, 5) THEN
        RAISE EXCEPTION 'Etapa inválida para cierre por abandono consensuado';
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
        RAISE EXCEPTION 'Solo se puede solicitar abandono en la etapa activa actual (%)', v_row.current_stage;
    END IF;

    IF p_stage_number >= 2 AND NOT public.is_straik_stage_completed(v_row.stage_results, 1::smallint) THEN
        RAISE EXCEPTION 'La Etapa 1 debe completarse antes de la Etapa 2';
    END IF;
    IF p_stage_number >= 3 AND NOT public.is_straik_stage_completed(v_row.stage_results, 2::smallint) THEN
        RAISE EXCEPTION 'La Etapa 2 debe completarse antes de la Etapa 3';
    END IF;
    IF p_stage_number >= 4 AND NOT public.is_straik_stage_completed(v_row.stage_results, 3::smallint) THEN
        RAISE EXCEPTION 'La Etapa 3 debe completarse antes de la Etapa 4';
    END IF;
    IF p_stage_number = 5 AND NOT public.is_straik_stage_completed(v_row.stage_results, 4::smallint) THEN
        RAISE EXCEPTION 'La Etapa 4 debe completarse antes de la Etapa 5';
    END IF;

    v_existing_stage := COALESCE(v_row.stage_results -> v_stage_key, '{}'::jsonb);

    IF p_stage_number = 1 THEN
        v_active_game := 'private_word_tetris';
    ELSIF p_stage_number = 2 THEN
        v_active_game := 'image_word_association';
    ELSIF p_stage_number = 3 THEN
        v_active_game := 'the_impostor';
    ELSE
        v_existing_choice := v_existing_stage -> 'shared_choice_state';
        IF v_existing_choice IS NULL
           OR COALESCE(v_existing_choice ->> 'phase', '') <> 'playing_winner' THEN
            RAISE EXCEPTION 'El cierre por abandono consensuado solo está disponible tras elegir el minijuego ganador en la Etapa %', p_stage_number;
        END IF;
        v_active_game := NULLIF(btrim(COALESCE(v_existing_choice ->> 'winningGameId', '')), '');
        IF v_active_game NOT IN ('private_word_tetris', 'image_word_association', 'the_impostor') THEN
            RAISE EXCEPTION 'No se encontró un minijuego ganador válido para la Etapa %', p_stage_number;
        END IF;
    END IF;

    IF v_active_game = 'private_word_tetris' THEN
        SELECT COUNT(*)
        INTO v_locked_count
        FROM public.straik_stage_secrets s
        WHERE s.match_id = p_match_id
          AND s.stage_number = p_stage_number
          AND s.is_locked = TRUE
          AND s.user_id IN (v_user1, v_user2)
          AND jsonb_typeof(private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload) -> 'pieceNames') = 'object';

        v_existing_game := COALESCE(v_existing_stage -> 'game_state', '{}'::jsonb);

        IF v_locked_count < 2 OR COALESCE(v_existing_game ->> 'phase', 'naming') <> 'playing' THEN
            RAISE EXCEPTION 'Ambos participantes deben bloquear sus palabras privadas e iniciar el tablero antes de proponer cierre por abandono';
        END IF;
    ELSE
        SELECT COUNT(*)
        INTO v_secret_count
        FROM public.straik_stage_secrets s
        WHERE s.match_id = p_match_id
          AND s.stage_number = p_stage_number
          AND s.user_id IN (v_user1, v_user2);

        IF v_secret_count < 2 THEN
            RAISE EXCEPTION 'Ambos participantes deben haber entrado en la Etapa % antes de proponer cierre por abandono', p_stage_number;
        END IF;
    END IF;

    v_forfeit_by := COALESCE(v_existing_stage -> 'forfeit_requested_by', '{}'::jsonb);
    IF jsonb_typeof(v_forfeit_by) <> 'object' THEN
        v_forfeit_by := '{}'::jsonb;
    END IF;

    IF COALESCE(p_cancel, FALSE) = TRUE THEN
        v_forfeit_by := v_forfeit_by - v_uid::text;
        v_next_stage := v_existing_stage || jsonb_build_object(
            'stage', p_stage_number,
            'forfeit_requested_by', v_forfeit_by
        );

        UPDATE public.straik_experiences e
        SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY[v_stage_key], v_next_stage, TRUE),
            updated_at = NOW()
        WHERE e.match_id = p_match_id
        RETURNING * INTO v_row;

        RETURN v_row;
    END IF;

    v_forfeit_by := v_forfeit_by || jsonb_build_object(v_uid::text, TRUE);
    v_both_confirmed :=
        COALESCE((v_forfeit_by ->> v_user1::text)::boolean, FALSE) = TRUE
        AND COALESCE((v_forfeit_by ->> v_user2::text)::boolean, FALSE) = TRUE;

    IF NOT v_both_confirmed THEN
        v_next_stage := v_existing_stage || jsonb_build_object(
            'stage', p_stage_number,
            'outcome', 'pending',
            'revealed', FALSE,
            'forfeit_requested_by', v_forfeit_by
        );

        UPDATE public.straik_experiences e
        SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY[v_stage_key], v_next_stage, TRUE),
            updated_at = NOW()
        WHERE e.match_id = p_match_id
        RETURNING * INTO v_row;

        RETURN v_row;
    END IF;

    UPDATE public.straik_stage_secrets
    SET is_locked = TRUE,
        is_revealed = TRUE,
        updated_at = NOW()
    WHERE match_id = p_match_id
      AND stage_number = p_stage_number;

    IF p_stage_number = 4 THEN
        UPDATE public.straik_plan_proposals
        SET is_revealed = TRUE,
            updated_at = NOW()
        WHERE match_id = p_match_id;
    END IF;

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

    v_next_stage := jsonb_build_object(
        'stage', p_stage_number,
        'outcome', 'abandoned',
        'resolution_type', 'abandoned',
        'abandoned_by', jsonb_build_array(v_user1::text, v_user2::text),
        'forfeit_requested_by', jsonb_build_object(v_user1::text, TRUE, v_user2::text, TRUE),
        'submitted_by', jsonb_build_object(v_user1::text, TRUE, v_user2::text, TRUE),
        'revealed', TRUE,
        'score', 0,
        'summary', v_summary,
        'revealed_secrets', v_revealed_secrets,
        'completed_at', v_now
    );

    IF v_active_game = 'private_word_tetris' AND jsonb_typeof(v_existing_stage -> 'game_state') = 'object' THEN
        v_next_stage := jsonb_set(
            v_next_stage,
            '{game_state}',
            (v_existing_stage -> 'game_state') || jsonb_build_object(
                'phase', 'finished',
                'outcome', 'abandoned',
                'finishReason', v_summary
            ),
            TRUE
        );
    ELSIF v_active_game = 'image_word_association' AND jsonb_typeof(v_existing_stage -> 'association_state') = 'object' THEN
        v_existing_assoc := v_existing_stage -> 'association_state';
        v_next_stage := jsonb_set(
            v_next_stage,
            '{association_state}',
            v_existing_assoc || jsonb_build_object(
                'phase', 'finished',
                'turnStep', 'finished',
                'outcome', 'abandoned',
                'finishReason', v_summary
            ),
            TRUE
        );
    ELSIF v_active_game = 'the_impostor' AND jsonb_typeof(v_existing_stage -> 'impostor_state') = 'object' THEN
        v_existing_impostor := v_existing_stage -> 'impostor_state';
        v_next_stage := jsonb_set(
            v_next_stage,
            '{impostor_state}',
            v_existing_impostor || jsonb_build_object(
                'phase', 'finished',
                'turnStep', 'finished',
                'outcome', 'abandoned',
                'finishReason', v_summary
            ),
            TRUE
        );
    END IF;

    IF p_stage_number IN (4, 5) AND v_existing_choice IS NOT NULL THEN
        v_next_stage := jsonb_set(
            v_next_stage,
            '{shared_choice_state}',
            v_existing_choice || jsonb_build_object('phase', 'resolved'),
            TRUE
        );
    END IF;

    v_reward := private_security.build_stage_reward_json(p_stage_number, 'abandoned');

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
    v_summary TEXT;
    v_stage_label TEXT;
    v_game_title TEXT;
    v_now TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
    v_final_choice JSONB;
    v_next_stage JSONB;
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

    IF NOT (
        public.is_straik_stage_completed(v_row.stage_results, 1::smallint)
        AND public.is_straik_stage_completed(v_row.stage_results, 2::smallint)
        AND public.is_straik_stage_completed(v_row.stage_results, 3::smallint)
        AND (p_stage_number = 4 OR public.is_straik_stage_completed(v_row.stage_results, 4::smallint))
    ) THEN
        RAISE EXCEPTION 'Debes completar las etapas anteriores antes de resolver la Etapa %', p_stage_number;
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

    IF v_phase IN ('playing_winner', 'resolved') THEN
        RETURN v_row;
    END IF;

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

        v_winner := v_overlap[1];
        v_res_mode := 'unique_overlap';
        v_game_title := CASE v_winner
            WHEN 'private_word_tetris' THEN 'Piezas y palabras'
            WHEN 'image_word_association' THEN 'Asociación de imágenes y palabras'
            ELSE 'El impostor'
        END;
        v_summary := v_stage_label || ' resuelta por coincidencia única: «' || v_game_title || '» fue el juego común entre vuestros dos pares.';

        v_final_choice := v_choice || jsonb_build_object(
            'stageNumber', p_stage_number,
            'seed', v_row.seed,
            'phase', 'playing_winner',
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
        ELSE
            v_winner := v_tied_pair[
                1 + (abs(hashtext('straikfail:tiebreak:' || v_row.seed || ':' || p_stage_number::text || ':' || v_tied_pair[1] || ':' || v_tied_pair[2])::bigint) % 2)::int
            ];
            v_res_mode := 'tiebreak_random';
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
            'phase', 'playing_winner',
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
    SET is_locked = FALSE,
        updated_at = NOW()
    WHERE match_id = p_match_id
      AND stage_number = p_stage_number;

    v_next_stage := jsonb_build_object(
        'stage', p_stage_number,
        'outcome', 'pending',
        'submitted_by', '{}'::jsonb,
        'forfeit_requested_by', '{}'::jsonb,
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
END;
$$;

REVOKE ALL ON FUNCTION public.save_straik_stage_secret(UUID, SMALLINT, JSONB, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_straik_stage_secret(UUID, SMALLINT, JSONB, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.patch_straik_stage_result(UUID, SMALLINT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.patch_straik_stage_result(UUID, SMALLINT, JSONB) TO authenticated;

REVOKE ALL ON FUNCTION public.resolve_association_round(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_association_round(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.resolve_impostor_turn(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_impostor_turn(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.complete_straik_stage(UUID, SMALLINT, TEXT, INT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_straik_stage(UUID, SMALLINT, TEXT, INT, TEXT, JSONB) TO authenticated;

REVOKE ALL ON FUNCTION public.request_straik_stage_forfeit(UUID, SMALLINT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_straik_stage_forfeit(UUID, SMALLINT, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.resolve_shared_choice_stage(UUID, SMALLINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_shared_choice_stage(UUID, SMALLINT) TO authenticated;

NOTIFY pgrst, 'reload schema';
