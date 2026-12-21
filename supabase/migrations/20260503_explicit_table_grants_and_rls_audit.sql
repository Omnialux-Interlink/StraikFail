-- ============================================================================
-- STRAIKFAIL - MIGRACIÓN INCREMENTAL: PERMISOS EXPLÍCITOS DE TABLAS, REALTIME
--              Y RESILIENCIA DE ELIMINACIÓN DE CUENTA
-- ============================================================================
-- Fecha: 2026-05-03
-- Propósito:
--   1. Conceder explícitamente los permisos SQL de mínimo privilegio (GRANT/REVOKE)
--      sobre public.user_blocks, public.cities_spain, public.swipes, public.matches,
--      public.profiles, public.straik_experiences y public.straik_plan_proposals.
--      Resuelve el error `permission denied for table user_blocks` (y equivalentes)
--      en instancias de Supabase/PostgreSQL sin default privileges permisivos.
--   2. Configurar `REPLICA IDENTITY FULL` en public.matches para eventos DELETE
--      fiables en Supabase Realtime con RLS activo.
--   3. Hacer resiliente `public.delete_own_account()` frente al trigger
--      `storage.protect_delete` de Supabase Storage moderno.
--   4. Alinear `complete_straik_stage` con los pasos reales `round_summary` (Etapa 2)
--      y `turn_summary` (Etapa 3) emitidos por los motores de juego del cliente.
--
-- Idempotente y no destructiva: segura para ejecutar en proyectos ya desplegados.
-- ============================================================================

-- 1. Acceso al esquema public y permisos explícitos de mínimo privilegio por tabla
GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- cities_spain: solo lectura (las altas validadas ocurren vía upsert_spain_municipality)
REVOKE INSERT, UPDATE, DELETE ON TABLE public.cities_spain FROM anon, authenticated;
GRANT SELECT ON TABLE public.cities_spain TO anon, authenticated;

-- profiles: sin acceso para anon; lectura restringida a columnas públicas para authenticated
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

-- swipes: lectura, alta y actualización propias (sin DELETE directo)
REVOKE ALL ON TABLE public.swipes FROM anon;
REVOKE DELETE ON TABLE public.swipes FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.swipes TO authenticated;

-- matches: lectura y borrado propios (creación exclusiva vía trigger handle_new_swipe)
REVOKE ALL ON TABLE public.matches FROM anon;
REVOKE INSERT, UPDATE ON TABLE public.matches FROM authenticated;
GRANT SELECT, DELETE ON TABLE public.matches TO authenticated;
ALTER TABLE public.matches REPLICA IDENTITY FULL;

-- user_blocks: requerido tanto por consultas directas como por subconsultas RLS
REVOKE ALL ON TABLE public.user_blocks FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_blocks TO authenticated;

-- straik_experiences: solo lectura para participantes; mutaciones exclusivas vía RPCs
REVOKE ALL ON TABLE public.straik_experiences FROM anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.straik_experiences FROM anon, authenticated;
GRANT SELECT ON TABLE public.straik_experiences TO authenticated;

-- straik_stage_secrets: acceso directo completamente revocado (solo RPCs cifradas)
REVOKE ALL ON TABLE public.straik_stage_secrets FROM anon, authenticated;

-- straik_plan_proposals: gestión del plan propio por Straik filtrada por RLS
REVOKE ALL ON TABLE public.straik_plan_proposals FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.straik_plan_proposals TO authenticated;

-- 2. Resiliencia en delete_own_account frente a storage.protect_delete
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

    -- Limpieza best-effort en storage.objects para entornos sin storage.protect_delete.
    -- El cliente también elimina los objetos mediante la Storage API antes de invocar esta RPC.
    BEGIN
        DELETE FROM storage.objects
        WHERE bucket_id = 'profile-media'
          AND (storage.foldername(name))[1] = v_uid::text;
    EXCEPTION
        WHEN OTHERS THEN
            NULL;
    END;

    DELETE FROM auth.users
    WHERE id = v_uid;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_own_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_own_account() TO authenticated;

-- 3. Alineación de complete_straik_stage con turnStep 'round_summary' (Etapa 2) y 'turn_summary' (Etapa 3)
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
SET search_path = public, private_security, extensions, pg_catalog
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
    v_locked_count INT;
    v_secret_count INT;
    v_revealed_secrets JSONB;
    v_merged_stage JSONB;
    v_completed_at TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF p_stage_number NOT IN (1, 2, 3) THEN
        RAISE EXCEPTION 'complete_straik_stage solo aplica a las etapas 1, 2 o 3';
    END IF;

    IF p_outcome NOT IN ('won', 'failed', 'completed') THEN
        RAISE EXCEPTION 'Resultado de etapa inválido: %', p_outcome;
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
        RAISE EXCEPTION 'Sin acceso a este Straik';
    END IF;

    SELECT *
    INTO v_row
    FROM public.straik_experiences e
    WHERE e.match_id = p_match_id
    FOR UPDATE;

    IF v_row.match_id IS NULL THEN
        RAISE EXCEPTION 'La experiencia del Straik no está inicializada';
    END IF;

    IF v_row.current_stage <> p_stage_number THEN
        RAISE EXCEPTION 'Solo se puede completar la etapa actualmente activa (%)', v_row.current_stage;
    END IF;

    IF public.is_straik_stage_completed(v_row.stage_results, p_stage_number) THEN
        RETURN v_row;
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

        IF p_outcome = 'won' AND (
            p_final_state IS NULL
            OR jsonb_typeof(p_final_state -> 'placements') <> 'array'
            OR jsonb_array_length(p_final_state -> 'placements') < 1
        ) THEN
            RAISE EXCEPTION 'Estado final de victoria inválido para la Etapa 1';
        END IF;
    ELSIF p_stage_number = 2 THEN
        SELECT COUNT(*)
        INTO v_secret_count
        FROM public.straik_stage_secrets s
        WHERE s.match_id = p_match_id
          AND s.stage_number = 2
          AND s.user_id IN (v_user1, v_user2);

        v_existing_assoc := COALESCE(v_existing_stage -> 'association_state', '{}'::jsonb);

        IF v_secret_count < 2 OR (
            jsonb_array_length(COALESCE(v_existing_assoc -> 'completedRounds', '[]'::jsonb)) < 1
            AND NOT (
                COALESCE(v_existing_assoc ->> 'turnStep', '') IN ('guess_photo', 'confirm_reveal', 'round_summary', 'round_result')
                AND NULLIF(btrim(COALESCE(v_existing_assoc ->> 'publishedClueWord', '')), '') IS NOT NULL
            )
        ) THEN
            RAISE EXCEPTION 'Ambos participantes deben haber jugado al menos una pista/ronda en la Etapa 2 antes de cerrarla';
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

        IF v_secret_count < 2 OR (
            jsonb_array_length(COALESCE(v_existing_impostor -> 'completedTurns', '[]'::jsonb)) < 1
            AND NOT (
                COALESCE(v_existing_impostor ->> 'turnStep', '') IN ('guess_character', 'confirm_reveal', 'turn_summary', 'turn_result')
                AND jsonb_typeof(v_existing_impostor -> 'publishedWords') = 'array'
                AND jsonb_array_length(v_existing_impostor -> 'publishedWords') = 2
            )
        ) THEN
            RAISE EXCEPTION 'Ambos participantes deben haber interactuado en al menos un turno de la Etapa 3 antes de cerrarla';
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
      AND s.stage_number = p_stage_number;

    v_merged_stage := v_existing_stage || jsonb_build_object(
        'outcome', p_outcome,
        'score', COALESCE(p_score, 0),
        'summary', COALESCE(p_summary, ''),
        'completed_at', v_completed_at,
        'revealed_secrets', v_revealed_secrets
    );

    IF p_final_state IS NOT NULL AND jsonb_typeof(p_final_state) = 'object' THEN
        IF p_stage_number = 1 THEN
            v_merged_stage := jsonb_set(v_merged_stage, '{game_state}', p_final_state, true);
        ELSIF p_stage_number = 2 THEN
            v_merged_stage := jsonb_set(v_merged_stage, '{association_state}', p_final_state, true);
        ELSIF p_stage_number = 3 THEN
            v_merged_stage := jsonb_set(v_merged_stage, '{impostor_state}', p_final_state, true);
        END IF;
    END IF;

    UPDATE public.straik_experiences e
    SET stage_results = jsonb_set(
            COALESCE(e.stage_results, '{}'::jsonb),
            ARRAY[v_stage_key],
            v_merged_stage,
            true
        ),
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_straik_stage(UUID, SMALLINT, TEXT, INT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_straik_stage(UUID, SMALLINT, TEXT, INT, TEXT, JSONB) TO authenticated;
