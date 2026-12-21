-- ============================================================================
-- STRAIKFAIL - MIGRACIÓN INCREMENTAL IDEMPOTENTE (2026-05-05)
-- ============================================================================
-- Soluciona definitivamente:
--   1. Error `function public.is_straik_stage_completed(jsonb, integer) does not exist`:
--      - PostgreSQL no realiza downcast implícito de `integer` (literales 1..5) a `smallint`.
--      - Se mantiene `public.is_straik_stage_completed(JSONB, SMALLINT)`, se añade la sobrecarga
--        compatible `public.is_straik_stage_completed(JSONB, INT)` y se castean explícitamente
--        todos los argumentos (`1::smallint`..`5::smallint`) en las 6 RPCs que la invocan.
--   2. Regresión en `public.complete_straik_stage` (introducida en 20260503):
--      - Restaura `p_outcome IN ('won', 'lost')`, `revealed: TRUE`, `submitted_by`,
--        `unlocked_rewards`, `resolution_type` ('completed' | 'defeat'), validaciones
--        secuenciales y comprobaciones de juego real para las Etapas 1, 2 y 3.
--   3. Abandono / cierre anticipado consensuado para 2 jugadores (`request_straik_stage_forfeit`):
--      - Impide que un único participante cierre una partida como derrota unilateralmente
--        para saltarse juegos o revelar secretos del compañero sin consentimiento.
--      - Exige confirmación de AMBOS participantes (`forfeit_requested_by`), permite
--        cancelar la solicitud mientras espera, y al confirmar ambos registra de forma
--        idempotente `outcome = 'abandoned'`, `resolution_type = 'abandoned'` y
--        `abandoned_by = [user1, user2]`, sincronizado en tiempo real y persistente.
-- ============================================================================

-- 1. Helper `public.is_straik_stage_completed` (SMALLINT + sobrecarga INT)
-- Reconoce resultados completados reales: 'won', 'lost' y 'abandoned'
CREATE OR REPLACE FUNCTION public.is_straik_stage_completed(
    p_stage_results JSONB,
    p_stage SMALLINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
    v_stage JSONB;
BEGIN
    IF p_stage IS NULL OR p_stage < 1 OR p_stage > 5 THEN
        RETURN FALSE;
    END IF;

    IF p_stage_results IS NULL OR jsonb_typeof(p_stage_results) <> 'object' THEN
        RETURN FALSE;
    END IF;

    v_stage := p_stage_results -> (p_stage::text);
    IF v_stage IS NULL OR jsonb_typeof(v_stage) <> 'object' THEN
        RETURN FALSE;
    END IF;

    RETURN COALESCE((v_stage ->> 'revealed')::boolean, FALSE) = TRUE
       AND COALESCE(v_stage ->> 'outcome', 'pending') IN ('won', 'lost', 'abandoned')
       AND NULLIF(btrim(COALESCE(v_stage ->> 'completed_at', '')), '') IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_straik_stage_completed(
    p_stage_results JSONB,
    p_stage INT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
BEGIN
    IF p_stage IS NULL OR p_stage < 1 OR p_stage > 5 THEN
        RETURN FALSE;
    END IF;

    RETURN public.is_straik_stage_completed(p_stage_results, p_stage::smallint);
END;
$$;

REVOKE ALL ON FUNCTION public.is_straik_stage_completed(JSONB, SMALLINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_straik_stage_completed(JSONB, SMALLINT) TO authenticated;

REVOKE ALL ON FUNCTION public.is_straik_stage_completed(JSONB, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_straik_stage_completed(JSONB, INT) TO authenticated;

-- 2. Recompensas diferenciadas para victoria, derrota real y abandono consensuado
CREATE OR REPLACE FUNCTION private_security.build_stage_reward_json(
    p_stage SMALLINT,
    p_outcome TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SET search_path = private_security, public
AS $$
DECLARE
    v_title TEXT;
    v_desc TEXT;
    v_now TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
    IF p_outcome = 'won' THEN
        CASE p_stage
            WHEN 1 THEN
                v_title := 'Foto favorita desbloqueada';
                v_desc := 'Revela la foto favorita guardada en el perfil permanente tras completar la Etapa 1.';
            WHEN 2 THEN
                v_title := 'Foto de logro personal desbloqueada';
                v_desc := 'Revela la fotografía de orgullo, actuación, viaje o experiencia destacada tras la Etapa 2.';
            WHEN 3 THEN
                v_title := 'Obra cultural favorita desbloqueada';
                v_desc := 'Revela la canción, videojuego, película o libro favorito del perfil tras la Etapa 3.';
            WHEN 4 THEN
                v_title := 'Propuesta de plan personalizada';
                v_desc := 'Desbloquea el plan específico que cada uno propuso para quedar en este Straik.';
            ELSE
                v_title := 'Contactos externos desbloqueados';
                v_desc := 'Cierra las 5 etapas revelando vuestros enlaces y canales de contacto externos para continuar fuera de la app.';
        END CASE;

        RETURN jsonb_build_object(
            'id', 'reward-stage-' || p_stage::text || '-win',
            'stage', p_stage,
            'title', v_title,
            'description', v_desc,
            'tier', 'win',
            'unlocked_at', v_now
        );
    END IF;

    IF p_outcome = 'abandoned' THEN
        RETURN jsonb_build_object(
            'id', 'reward-stage-' || p_stage::text || '-resilience',
            'stage', p_stage,
            'title', 'Cierre pactado · Etapa ' || p_stage::text,
            'description', 'Ambos participantes acordasteis cerrar esta etapa por abandono mutuo y seguir adelante.',
            'tier', 'resilience',
            'unlocked_at', v_now
        );
    END IF;

    RETURN jsonb_build_object(
        'id', 'reward-stage-' || p_stage::text || '-resilience',
        'stage', p_stage,
        'title', 'Pulso Libre · Etapa ' || p_stage::text,
        'description', 'Aunque no hubo victoria en esta ronda, la conexión siguió adelante sin frenarse.',
        'tier', 'resilience',
        'unlocked_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION private_security.build_stage_reward_json(SMALLINT, TEXT) FROM PUBLIC, anon, authenticated;

-- 3. `reveal_straik_plan_proposals` con casts explícitos `::smallint`
CREATE OR REPLACE FUNCTION public.reveal_straik_plan_proposals(
    p_match_id UUID
)
RETURNS TABLE (
    match_id UUID,
    author_user_id UUID,
    plan_text TEXT,
    is_revealed BOOLEAN,
    updated_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_exp public.straik_experiences;
    v_stage4_legit BOOLEAN;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.matches m
        WHERE m.id = p_match_id
          AND (m.user1_id = v_uid OR m.user2_id = v_uid)
          AND NOT EXISTS (
              SELECT 1 FROM public.user_blocks ub
              WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                 OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
          )
    ) THEN
        RAISE EXCEPTION 'No autorizado para este Straik';
    END IF;

    SELECT *
    INTO v_exp
    FROM public.straik_experiences e
    WHERE e.match_id = p_match_id;

    v_stage4_legit :=
        v_exp.match_id IS NOT NULL
        AND public.is_straik_stage_completed(v_exp.stage_results, 1::smallint)
        AND public.is_straik_stage_completed(v_exp.stage_results, 2::smallint)
        AND public.is_straik_stage_completed(v_exp.stage_results, 3::smallint)
        AND public.is_straik_stage_completed(v_exp.stage_results, 4::smallint);

    IF v_stage4_legit THEN
        UPDATE public.straik_plan_proposals p
        SET is_revealed = TRUE,
            updated_at = NOW()
        WHERE p.match_id = p_match_id
          AND p.is_revealed = FALSE;
    END IF;

    RETURN QUERY
    SELECT p.match_id, p.author_user_id, p.plan_text, p.is_revealed, p.updated_at
    FROM public.straik_plan_proposals p
    WHERE p.match_id = p_match_id
      AND (
          p.author_user_id = v_uid
          OR (v_stage4_legit AND p.is_revealed = TRUE)
      );
END;
$$;

-- 4. `get_straik_unlocked_profile_rewards` con casts explícitos `::smallint`
CREATE OR REPLACE FUNCTION public.get_straik_unlocked_profile_rewards(
    p_match_id UUID
)
RETURNS TABLE (
    partner_id UUID,
    favorite_photo_url TEXT,
    proud_photo_url TEXT,
    proud_photo_caption TEXT,
    favorite_cultural_work JSONB,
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
    v_partner_id UUID;
    v_exp public.straik_experiences;
    v_s1 BOOLEAN;
    v_s2 BOOLEAN;
    v_s3 BOOLEAN;
    v_s5 BOOLEAN;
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

    v_partner_id := CASE WHEN v_user1 = v_uid THEN v_user2 ELSE v_user1 END;

    SELECT *
    INTO v_exp
    FROM public.straik_experiences e
    WHERE e.match_id = p_match_id;

    IF v_exp.match_id IS NULL THEN
        RETURN;
    END IF;

    v_s1 := public.is_straik_stage_completed(v_exp.stage_results, 1::smallint);
    v_s2 := v_s1 AND public.is_straik_stage_completed(v_exp.stage_results, 2::smallint);
    v_s3 := v_s2 AND public.is_straik_stage_completed(v_exp.stage_results, 3::smallint);
    v_s5 := v_s3
            AND public.is_straik_stage_completed(v_exp.stage_results, 4::smallint)
            AND public.is_straik_stage_completed(v_exp.stage_results, 5::smallint)
            AND v_exp.status = 'completed';

    RETURN QUERY
    SELECT
        p.id AS partner_id,
        CASE WHEN v_s1 THEN p.favorite_photo_url ELSE NULL END AS favorite_photo_url,
        CASE WHEN v_s2 THEN p.proud_photo_url ELSE NULL END AS proud_photo_url,
        CASE WHEN v_s2 THEN p.proud_photo_caption ELSE NULL END AS proud_photo_caption,
        CASE WHEN v_s3 THEN p.favorite_cultural_work ELSE NULL END AS favorite_cultural_work,
        CASE WHEN v_s5 THEN p.external_contacts ELSE NULL END AS external_contacts
    FROM public.profiles p
    WHERE p.id = v_partner_id;
END;
$$;

-- 5. `get_straik_unlocked_contacts` con casts explícitos `::smallint`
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
    v_exp public.straik_experiences;
    v_all_completed BOOLEAN;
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
    INTO v_exp
    FROM public.straik_experiences e
    WHERE e.match_id = p_match_id;

    v_all_completed :=
        v_exp.match_id IS NOT NULL
        AND v_exp.status = 'completed'
        AND public.is_straik_stage_completed(v_exp.stage_results, 1::smallint)
        AND public.is_straik_stage_completed(v_exp.stage_results, 2::smallint)
        AND public.is_straik_stage_completed(v_exp.stage_results, 3::smallint)
        AND public.is_straik_stage_completed(v_exp.stage_results, 4::smallint)
        AND public.is_straik_stage_completed(v_exp.stage_results, 5::smallint);

    IF NOT v_all_completed THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT p.id AS user_id, p.external_contacts
    FROM public.profiles p
    WHERE p.id IN (v_user1, v_user2)
      AND p.external_contacts IS NOT NULL;
END;
$$;

-- 6. `patch_straik_stage_result` preservando `forfeit_requested_by` solo desde BD
--    y bloqueando cierres encubiertos por `turnStep = 'finished'` o `phase = 'finished'`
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

    -- Preservar submitted_by y forfeit_requested_by exclusivamente desde servidor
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

    -- Etapa 1: Piezas y palabras
    IF p_stage_number = 1 AND jsonb_typeof(p_stage_result -> 'game_state') = 'object' THEN
        v_existing_game := COALESCE(v_existing_stage -> 'game_state', '{}'::jsonb);
        v_incoming_game := p_stage_result -> 'game_state';

        IF COALESCE(v_incoming_game ->> 'phase', 'naming') = 'finished' THEN
            RAISE EXCEPTION 'Para finalizar la Etapa 1 debes usar complete_straik_stage';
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
    ELSIF p_stage_number = 1 AND jsonb_typeof(v_existing_stage -> 'game_state') = 'object' THEN
        v_merged_stage := jsonb_set(v_merged_stage, '{game_state}', v_existing_stage -> 'game_state', TRUE);
    END IF;

    -- Etapa 2: Asociación de imágenes y palabras (solo jugadas en curso)
    IF p_stage_number = 2 AND jsonb_typeof(p_stage_result -> 'association_state') = 'object' THEN
        v_incoming_assoc := p_stage_result -> 'association_state';
        IF COALESCE(v_incoming_assoc ->> 'phase', 'playing') = 'finished'
           OR COALESCE(v_incoming_assoc ->> 'turnStep', '') = 'finished' THEN
            RAISE EXCEPTION 'Para finalizar la Etapa 2 debes usar complete_straik_stage';
        END IF;
        v_merged_stage := jsonb_set(v_merged_stage, '{association_state}', v_incoming_assoc, TRUE);
    ELSIF p_stage_number = 2 AND jsonb_typeof(v_existing_stage -> 'association_state') = 'object' THEN
        v_merged_stage := jsonb_set(v_merged_stage, '{association_state}', v_existing_stage -> 'association_state', TRUE);
    END IF;

    -- Etapa 3: El impostor (solo jugadas en curso)
    IF p_stage_number = 3 AND jsonb_typeof(p_stage_result -> 'impostor_state') = 'object' THEN
        v_incoming_impostor := p_stage_result -> 'impostor_state';
        IF COALESCE(v_incoming_impostor ->> 'phase', 'playing') = 'finished'
           OR COALESCE(v_incoming_impostor ->> 'turnStep', '') = 'finished' THEN
            RAISE EXCEPTION 'Para finalizar la Etapa 3 debes usar complete_straik_stage';
        END IF;
        v_merged_stage := jsonb_set(v_merged_stage, '{impostor_state}', v_incoming_impostor, TRUE);
    ELSIF p_stage_number = 3 AND jsonb_typeof(v_existing_stage -> 'impostor_state') = 'object' THEN
        v_merged_stage := jsonb_set(v_merged_stage, '{impostor_state}', v_existing_stage -> 'impostor_state', TRUE);
    END IF;

    -- Etapas 4 y 5: Elección compartida
    IF p_stage_number IN (4, 5) THEN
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

    UPDATE public.straik_experiences e
    SET stage_results = jsonb_set(COALESCE(e.stage_results, '{}'::jsonb), ARRAY[v_stage_key], v_merged_stage, TRUE),
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

-- 7. `complete_straik_stage` reparada y endurecida para finales reales ('won' | 'lost')
--    (Para abandono anticipado sin terminar el juego, usar `request_straik_stage_forfeit`)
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
    v_existing_assoc JSONB;
    v_existing_impostor JSONB;
    v_required_rounds INT;
    v_completed_rounds INT;
    v_required_turns INT;
    v_completed_turns INT;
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

    -- Idempotencia segura si otro jugador o una pulsación repetida ya completó la etapa
    IF public.is_straik_stage_completed(v_row.stage_results, p_stage_number) THEN
        RETURN v_row;
    END IF;

    IF v_row.status <> 'active' OR v_row.current_stage <> p_stage_number THEN
        RAISE EXCEPTION 'No puedes completar la Etapa % mientras la etapa activa es %', p_stage_number, v_row.current_stage;
    END IF;

    -- Verificar orden secuencial estricto de etapas anteriores
    IF p_stage_number >= 2 AND NOT public.is_straik_stage_completed(v_row.stage_results, 1::smallint) THEN
        RAISE EXCEPTION 'La Etapa 1 debe completarse antes de la Etapa 2';
    END IF;
    IF p_stage_number >= 3 AND NOT public.is_straik_stage_completed(v_row.stage_results, 2::smallint) THEN
        RAISE EXCEPTION 'La Etapa 2 debe completarse antes de la Etapa 3';
    END IF;

    v_existing_stage := COALESCE(v_row.stage_results -> v_stage_key, '{}'::jsonb);

    -- Verificación específica de final real de partida por etapa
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

        IF p_outcome = 'won' AND (
            p_final_state IS NULL
            OR jsonb_typeof(p_final_state -> 'placements') <> 'array'
            OR jsonb_array_length(p_final_state -> 'placements') < 1
        ) THEN
            RAISE EXCEPTION 'Estado final de victoria inválido para la Etapa 1';
        END IF;

        IF p_outcome = 'lost' AND (
            (
                p_final_state IS NULL
                OR (
                    jsonb_array_length(COALESCE(p_final_state -> 'turnHistory', '[]'::jsonb)) < 1
                    AND jsonb_array_length(COALESCE(v_existing_game -> 'turnHistory', '[]'::jsonb)) < 1
                    AND NULLIF(btrim(COALESCE(p_final_state ->> 'assignedPieceId', v_existing_game ->> 'assignedPieceId', '')), '') IS NULL
                )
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

        UPDATE public.straik_stage_secrets
        SET is_locked = TRUE,
            updated_at = NOW()
        WHERE match_id = p_match_id
          AND stage_number = 3;
    END IF;

    -- Revelar secretos en servidor y descifrarlos para el resumen de la etapa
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
        v_next_stage := jsonb_set(
            v_next_stage,
            '{game_state}',
            p_final_state || jsonb_build_object('phase', 'finished', 'outcome', p_outcome),
            TRUE
        );
    ELSIF p_stage_number = 2 AND p_final_state IS NOT NULL AND jsonb_typeof(p_final_state) = 'object' THEN
        v_next_stage := jsonb_set(
            v_next_stage,
            '{association_state}',
            p_final_state || jsonb_build_object('phase', 'finished', 'turnStep', 'finished', 'outcome', p_outcome),
            TRUE
        );
    ELSIF p_stage_number = 3 AND p_final_state IS NOT NULL AND jsonb_typeof(p_final_state) = 'object' THEN
        v_next_stage := jsonb_set(
            v_next_stage,
            '{impostor_state}',
            p_final_state || jsonb_build_object('phase', 'finished', 'turnStep', 'finished', 'outcome', p_outcome),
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
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

-- 8. NUEVA RPC autoritativa para cierre por abandono consensuado entre los 2 jugadores
--    Ningún participante puede saltarse una etapa unilateralmente; requiere confirmación de ambos.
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

    IF p_stage_number NOT IN (1, 2, 3) THEN
        RAISE EXCEPTION 'El cierre por abandono consensuado solo aplica a las Etapas 1, 2 y 3';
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

    -- Idempotencia total si la etapa ya fue cerrada (por victoria, derrota o abandono previo)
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

    v_existing_stage := COALESCE(v_row.stage_results -> v_stage_key, '{}'::jsonb);

    -- Verificar que ambos jugadores ya han iniciado realmente la etapa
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

    -- Registrar la solicitud del jugador actual (idempotente ante pulsaciones repetidas)
    v_forfeit_by := v_forfeit_by || jsonb_build_object(v_uid::text, TRUE);
    v_both_confirmed :=
        COALESCE((v_forfeit_by ->> v_user1::text)::boolean, FALSE) = TRUE
        AND COALESCE((v_forfeit_by ->> v_user2::text)::boolean, FALSE) = TRUE;

    IF NOT v_both_confirmed THEN
        -- Solo un jugador ha solicitado abandono: guardar estado pendiente para avisar al compañero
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

    -- Ambos jugadores confirmaron el abandono: cerrar etapa de forma atómica e idempotente
    UPDATE public.straik_stage_secrets
    SET is_locked = TRUE,
        is_revealed = TRUE,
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

    IF p_stage_number = 1 AND jsonb_typeof(v_existing_stage -> 'game_state') = 'object' THEN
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
    ELSIF p_stage_number = 2 AND jsonb_typeof(v_existing_stage -> 'association_state') = 'object' THEN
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
    ELSIF p_stage_number = 3 AND jsonb_typeof(v_existing_stage -> 'impostor_state') = 'object' THEN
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
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

-- 9. `resolve_shared_choice_stage` con casts explícitos `::smallint` y `resolution_type`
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
            v_summary := v_stage_label || ' resuelta por selección aleatoria de desempate: como elegisteis opciones distintas en la segunda ronda, el sistema seleccionó «' || v_game_title || '».';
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

-- 10. `advance_straik_stage` con casts explícitos `::smallint` e idempotencia bajo concurrencia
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
    v_row public.straik_experiences;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF p_from_stage < 1 OR p_from_stage > 5 THEN
        RAISE EXCEPTION 'Etapa inválida';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.matches m
        WHERE m.id = p_match_id
          AND (m.user1_id = v_uid OR m.user2_id = v_uid)
          AND NOT EXISTS (
              SELECT 1 FROM public.user_blocks ub
              WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                 OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
          )
    ) THEN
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

    -- Idempotencia segura si ya avanzó previamente (ej. dos sesiones simultáneas o doble clic)
    IF v_row.status = 'completed' OR v_row.current_stage > p_from_stage THEN
        RETURN v_row;
    END IF;

    IF v_row.current_stage <> p_from_stage THEN
        RAISE EXCEPTION 'No puedes avanzar desde la Etapa % cuando la etapa actual es %', p_from_stage, v_row.current_stage;
    END IF;

    IF NOT public.is_straik_stage_completed(v_row.stage_results, p_from_stage) THEN
        RAISE EXCEPTION 'La Etapa % aún no está completada en servidor', p_from_stage;
    END IF;

    IF p_from_stage = 5 THEN
        IF NOT (
            public.is_straik_stage_completed(v_row.stage_results, 1::smallint)
            AND public.is_straik_stage_completed(v_row.stage_results, 2::smallint)
            AND public.is_straik_stage_completed(v_row.stage_results, 3::smallint)
            AND public.is_straik_stage_completed(v_row.stage_results, 4::smallint)
            AND public.is_straik_stage_completed(v_row.stage_results, 5::smallint)
        ) THEN
            RAISE EXCEPTION 'No se puede finalizar la experiencia sin completar las 5 etapas';
        END IF;

        UPDATE public.straik_experiences e
        SET current_stage = 5,
            status = 'completed',
            updated_at = NOW()
        WHERE e.match_id = p_match_id
        RETURNING * INTO v_row;

        RETURN v_row;
    END IF;

    UPDATE public.straik_experiences e
    SET current_stage = (p_from_stage + 1)::smallint,
        status = 'active',
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

-- 11. Permisos explícitos de ejecución en todas las RPCs actualizadas/nuevas
REVOKE ALL ON FUNCTION public.reveal_straik_plan_proposals(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reveal_straik_plan_proposals(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.get_straik_unlocked_profile_rewards(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_straik_unlocked_profile_rewards(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.get_straik_unlocked_contacts(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_straik_unlocked_contacts(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.patch_straik_stage_result(UUID, SMALLINT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.patch_straik_stage_result(UUID, SMALLINT, JSONB) TO authenticated;

REVOKE ALL ON FUNCTION public.complete_straik_stage(UUID, SMALLINT, TEXT, INT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_straik_stage(UUID, SMALLINT, TEXT, INT, TEXT, JSONB) TO authenticated;

REVOKE ALL ON FUNCTION public.request_straik_stage_forfeit(UUID, SMALLINT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_straik_stage_forfeit(UUID, SMALLINT, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.resolve_shared_choice_stage(UUID, SMALLINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_shared_choice_stage(UUID, SMALLINT) TO authenticated;

REVOKE ALL ON FUNCTION public.advance_straik_stage(UUID, SMALLINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.advance_straik_stage(UUID, SMALLINT) TO authenticated;

NOTIFY pgrst, 'reload schema';
