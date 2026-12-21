-- ============================================================================
-- STRAIKFAIL - SCRIPT EJECUTABLE DE VERIFICACIÓN DE SEGURIDAD SQL (EN VIVO)
-- ============================================================================
-- Uso:
--   - Ejecutar manualmente en el SQL Editor de Supabase o mediante `psql`.
--   - Se ejecuta íntegramente dentro de `BEGIN; ... ROLLBACK;` para NO dejar
--     ningún usuario, match ni fila residual en la base de datos.
--   - Lanza `RAISE EXCEPTION` ante cualquier regresión en RLS, permisos de
--     columna, cifrado AES-256 en reposo o RPCs autoritativas.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_raw_u1 UUID := gen_random_uuid();
    v_raw_u2 UUID := gen_random_uuid();
    v_user_a UUID;
    v_user_b UUID;
    v_user_c UUID := gen_random_uuid();
    v_match_id UUID := gen_random_uuid();
    v_unmatch_test_id UUID := gen_random_uuid();
    v_exp public.straik_experiences;
    v_blocked BOOLEAN;
    v_secret_plain JSONB;
    v_secret_enc BYTEA;
    v_secret_found BOOLEAN;
    v_leaked_count INTEGER;
    v_updated_rows INTEGER;
    v_saved_contacts JSONB;
    v_remaining_matches INTEGER;
    v_remaining_swipes INTEGER;
    v_profile_trigger_count INTEGER;
BEGIN
    -- Ordenar UUIDs para respetar chk_ordered_match_users (user1_id < user2_id)
    IF v_raw_u1 < v_raw_u2 THEN
        v_user_a := v_raw_u1;
        v_user_b := v_raw_u2;
    ELSE
        v_user_a := v_raw_u2;
        v_user_b := v_raw_u1;
    END IF;

    -- ------------------------------------------------------------------------
    -- Preparación: dos usuarios sintéticos en auth.users + match + experiencia
    -- ------------------------------------------------------------------------
    INSERT INTO auth.users (
        instance_id,
        id,
        aud,
        role,
        email,
        encrypted_password,
        email_confirmed_at,
        raw_app_meta_data,
        raw_user_meta_data,
        created_at,
        updated_at
    )
    VALUES
        (
            '00000000-0000-0000-0000-000000000000',
            v_user_a,
            'authenticated',
            'authenticated',
            'verify-a-' || replace(v_user_a::text, '-', '') || '@straikfail.invalid',
            md5(gen_random_uuid()::text),
            NOW(),
            '{"provider":"email","providers":["email"]}'::jsonb,
            '{"full_name":"Usuario Verificacion A"}'::jsonb,
            NOW(),
            NOW()
        ),
        (
            '00000000-0000-0000-0000-000000000000',
            v_user_b,
            'authenticated',
            'authenticated',
            'verify-b-' || replace(v_user_b::text, '-', '') || '@straikfail.invalid',
            md5(gen_random_uuid()::text),
            NOW(),
            '{"provider":"email","providers":["email"]}'::jsonb,
            '{"full_name":"Usuario Verificacion B"}'::jsonb,
            NOW(),
            NOW()
        );

    -- Poblar un dato privado sensible en public.profiles para validar el bloqueo de columna
    UPDATE public.profiles
    SET external_contacts = '{"instagram":"@solo_tras_etapa_5"}'::jsonb
    WHERE id IN (v_user_a, v_user_b);

    -- Crear el match entre Usuario A y Usuario B
    INSERT INTO public.matches (id, user1_id, user2_id)
    VALUES (v_match_id, v_user_a, v_user_b);

    -- Simular sesión autenticada como Usuario A e inicializar la experiencia vía RPC
    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );
    SET LOCAL ROLE authenticated;

    SELECT *
    INTO v_exp
    FROM public.init_straik_experience(v_match_id, 'SF-VERIFY-SECURITY', '{}'::jsonb);

    IF v_exp.match_id IS NULL OR v_exp.current_stage <> 1 OR v_exp.status <> 'active' THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [SETUP]: init_straik_experience no creó la experiencia activa en Etapa 1.';
    END IF;

    -- ------------------------------------------------------------------------
    -- 0. Permisos positivos de mínimo privilegio (evita `permission denied for table user_blocks`)
    -- ------------------------------------------------------------------------
    PERFORM COUNT(*) FROM public.user_blocks;
    PERFORM COUNT(*) FROM public.cities_spain;
    PERFORM COUNT(*) FROM public.swipes;
    PERFORM COUNT(*) FROM public.matches;
    PERFORM COUNT(*) FROM public.straik_experiences;
    PERFORM COUNT(*) FROM public.straik_plan_proposals;
    PERFORM id, full_name FROM public.profiles WHERE id = v_user_a;

    UPDATE public.profiles
    SET bio = 'Verificacion RLS'
    WHERE id = v_user_a;

    -- Verificar aislamiento RLS: Usuario A NO puede modificar el perfil de Usuario B
    UPDATE public.profiles
    SET bio = 'Intento no autorizado'
    WHERE id = v_user_b;
    GET DIAGNOSTICS v_updated_rows = ROW_COUNT;
    IF v_updated_rows <> 0 THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [0]: authenticated pudo actualizar el perfil de otro usuario.';
    END IF;

    -- Verificar guardado completo del perfil propio mediante RPC upsert_own_profile
    -- (incluyendo las 6 columnas privadas protegidas contra SELECT directo)
    PERFORM public.upsert_own_profile(
        'Usuario Verificacion A Actualizado',
        'Bio actualizada mediante RPC',
        'Intermedio'::public.skill_level,
        NULL,
        ARRAY['Guitarra']::public.instrument_type[],
        ARRAY['Rock']::public.genre_type[],
        '[]'::jsonb,
        'https://cdn.straikfail.invalid/fav.jpg',
        'https://cdn.straikfail.invalid/proud.jpg',
        'Mi concierto favorito',
        '{"category":"Música","title":"Kind of Blue"}'::jsonb,
        '{"instagram":"@verificado_rpc"}'::jsonb,
        '[]'::jsonb,
        '[]'::jsonb
    );

    SELECT p.external_contacts
    INTO v_saved_contacts
    FROM public.get_own_private_profile_data() p;

    IF COALESCE(v_saved_contacts ->> 'instagram', '') <> '@verificado_rpc' THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [0]: upsert_own_profile no persistió external_contacts correctamente.';
    END IF;

    -- Verificar que el UPSERT directo sobre columnas privadas sigue bloqueado por permisos de columna
    v_blocked := FALSE;
    BEGIN
        EXECUTE $q$
            INSERT INTO public.profiles (id, full_name, external_contacts)
            VALUES ($1, 'Directo', '{"instagram":"@directo"}'::jsonb)
            ON CONFLICT (id) DO UPDATE SET external_contacts = EXCLUDED.external_contacts
        $q$
        USING v_user_a;
    EXCEPTION
        WHEN insufficient_privilege THEN
            v_blocked := TRUE;
    END;
    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [0]: authenticated pudo ejecutar UPSERT directo leyendo EXCLUDED.external_contacts.';
    END IF;

    -- Verificar que authenticated NO puede insertar matches directamente
    v_blocked := FALSE;
    BEGIN
        EXECUTE 'INSERT INTO public.matches (user1_id, user2_id) VALUES ($1, $2)'
        USING v_user_a, v_user_b;
    EXCEPTION
        WHEN insufficient_privilege THEN
            v_blocked := TRUE;
    END;
    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [0]: authenticated pudo insertar directamente en public.matches.';
    END IF;

    -- ------------------------------------------------------------------------
    -- 1. Permisos de columna en public.profiles (external_contacts bloqueado)
    -- ------------------------------------------------------------------------
    v_blocked := FALSE;
    BEGIN
        EXECUTE 'SELECT external_contacts FROM public.profiles LIMIT 1';
    EXCEPTION
        WHEN insufficient_privilege THEN
            v_blocked := TRUE;
    END;

    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [1]: authenticated pudo ejecutar SELECT external_contacts FROM public.profiles.';
    END IF;

    -- ------------------------------------------------------------------------
    -- 2. Autoridad en public.straik_experiences (UPDATE directo bloqueado)
    -- ------------------------------------------------------------------------
    v_blocked := FALSE;
    BEGIN
        EXECUTE 'UPDATE public.straik_experiences SET current_stage = 5 WHERE match_id = $1'
        USING v_match_id;
    EXCEPTION
        WHEN insufficient_privilege THEN
            v_blocked := TRUE;
    END;

    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [2]: authenticated pudo ejecutar UPDATE directo en public.straik_experiences.';
    END IF;

    -- ------------------------------------------------------------------------
    -- 3. Aislamiento de public.straik_stage_secrets (SELECT directo bloqueado)
    -- ------------------------------------------------------------------------
    v_blocked := FALSE;
    BEGIN
        EXECUTE 'SELECT * FROM public.straik_stage_secrets LIMIT 1';
    EXCEPTION
        WHEN insufficient_privilege THEN
            v_blocked := TRUE;
    END;

    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [3]: authenticated pudo ejecutar SELECT directo sobre public.straik_stage_secrets.';
    END IF;

    -- ------------------------------------------------------------------------
    -- 4. Cifrado en reposo real tras save_straik_stage_secret como Usuario A
    -- ------------------------------------------------------------------------
    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        1::smallint,
        '{"kind":"stage1","pieceNames":{"p1":"ALMA","p2":"FARO","p3":"LUNA"}}'::jsonb,
        TRUE
    );

    -- Inspeccionar la tabla física como rol privilegiado (RESET ROLE)
    RESET ROLE;

    SELECT
        TRUE,
        s.secret_payload,
        s.encrypted_payload
    INTO
        v_secret_found,
        v_secret_plain,
        v_secret_enc
    FROM public.straik_stage_secrets s
    WHERE s.match_id = v_match_id
      AND s.stage_number = 1
      AND s.user_id = v_user_a;

    IF NOT COALESCE(v_secret_found, FALSE) THEN
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [4]: No se encontró la fila guardada por save_straik_stage_secret.';
    END IF;

    IF v_secret_plain IS NOT NULL OR v_secret_enc IS NULL THEN
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [4]: El secreto no está cifrado en reposo (secret_payload IS %, encrypted_payload IS %).',
            CASE WHEN v_secret_plain IS NULL THEN 'NULL' ELSE 'NOT NULL' END,
            CASE WHEN v_secret_enc IS NULL THEN 'NULL' ELSE 'NOT NULL' END;
    END IF;

    -- 4b. Idempotencia atómica de save_straik_stage_secret como Usuario A:
    --     re-enviar el mismo payload bloqueado NO debe lanzar error y mantiene sincronizados
    --     submitted_by y game_state.namedBy; enviar un payload distinto SÍ debe rechazarse.
    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );
    SET LOCAL ROLE authenticated;

    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        1::smallint,
        '{"kind":"stage1","pieceNames":{"p1":"ALMA","p2":"FARO","p3":"LUNA"}}'::jsonb,
        TRUE
    );

    SELECT *
    INTO v_exp
    FROM public.straik_experiences e
    WHERE e.match_id = v_match_id;

    IF COALESCE((v_exp.stage_results -> '1' -> 'submitted_by' ->> v_user_a::text)::boolean, FALSE) <> TRUE
       OR COALESCE((v_exp.stage_results -> '1' -> 'game_state' -> 'namedBy' ->> v_user_a::text)::boolean, FALSE) <> TRUE THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [4b]: save_straik_stage_secret no sincronizó atómicamente submitted_by/namedBy para Usuario A.';
    END IF;

    v_blocked := FALSE;
    BEGIN
        PERFORM *
        FROM public.save_straik_stage_secret(
            v_match_id,
            1::smallint,
            '{"kind":"stage1","pieceNames":{"p1":"OTRA","p2":"PALABRA","p3":"AQUI"}}'::jsonb,
            TRUE
        );
    EXCEPTION
        WHEN raise_exception THEN
            v_blocked := TRUE;
    END;

    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [4b]: save_straik_stage_secret permitió sobrescribir un secreto bloqueado con un payload distinto.';
    END IF;

    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- 5. No filtración antes de revelar (Usuario B llama reveal_straik_stage)
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claim.sub', v_user_b::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text,
        true
    );
    SET LOCAL ROLE authenticated;

    SELECT COUNT(*)
    INTO v_leaked_count
    FROM public.reveal_straik_stage(v_match_id, 1::smallint) r
    WHERE r.user_id = v_user_a;

    IF v_leaked_count <> 0 THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [5]: reveal_straik_stage devolvió el secreto de Usuario A a Usuario B antes de completar la Etapa 1.';
    END IF;

    -- ------------------------------------------------------------------------
    -- 6. Bloqueo de salto de etapas (advance_straik_stage antes de completar)
    -- ------------------------------------------------------------------------
    v_blocked := FALSE;
    BEGIN
        PERFORM public.advance_straik_stage(v_match_id, 1::smallint);
    EXCEPTION
        WHEN raise_exception THEN
            v_blocked := TRUE;
    END;

    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [6]: advance_straik_stage permitió avanzar la Etapa 1 sin estar completada.';
    END IF;

    -- ------------------------------------------------------------------------
    -- 6b. Rechazo de cierre por abandono prematuro en Etapa 1 (solo Usuario A
    --     ha bloqueado sus palabras y el tablero aún sigue en phase = 'naming')
    -- ------------------------------------------------------------------------
    v_blocked := FALSE;
    BEGIN
        PERFORM *
        FROM public.request_straik_stage_forfeit(v_match_id, 1::smallint, FALSE);
    EXCEPTION
        WHEN raise_exception THEN
            IF SQLERRM ILIKE '%bloquear sus palabras privadas%' THEN
                v_blocked := TRUE;
            ELSE
                RESET ROLE;
                RAISE EXCEPTION 'FALLO [6b]: Excepción inesperada en request_straik_stage_forfeit con Etapa 1 incompleta: %', SQLERRM;
            END IF;
    END;

    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [6b]: request_straik_stage_forfeit permitió proponer cierre por abandono antes de que ambos participantes bloquearan sus palabras e iniciaran el tablero.';
    END IF;

    -- ------------------------------------------------------------------------
    -- 7. Verificación de `is_straik_stage_completed(jsonb, integer/smallint)`,
    --    cierre por abandono consensuado entre 2 jugadores y avance idempotente
    -- ------------------------------------------------------------------------
    -- Usuario B bloquea también sus palabras de Etapa 1: save_straik_stage_secret debe pasar atómicamente a phase = 'playing'
    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        1::smallint,
        '{"kind":"stage1","pieceNames":{"p1":"SOL","p2":"MAR","p3":"LUZ"}}'::jsonb,
        TRUE
    );

    SELECT *
    INTO v_exp
    FROM public.straik_experiences e
    WHERE e.match_id = v_match_id;

    IF COALESCE(v_exp.stage_results -> '1' -> 'game_state' ->> 'phase', '') <> 'playing' THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [7]: save_straik_stage_secret no cambió atómicamente game_state.phase a playing al bloquear ambos secretos.';
    END IF;

    -- Configurar un tablero objetivo de 3 celdas en Etapa 1 para validar rechazo de victoria falsa en complete_straik_stage
    SELECT *
    INTO v_exp
    FROM public.patch_straik_stage_result(
        v_match_id,
        1::smallint,
        jsonb_build_object(
            'submitted_by', jsonb_build_object(v_user_b::text, TRUE),
            'game_state', jsonb_build_object(
                'phase', 'playing',
                'namedBy', jsonb_build_object(v_user_a::text, TRUE, v_user_b::text, TRUE),
                'board', jsonb_build_object(
                    'rows', 6,
                    'cols', 6,
                    'targetCells', '[[0,0],[0,1],[0,2]]'::jsonb
                )
            )
        )
    );

    -- Rechazo 1a: victoria con menos celdas que targetCells
    v_blocked := FALSE;
    BEGIN
        PERFORM public.complete_straik_stage(
            v_match_id,
            1::smallint,
            'won',
            250,
            'Intento incompleto',
            '{"placements":[{"cells":[[0,0],[0,1]]}]}'::jsonb
        );
    EXCEPTION
        WHEN raise_exception THEN
            IF SQLERRM ILIKE '%targetCells%' THEN
                v_blocked := TRUE;
            ELSE
                RESET ROLE;
                RAISE EXCEPTION 'FALLO [7]: Excepción inesperada en complete_straik_stage (rechazo 1a): %', SQLERRM;
            END IF;
    END;
    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [7]: complete_straik_stage aceptó victoria en Etapa 1 sin cubrir todas las targetCells.';
    END IF;

    -- Rechazo 1b: victoria con una celda fuera de targetCells
    v_blocked := FALSE;
    BEGIN
        PERFORM public.complete_straik_stage(
            v_match_id,
            1::smallint,
            'won',
            250,
            'Celda fuera de tablero',
            '{"placements":[{"cells":[[0,0],[0,1],[5,5]]}]}'::jsonb
        );
    EXCEPTION
        WHEN raise_exception THEN
            IF SQLERRM ILIKE '%targetCells%' THEN
                v_blocked := TRUE;
            ELSE
                RESET ROLE;
                RAISE EXCEPTION 'FALLO [7]: Excepción inesperada en complete_straik_stage (rechazo 1b): %', SQLERRM;
            END IF;
    END;
    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [7]: complete_straik_stage aceptó victoria en Etapa 1 con celdas fuera de targetCells.';
    END IF;

    -- Cambiar sesión a Usuario A para probar solicitud de abandono (con ambos pieceNames bloqueados y phase = 'playing')
    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );

    -- Usuario A solicita abandono 2 veces seguidas: NO debe cerrar la etapa unilateralmente
    SELECT *
    INTO v_exp
    FROM public.request_straik_stage_forfeit(v_match_id, 1::smallint, FALSE);

    SELECT *
    INTO v_exp
    FROM public.request_straik_stage_forfeit(v_match_id, 1::smallint, FALSE);

    IF public.is_straik_stage_completed(v_exp.stage_results, 1)
       OR public.is_straik_stage_completed(v_exp.stage_results, 1::smallint)
       OR COALESCE((v_exp.stage_results -> '1' -> 'forfeit_requested_by' ->> v_user_a::text)::boolean, FALSE) <> TRUE THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [7]: Un único jugador pudo cerrar la Etapa 1 por abandono sin confirmación del compañero o no quedó registrada su solicitud.';
    END IF;

    -- Usuario B confirma el abandono: ahora sí se cierra con outcome = 'abandoned'
    PERFORM set_config('request.jwt.claim.sub', v_user_b::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text,
        true
    );

    SELECT *
    INTO v_exp
    FROM public.request_straik_stage_forfeit(v_match_id, 1::smallint, FALSE);

    IF NOT public.is_straik_stage_completed(v_exp.stage_results, 1)
       OR NOT public.is_straik_stage_completed(v_exp.stage_results, 1::smallint)
       OR COALESCE(v_exp.stage_results -> '1' ->> 'outcome', '') <> 'abandoned'
       OR COALESCE(v_exp.stage_results -> '1' ->> 'resolution_type', '') <> 'abandoned' THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [7]: request_straik_stage_forfeit no cerró correctamente la Etapa 1 tras confirmación mutua.';
    END IF;

    -- Verificar que get_straik_unlocked_profile_rewards funciona sin error de firma integer/smallint
    PERFORM *
    FROM public.get_straik_unlocked_profile_rewards(v_match_id);

    -- Verificar avance secuencial + idempotencia ante llamadas repetidas/concurrentes
    SELECT *
    INTO v_exp
    FROM public.advance_straik_stage(v_match_id, 1::smallint);

    SELECT *
    INTO v_exp
    FROM public.advance_straik_stage(v_match_id, 1::smallint);

    IF v_exp.current_stage <> 2 THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [7]: advance_straik_stage no fue idempotente o no avanzó exactamente a la Etapa 2 (obtenido: %).', v_exp.current_stage;
    END IF;

    -- ------------------------------------------------------------------------
    -- 8. Resolución asíncrona en servidor de Etapa 2 (`resolve_association_round`)
    --    invocada por el adivinador sin intervención del emisor + rechazo de victoria falsa
    -- ------------------------------------------------------------------------
    -- Usuario A (emisor en Ronda 1) guarda su secreto cifrado de Etapa 2
    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );

    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        2::smallint,
        jsonb_build_object(
            'kind', 'stage2',
            'playerState', jsonb_build_object(
                'assignedTargetsByRound', jsonb_build_object(
                    '1', jsonb_build_object('targetPhotoId', 'hist-001', 'nonce', 'n1')
                )
            )
        ),
        FALSE
    );

    -- Usuario B (adivinador en Ronda 1, emisor en Ronda 2) guarda su secreto cifrado de Etapa 2
    PERFORM set_config('request.jwt.claim.sub', v_user_b::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text,
        true
    );

    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        2::smallint,
        jsonb_build_object(
            'kind', 'stage2',
            'playerState', jsonb_build_object(
                'assignedTargetsByRound', jsonb_build_object(
                    '2', jsonb_build_object('targetPhotoId', 'hist-002', 'nonce', 'n2')
                )
            )
        ),
        FALSE
    );

    -- Usuario B registra su adivinanza en confirm_reveal y resuelve la Ronda 1 SIN intervención de Usuario A
    PERFORM public.patch_straik_stage_result(
        v_match_id,
        2::smallint,
        jsonb_build_object(
            'association_state', jsonb_build_object(
                'version', 1,
                'seed', v_exp.seed,
                'totalRounds', 2,
                'roundNumber', 1,
                'visiblePhotoIds', '["hist-001","hist-002","hist-003","hist-004","hist-005","hist-006"]'::jsonb,
                'deckPhotoIds', '["hist-007","hist-008"]'::jsonb,
                'nextDeckCursor', 0,
                'clueGiverId', v_user_a::text,
                'guesserId', v_user_b::text,
                'turnStep', 'confirm_reveal',
                'publishedClueWord', 'FARO',
                'guessedPhotoId', 'hist-001',
                'completedRounds', '[]'::jsonb,
                'hitsCount', 0,
                'outcome', 'pending'
            )
        )
    );

    SELECT *
    INTO v_exp
    FROM public.resolve_association_round(v_match_id);

    IF COALESCE(v_exp.stage_results -> '2' -> 'association_state' ->> 'turnStep', '') <> 'round_summary'
       OR COALESCE((v_exp.stage_results -> '2' -> 'association_state' ->> 'hitsCount')::int, -1) <> 1
       OR COALESCE(v_exp.stage_results -> '2' -> 'association_state' -> 'visiblePhotoIds' ->> 0, '') <> 'hist-007'
       OR COALESCE((v_exp.stage_results -> '2' -> 'association_state' -> 'completedRounds' -> 0 ->> 'isHit')::boolean, FALSE) <> TRUE THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [8]: resolve_association_round no resolvió correctamente la Ronda 1 invocada por el adivinador.';
    END IF;

    -- Rechazo de victoria falsa en Etapa 2 con complete_straik_stage cuando hay < 3 aciertos reales
    v_blocked := FALSE;
    BEGIN
        PERFORM public.complete_straik_stage(
            v_match_id,
            2::smallint,
            'won',
            400,
            'Victoria falsa Etapa 2',
            jsonb_build_object(
                'totalRounds', 2,
                'turnStep', 'round_summary',
                'completedRounds', '[{"roundNumber":1,"isHit":true},{"roundNumber":2,"isHit":true}]'::jsonb
            )
        );
    EXCEPTION
        WHEN raise_exception THEN
            IF SQLERRM ILIKE '%3 aciertos reales%' THEN
                v_blocked := TRUE;
            ELSE
                RESET ROLE;
                RAISE EXCEPTION 'FALLO [8]: Excepción inesperada en complete_straik_stage (Etapa 2): %', SQLERRM;
            END IF;
    END;
    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [8]: complete_straik_stage aceptó victoria en Etapa 2 con menos de 3 aciertos reales.';
    END IF;

    -- Ronda 2 (última): Usuario A es adivinador y resuelve la ronda final SIN intervención de Usuario B
    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );

    PERFORM public.patch_straik_stage_result(
        v_match_id,
        2::smallint,
        jsonb_build_object(
            'association_state', (v_exp.stage_results -> '2' -> 'association_state') || jsonb_build_object(
                'roundNumber', 2,
                'clueGiverId', v_user_b::text,
                'guesserId', v_user_a::text,
                'turnStep', 'confirm_reveal',
                'publishedClueWord', 'ORBITA',
                'guessedPhotoId', 'hist-002'
            )
        )
    );

    SELECT *
    INTO v_exp
    FROM public.resolve_association_round(v_match_id);

    IF NOT public.is_straik_stage_completed(v_exp.stage_results, 2::smallint)
       OR COALESCE(v_exp.stage_results -> '2' ->> 'outcome', '') <> 'lost'
       OR COALESCE((v_exp.stage_results -> '2' ->> 'revealed')::boolean, FALSE) <> TRUE
       OR COALESCE(v_exp.stage_results -> '2' -> 'revealed_secrets', '{}'::jsonb) = '{}'::jsonb THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [8]: resolve_association_round no cerró automáticamente la Etapa 2 en la última ronda.';
    END IF;

    SELECT *
    INTO v_exp
    FROM public.advance_straik_stage(v_match_id, 2::smallint);

    IF v_exp.current_stage <> 3 THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [8]: No se pudo avanzar a Etapa 3 tras resolver Etapa 2 en servidor.';
    END IF;

    -- ------------------------------------------------------------------------
    -- 9. Resolución asíncrona en servidor de Etapa 3 (`resolve_impostor_turn`)
    --    invocada por el adivinador sin intervención del emisor + rechazo de victoria falsa
    -- ------------------------------------------------------------------------
    -- Usuario A (emisor Turno 1) guarda su secreto cifrado de Etapa 3
    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        3::smallint,
        jsonb_build_object(
            'kind', 'stage3',
            'playerState', jsonb_build_object(
                'turns', jsonb_build_object(
                    '1', jsonb_build_object('secretCharacterId', 'char-einstein', 'nonce', 't1')
                )
            )
        ),
        FALSE
    );

    -- Usuario B (adivinador Turno 1, emisor Turno 2) guarda su secreto cifrado de Etapa 3
    PERFORM set_config('request.jwt.claim.sub', v_user_b::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text,
        true
    );

    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        3::smallint,
        jsonb_build_object(
            'kind', 'stage3',
            'playerState', jsonb_build_object(
                'turns', jsonb_build_object(
                    '2', jsonb_build_object('secretCharacterId', 'char-curie', 'nonce', 't2')
                )
            )
        ),
        FALSE
    );

    -- Usuario B acusa un personaje erróneo en Turno 1 y resuelve el turno SIN intervención de Usuario A
    PERFORM public.patch_straik_stage_result(
        v_match_id,
        3::smallint,
        jsonb_build_object(
            'impostor_state', jsonb_build_object(
                'version', 1,
                'seed', v_exp.seed,
                'totalTurns', 2,
                'turnNumber', 1,
                'visibleCharacterIds', '["char-einstein","char-curie","char-frida"]'::jsonb,
                'clueGiverId', v_user_a::text,
                'guesserId', v_user_b::text,
                'turnStep', 'confirm_reveal',
                'publishedWords', '["LUZ","TIEMPO"]'::jsonb,
                'guessedCharacterId', 'char-frida',
                'completedTurns', '[]'::jsonb,
                'hitsCount', 0,
                'outcome', 'pending'
            )
        )
    );

    SELECT *
    INTO v_exp
    FROM public.resolve_impostor_turn(v_match_id);

    IF COALESCE(v_exp.stage_results -> '3' -> 'impostor_state' ->> 'turnStep', '') <> 'turn_summary'
       OR COALESCE((v_exp.stage_results -> '3' -> 'impostor_state' ->> 'hitsCount')::int, -1) <> 0
       OR COALESCE(v_exp.stage_results -> '3' -> 'impostor_state' -> 'completedTurns' -> 0 ->> 'secretCharacterId', '') <> 'char-einstein' THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9]: resolve_impostor_turn no resolvió correctamente el Turno 1 invocado por el adivinador.';
    END IF;

    -- Rechazo de victoria falsa en Etapa 3 con complete_straik_stage cuando hay 0 aciertos reales
    v_blocked := FALSE;
    BEGIN
        PERFORM public.complete_straik_stage(
            v_match_id,
            3::smallint,
            'won',
            300,
            'Victoria falsa Etapa 3',
            jsonb_build_object(
                'totalTurns', 2,
                'turnStep', 'turn_summary',
                'completedTurns', '[{"turnNumber":1,"isHit":false},{"turnNumber":2,"isHit":false}]'::jsonb
            )
        );
    EXCEPTION
        WHEN raise_exception THEN
            IF SQLERRM ILIKE '%1 acierto real%' THEN
                v_blocked := TRUE;
            ELSE
                RESET ROLE;
                RAISE EXCEPTION 'FALLO [9]: Excepción inesperada en complete_straik_stage (Etapa 3): %', SQLERRM;
            END IF;
    END;
    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [9]: complete_straik_stage aceptó victoria en Etapa 3 con 0 aciertos reales.';
    END IF;

    -- Turno 2 (último): Usuario A acierta char-curie y cierra Etapa 3 SIN intervención de Usuario B
    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );

    PERFORM public.patch_straik_stage_result(
        v_match_id,
        3::smallint,
        jsonb_build_object(
            'impostor_state', (v_exp.stage_results -> '3' -> 'impostor_state') || jsonb_build_object(
                'turnNumber', 2,
                'clueGiverId', v_user_b::text,
                'guesserId', v_user_a::text,
                'turnStep', 'confirm_reveal',
                'publishedWords', '["RADIO","POLONIO"]'::jsonb,
                'guessedCharacterId', 'char-curie'
            )
        )
    );

    SELECT *
    INTO v_exp
    FROM public.resolve_impostor_turn(v_match_id);

    IF NOT public.is_straik_stage_completed(v_exp.stage_results, 3::smallint)
       OR COALESCE(v_exp.stage_results -> '3' ->> 'outcome', '') <> 'won'
       OR COALESCE((v_exp.stage_results -> '3' ->> 'revealed')::boolean, FALSE) <> TRUE
       OR COALESCE(v_exp.stage_results -> '3' -> 'revealed_secrets', '{}'::jsonb) = '{}'::jsonb THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9]: resolve_impostor_turn no cerró automáticamente la Etapa 3 con victoria tras el acierto en Turno 2.';
    END IF;

    -- Verificar limpieza legacy y eliminación de RPCs redundantes
    IF public.profile_matches_discipline_criterion(
        '[]'::jsonb,
        ARRAY['Otro']::public.instrument_type[],
        'Intermedio'::public.skill_level,
        '{"id":"musica-saxofon"}'::jsonb
    ) THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9]: profile_matches_discipline_criterion todavía empareja el instrumento legacy Otro con musica-saxofon.';
    END IF;

    IF NOT public.profile_matches_discipline_criterion(
        '[]'::jsonb,
        ARRAY['Otro']::public.instrument_type[],
        'Intermedio'::public.skill_level,
        '{"id":"musica-otros"}'::jsonb
    ) THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9]: profile_matches_discipline_criterion dejó de emparejar el instrumento legacy Otro con musica-otros.';
    END IF;

    IF to_regprocedure('public.get_own_external_contacts()') IS NOT NULL
       OR to_regprocedure('public.get_straik_unlocked_contacts(uuid)') IS NOT NULL THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9]: Las RPCs redundantes get_own_external_contacts / get_straik_unlocked_contacts siguen existiendo.';
    END IF;

    -- ------------------------------------------------------------------------
    -- 9b. Verificación de `resolve_shared_choice_stage` en Etapas 4 y 5:
    --     - Etapa 4: ambos eligen exactamente los mismos 2 juegos -> desempate
    --       (`tiebreak_one`) sin error 42P10 (SELECT DISTINCT + ORDER BY) -> resolución.
    --     - Etapa 5: intersección única de 1 juego -> resolución inmediata (`unique_overlap`).
    -- ------------------------------------------------------------------------
    SELECT *
    INTO v_exp
    FROM public.advance_straik_stage(v_match_id, 3::smallint);

    IF v_exp.current_stage <> 4 THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: No se pudo avanzar a la Etapa 4 (obtenido: %).', v_exp.current_stage;
    END IF;

    -- Usuario A bloquea su par en Etapa 4 (orden invertido deliberadamente)
    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );

    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        4::smallint,
        '{"kind":"stage4","phase":1,"selectedPair":["the_impostor","private_word_tetris"]}'::jsonb,
        TRUE
    );

    -- Mientras falte Usuario B, resolve_shared_choice_stage no debe revelar ni cambiar de fase
    SELECT *
    INTO v_exp
    FROM public.resolve_shared_choice_stage(v_match_id, 4::smallint);

    IF COALESCE((v_exp.stage_results -> '4' ->> 'revealed')::boolean, FALSE) = TRUE
       OR COALESCE(v_exp.stage_results -> '4' -> 'shared_choice_state' ->> 'phase', 'pick_two') <> 'pick_two' THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: Etapa 4 se resolvió o cambió de fase antes de que el segundo participante enviara su par.';
    END IF;

    -- Usuario B elige exactamente los mismos 2 juegos en Etapa 4
    PERFORM set_config('request.jwt.claim.sub', v_user_b::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text,
        true
    );

    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        4::smallint,
        '{"kind":"stage4","phase":1,"selectedPair":["private_word_tetris","the_impostor"]}'::jsonb,
        TRUE
    );

    -- Al comprobar coincidencias con el mismo par exacto debe abrirse tiebreak_one sin error SQL
    SELECT *
    INTO v_exp
    FROM public.resolve_shared_choice_stage(v_match_id, 4::smallint);

    IF COALESCE(v_exp.stage_results -> '4' -> 'shared_choice_state' ->> 'phase', '') <> 'tiebreak_one'
       OR COALESCE(v_exp.stage_results -> '4' -> 'shared_choice_state' -> 'tiedPair', '[]'::jsonb) <> '["private_word_tetris","the_impostor"]'::jsonb
       OR COALESCE((v_exp.stage_results -> '4' ->> 'revealed')::boolean, FALSE) <> FALSE THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: resolve_shared_choice_stage no abrió correctamente tiebreak_one al coincidir exactamente en los mismos 2 juegos.';
    END IF;

    -- Fase 2 (desempate): Usuario B envía su voto de desempate sin necesidad de reenviar selectedPair
    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        4::smallint,
        '{"kind":"stage4","phase":2,"tiebreakPick":"the_impostor"}'::jsonb,
        TRUE
    );

    SELECT *
    INTO v_exp
    FROM public.resolve_shared_choice_stage(v_match_id, 4::smallint);

    IF COALESCE((v_exp.stage_results -> '4' ->> 'revealed')::boolean, FALSE) = TRUE THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: El desempate de Etapa 4 se resolvió antes de que ambos votaran.';
    END IF;

    -- Usuario A confirma el mismo voto de desempate -> unanimidad
    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );

    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        4::smallint,
        '{"kind":"stage4","phase":2,"selectedPair":["private_word_tetris","the_impostor"],"tiebreakPick":"the_impostor"}'::jsonb,
        TRUE
    );

    SELECT *
    INTO v_exp
    FROM public.resolve_shared_choice_stage(v_match_id, 4::smallint);

    IF public.is_straik_stage_completed(v_exp.stage_results, 4::smallint)
       OR COALESCE((v_exp.stage_results -> '4' ->> 'revealed')::boolean, FALSE) <> FALSE
       OR COALESCE(v_exp.stage_results -> '4' -> 'shared_choice_state' ->> 'phase', '') <> 'playing_winner'
       OR COALESCE(v_exp.stage_results -> '4' -> 'shared_choice_state' ->> 'winningGameId', '') <> 'the_impostor'
       OR COALESCE(v_exp.stage_results -> '4' -> 'shared_choice_state' ->> 'resolutionMode', '') <> 'tiebreak_unanimous' THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: resolve_shared_choice_stage debía abrir playing_winner sin completar todavía la Etapa 4.';
    END IF;

    -- Guardar propuesta de plan de Usuario B para comprobar que NO se filtra a Usuario A antes de terminar Etapa 4
    RESET ROLE;
    INSERT INTO public.straik_plan_proposals (match_id, author_user_id, plan_text, is_revealed)
    VALUES (v_match_id, v_user_b, 'Jam acústica secreta de prueba', FALSE)
    ON CONFLICT (match_id, author_user_id) DO UPDATE SET plan_text = EXCLUDED.plan_text, is_revealed = FALSE;

    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );
    SET LOCAL ROLE authenticated;

    -- Mientras se juega el minijuego ganador de Etapa 4, los planes del compañero y el avance a Etapa 5 siguen bloqueados
    SELECT COUNT(*)
    INTO v_leaked_count
    FROM public.reveal_straik_plan_proposals(v_match_id) rp
    WHERE rp.author_user_id = v_user_b;

    IF v_leaked_count <> 0 THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: reveal_straik_plan_proposals filtró el plan del compañero antes de terminar la partida de Etapa 4.';
    END IF;

    v_blocked := FALSE;
    BEGIN
        PERFORM * FROM public.advance_straik_stage(v_match_id, 4::smallint);
    EXCEPTION WHEN OTHERS THEN
        v_blocked := TRUE;
    END;
    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: advance_straik_stage permitió avanzar a Etapa 5 antes de terminar la partida de Etapa 4.';
    END IF;

    -- Jugar la partida ganadora de Etapa 4 (El impostor: Turno 1 y Turno 2 con resolve_impostor_turn)
    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        4::smallint,
        jsonb_build_object(
            'kind', 'stage4',
            'playerState', jsonb_build_object(
                'seed', v_exp.seed || ':stage-4',
                'turns', jsonb_build_object(
                    '1', jsonb_build_object(
                        'turnNumber', 1,
                        'secretCharacterId', 'fig-01',
                        'words7', jsonb_build_array('luz', 'bruma', 'vela', 'ecos', 'torre', 'niebla', 'ceniza'),
                        'chosenWords', jsonb_build_array('luz', 'vela')
                    )
                )
            )
        ),
        FALSE
    );

    SELECT *
    INTO v_exp
    FROM public.patch_straik_stage_result(
        v_match_id,
        4::smallint,
        jsonb_build_object(
            'impostor_state', jsonb_build_object(
                'seed', v_exp.seed || ':stage-4',
                'visibleCharacterIds', jsonb_build_array('fig-01','fig-02','fig-03','fig-04','fig-05','fig-06','fig-07','fig-08','fig-09','fig-10'),
                'totalTurns', 2,
                'turnNumber', 1,
                'turnStep', 'confirm_reveal',
                'clueGiverId', v_user_a::text,
                'guesserId', v_user_b::text,
                'publishedWords', jsonb_build_array('luz', 'vela'),
                'guessedCharacterId', 'fig-01',
                'completedTurns', '[]'::jsonb
            )
        )
    );

    SELECT *
    INTO v_exp
    FROM public.resolve_impostor_turn(v_match_id);

    IF public.is_straik_stage_completed(v_exp.stage_results, 4::smallint)
       OR COALESCE(v_exp.stage_results -> '4' -> 'shared_choice_state' ->> 'phase', '') <> 'playing_winner'
       OR COALESCE(v_exp.stage_results -> '4' -> 'impostor_state' ->> 'turnStep', '') <> 'turn_summary' THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: El Turno 1 de El impostor en Etapa 4 no mantuvo playing_winner ni turn_summary.';
    END IF;

    -- Turno 2 de El impostor en Etapa 4 (emisor: Usuario B)
    PERFORM set_config('request.jwt.claim.sub', v_user_b::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text,
        true
    );

    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        4::smallint,
        jsonb_build_object(
            'kind', 'stage4',
            'playerState', jsonb_build_object(
                'seed', v_exp.seed || ':stage-4',
                'turns', jsonb_build_object(
                    '2', jsonb_build_object(
                        'turnNumber', 2,
                        'secretCharacterId', 'fig-02',
                        'words7', jsonb_build_array('mar', 'piedra', 'eco', 'sol', 'viento', 'puente', 'faro'),
                        'chosenWords', jsonb_build_array('mar', 'faro')
                    )
                )
            )
        ),
        FALSE
    );

    SELECT *
    INTO v_exp
    FROM public.patch_straik_stage_result(
        v_match_id,
        4::smallint,
        jsonb_build_object(
            'impostor_state', jsonb_build_object(
                'seed', v_exp.seed || ':stage-4',
                'visibleCharacterIds', jsonb_build_array('fig-01','fig-02','fig-03','fig-04','fig-05','fig-06','fig-07','fig-08','fig-09','fig-10'),
                'totalTurns', 2,
                'turnNumber', 2,
                'turnStep', 'confirm_reveal',
                'clueGiverId', v_user_b::text,
                'guesserId', v_user_a::text,
                'publishedWords', jsonb_build_array('mar', 'faro'),
                'guessedCharacterId', 'fig-02',
                'completedTurns', COALESCE(v_exp.stage_results -> '4' -> 'impostor_state' -> 'completedTurns', '[]'::jsonb)
            )
        )
    );

    SELECT *
    INTO v_exp
    FROM public.resolve_impostor_turn(v_match_id);

    IF NOT public.is_straik_stage_completed(v_exp.stage_results, 4::smallint)
       OR COALESCE((v_exp.stage_results -> '4' ->> 'revealed')::boolean, FALSE) <> TRUE
       OR COALESCE(v_exp.stage_results -> '4' -> 'shared_choice_state' ->> 'phase', '') <> 'resolved'
       OR COALESCE(v_exp.stage_results -> '4' ->> 'outcome', '') <> 'won' THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: Completar el Turno 2 de El impostor en Etapa 4 no cerró ni reveló la etapa.';
    END IF;

    -- Ahora sí debe devolverse el plan personalizado de Usuario B al consultarlo Usuario A
    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );

    SELECT COUNT(*)
    INTO v_leaked_count
    FROM public.reveal_straik_plan_proposals(v_match_id) rp
    WHERE rp.author_user_id = v_user_b
      AND rp.is_revealed = TRUE;

    IF v_leaked_count <> 1 THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: reveal_straik_plan_proposals no reveló el plan del compañero tras completar la Etapa 4.';
    END IF;

    -- Avanzar a Etapa 5 y verificar coincidencia única (1 juego en común -> playing_winner sin cerrar aún)
    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );

    SELECT *
    INTO v_exp
    FROM public.advance_straik_stage(v_match_id, 4::smallint);

    IF v_exp.current_stage <> 5 THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: No se pudo avanzar a la Etapa 5 (obtenido: %).', v_exp.current_stage;
    END IF;

    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        5::smallint,
        '{"kind":"stage5","phase":1,"selectedPair":["private_word_tetris","image_word_association"]}'::jsonb,
        TRUE
    );

    PERFORM set_config('request.jwt.claim.sub', v_user_b::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text,
        true
    );

    PERFORM *
    FROM public.save_straik_stage_secret(
        v_match_id,
        5::smallint,
        '{"kind":"stage5","phase":1,"selectedPair":["image_word_association","the_impostor"]}'::jsonb,
        TRUE
    );

    SELECT *
    INTO v_exp
    FROM public.resolve_shared_choice_stage(v_match_id, 5::smallint);

    IF public.is_straik_stage_completed(v_exp.stage_results, 5::smallint)
       OR v_exp.status <> 'active'
       OR COALESCE((v_exp.stage_results -> '5' ->> 'revealed')::boolean, FALSE) <> FALSE
       OR COALESCE(v_exp.stage_results -> '5' -> 'shared_choice_state' ->> 'phase', '') <> 'playing_winner'
       OR COALESCE(v_exp.stage_results -> '5' -> 'shared_choice_state' ->> 'winningGameId', '') <> 'image_word_association'
       OR COALESCE(v_exp.stage_results -> '5' -> 'shared_choice_state' ->> 'resolutionMode', '') <> 'unique_overlap' THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: resolve_shared_choice_stage debía abrir playing_winner sin cerrar la Etapa 5 ni el Straik.';
    END IF;

    -- Los contactos externos siguen bloqueados mientras no termine la partida de Etapa 5
    SELECT external_contacts
    INTO v_saved_contacts
    FROM public.get_straik_unlocked_profile_rewards(v_match_id);

    IF v_saved_contacts IS NOT NULL THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: get_straik_unlocked_profile_rewards expuso external_contacts antes de cerrar la partida de Etapa 5.';
    END IF;

    -- Cerrar la partida activa de Etapa 5 mediante abandono consensuado mutuo
    SELECT *
    INTO v_exp
    FROM public.request_straik_stage_forfeit(v_match_id, 5::smallint, FALSE);

    IF public.is_straik_stage_completed(v_exp.stage_results, 5::smallint)
       OR v_exp.status <> 'active' THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: Un solo jugador no debe cerrar por abandono la Etapa 5.';
    END IF;

    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );

    SELECT *
    INTO v_exp
    FROM public.request_straik_stage_forfeit(v_match_id, 5::smallint, FALSE);

    IF NOT public.is_straik_stage_completed(v_exp.stage_results, 5::smallint)
       OR v_exp.status <> 'completed'
       OR COALESCE((v_exp.stage_results -> '5' ->> 'revealed')::boolean, FALSE) <> TRUE
       OR COALESCE(v_exp.stage_results -> '5' ->> 'outcome', '') <> 'abandoned'
       OR COALESCE(v_exp.stage_results -> '5' -> 'shared_choice_state' ->> 'phase', '') <> 'resolved' THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [9b]: El abandono consensuado mutuo de la partida ganadora de Etapa 5 no cerró la experiencia.';
    END IF;

    -- Cambiar de nuevo a Usuario B para la comprobación de bloqueo/desbloqueo
    PERFORM set_config('request.jwt.claim.sub', v_user_b::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text,
        true
    );

    -- ------------------------------------------------------------------------
    -- 10. Verificación de bloqueo, consulta aislada `get_own_blocked_users()`
    --     y desbloqueo propio sobre `public.user_blocks`
    -- ------------------------------------------------------------------------
    INSERT INTO public.user_blocks (blocker_id, blocked_id)
    VALUES (v_user_b, v_user_a)
    ON CONFLICT (blocker_id, blocked_id) DO NOTHING;

    SELECT COUNT(*)
    INTO v_leaked_count
    FROM public.get_own_blocked_users() b
    WHERE b.blocked_id = v_user_a;

    IF v_leaked_count <> 1 THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [8]: get_own_blocked_users() no devolvió al usuario bloqueado por el solicitante.';
    END IF;

    -- Usuario A (el bloqueado) NO debe ver a Usuario B en su propia lista get_own_blocked_users()
    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );

    SELECT COUNT(*)
    INTO v_leaked_count
    FROM public.get_own_blocked_users();

    IF v_leaked_count <> 0 THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [8]: get_own_blocked_users() filtró un bloqueo creado por otro usuario.';
    END IF;

    -- Usuario B desbloquea a Usuario A (DELETE permitido por RLS propia)
    PERFORM set_config('request.jwt.claim.sub', v_user_b::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text,
        true
    );

    DELETE FROM public.user_blocks
    WHERE blocker_id = v_user_b
      AND blocked_id = v_user_a;

    SELECT COUNT(*)
    INTO v_leaked_count
    FROM public.get_own_blocked_users();

    IF v_leaked_count <> 0 THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO [8]: No se pudo desbloquear correctamente al usuario en public.user_blocks.';
    END IF;

    -- ------------------------------------------------------------------------
    -- 11. Verificación de `public.unmatch_straik(UUID)`, limpieza mutua de
    --     `public.swipes` y ausencia de triggers no internos en `public.profiles`
    -- ------------------------------------------------------------------------
    RESET ROLE;

    SELECT COUNT(*)
    INTO v_profile_trigger_count
    FROM pg_trigger
    WHERE tgrelid = 'public.profiles'::regclass
      AND NOT tgisinternal;

    IF v_profile_trigger_count <> 0 THEN
        RAISE EXCEPTION 'FALLO [11]: Existen % triggers no internos residuales en public.profiles.', v_profile_trigger_count;
    END IF;

    -- Crear un tercer usuario ajeno al match y un match nuevo con swipes mutuos entre A y B
    INSERT INTO auth.users (
        instance_id,
        id,
        aud,
        role,
        email,
        encrypted_password,
        email_confirmed_at,
        raw_app_meta_data,
        raw_user_meta_data,
        created_at,
        updated_at
    )
    VALUES (
        '00000000-0000-0000-0000-000000000000',
        v_user_c,
        'authenticated',
        'authenticated',
        'verify-c-' || replace(v_user_c::text, '-', '') || '@straikfail.invalid',
        md5(gen_random_uuid()::text),
        NOW(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        '{"full_name":"Usuario Verificacion C"}'::jsonb,
        NOW(),
        NOW()
    );

    INSERT INTO public.swipes (swiper_id, swiped_id, direction)
    VALUES
        (v_user_a, v_user_b, 'like'),
        (v_user_b, v_user_a, 'like')
    ON CONFLICT (swiper_id, swiped_id) DO UPDATE SET direction = EXCLUDED.direction;

    SELECT id
    INTO v_unmatch_test_id
    FROM public.matches
    WHERE user1_id = v_user_a
      AND user2_id = v_user_b
    LIMIT 1;

    IF v_unmatch_test_id IS NULL THEN
        v_unmatch_test_id := gen_random_uuid();
        INSERT INTO public.matches (id, user1_id, user2_id)
        VALUES (v_unmatch_test_id, v_user_a, v_user_b);
    END IF;

    -- (a) Un tercer usuario ajeno al match DEBE recibir excepción al invocar unmatch_straik
    PERFORM set_config('request.jwt.claim.sub', v_user_c::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_c::text, 'role', 'authenticated')::text,
        true
    );
    SET LOCAL ROLE authenticated;

    v_blocked := FALSE;
    BEGIN
        PERFORM public.unmatch_straik(v_unmatch_test_id);
    EXCEPTION
        WHEN raise_exception THEN
            v_blocked := TRUE;
    END;

    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [11]: Un tercer usuario pudo invocar unmatch_straik sobre un match ajeno.';
    END IF;

    -- (b) Un participante autorizado elimina correctamente el match y los swipes mutuos
    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );

    PERFORM public.unmatch_straik(v_unmatch_test_id);

    RESET ROLE;

    SELECT COUNT(*)
    INTO v_remaining_matches
    FROM public.matches
    WHERE id = v_unmatch_test_id;

    SELECT COUNT(*)
    INTO v_remaining_swipes
    FROM public.swipes
    WHERE (swiper_id = v_user_a AND swiped_id = v_user_b)
       OR (swiper_id = v_user_b AND swiped_id = v_user_a);

    IF v_remaining_matches <> 0 OR v_remaining_swipes <> 0 THEN
        RAISE EXCEPTION 'FALLO [11]: unmatch_straik dejó residuos (matches=%, swipes=%).',
            v_remaining_matches,
            v_remaining_swipes;
    END IF;

    -- ------------------------------------------------------------------------
    -- 12. Etapa 4: Escalabilidad, privacidad de columnas generadas, presencia
    --     acotada a parejas y paginación keyset de Straiks y bloqueados
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
        true
    );
    SET LOCAL ROLE authenticated;

    -- (a) Las columnas generadas `seeking_tokens` y `discipline_tokens` NO pueden leerse por SELECT directo
    v_blocked := FALSE;
    BEGIN
        EXECUTE 'SELECT seeking_tokens FROM public.profiles WHERE id = $1' USING v_user_b;
    EXCEPTION
        WHEN insufficient_privilege THEN
            v_blocked := TRUE;
    END;
    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [12]: authenticated pudo leer public.profiles.seeking_tokens directamente.';
    END IF;

    -- (b) `touch_own_last_active()` funciona sin error para el usuario autenticado
    PERFORM public.touch_own_last_active();

    -- (c) `get_match_partners_activity()` NO filtra actividad de terceros sin Straik activo (v_user_c)
    SELECT COUNT(*)
    INTO v_leaked_count
    FROM public.get_match_partners_activity(ARRAY[v_user_c]);
    IF v_leaked_count <> 0 THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [12]: get_match_partners_activity devolvió actividad de un usuario sin match.';
    END IF;

    -- (d) Las RPCs paginadas ejecutan correctamente bajo rol authenticated
    PERFORM * FROM public.get_own_matches_paginated(10, NULL, NULL);
    PERFORM * FROM public.get_own_blocked_users_paginated(10, 0);

    -- (e) Verificar que el rol anon NO tiene permiso EXECUTE sobre RPCs autenticadas
    RESET ROLE;
    SET LOCAL ROLE anon;
    v_blocked := FALSE;
    BEGIN
        PERFORM * FROM public.get_own_private_profile_data();
    EXCEPTION
        WHEN insufficient_privilege THEN
            v_blocked := TRUE;
    END;
    IF NOT v_blocked THEN
        RESET ROLE;
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [12]: el rol anon pudo ejecutar get_own_private_profile_data().';
    END IF;

    RESET ROLE;

    -- (f) Verificar que el bucket público `profile-media` NO permite MIME `image/*`
    --     (todas las fotografías se gestionan en Cloudflare R2 privado `red-social-fotografias`)
    SELECT COUNT(*)
    INTO v_leaked_count
    FROM storage.buckets b,
         unnest(COALESCE(b.allowed_mime_types, ARRAY[]::text[])) AS mime
    WHERE b.id = 'profile-media'
      AND mime ILIKE 'image/%';

    IF v_leaked_count <> 0 THEN
        RAISE EXCEPTION 'FALLO DE SEGURIDAD [12]: el bucket público profile-media todavía acepta MIME image/* (%).', v_leaked_count;
    END IF;

    RAISE NOTICE 'OK: Todas las comprobaciones de seguridad RLS, cifrado y RPC pasaron correctamente.';
END $$;

ROLLBACK;
