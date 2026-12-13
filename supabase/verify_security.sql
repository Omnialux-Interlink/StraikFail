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
    v_match_id UUID := gen_random_uuid();
    v_exp public.straik_experiences;
    v_blocked BOOLEAN;
    v_secret_plain JSONB;
    v_secret_enc BYTEA;
    v_secret_found BOOLEAN;
    v_leaked_count INTEGER;
    v_updated_rows INTEGER;
    v_saved_contacts JSONB;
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
        '{"kind":"stage1","words":["ALMA","FARO","LUNA"]}'::jsonb,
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

    RESET ROLE;
    RAISE NOTICE 'OK: Todas las comprobaciones de seguridad RLS, cifrado y RPC pasaron correctamente.';
END $$;

ROLLBACK;
