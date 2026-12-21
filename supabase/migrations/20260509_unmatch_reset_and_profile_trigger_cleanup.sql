-- ============================================================================
-- Migración incremental: Limpieza de triggers residuales en public.profiles,
-- RPC autoritativa public.unmatch_straik y reinicio de swipes al deshacer
-- Straik o bloquear/desbloquear usuarios.
-- Fecha: 2026-05-09
-- ============================================================================

-- 1. Purgar cualquier trigger no interno heredado en `public.profiles` que pudiera
--    modificar o eliminar registros de `public.matches` / `public.straik_experiences`
--    al actualizar `disciplines_profile` o `seeking_disciplines`.
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT tgname
        FROM pg_trigger
        WHERE tgrelid = 'public.profiles'::regclass
          AND NOT tgisinternal
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.profiles;', r.tgname);
    END LOOP;
END $$;

-- 2. Actualizar `public.handle_new_user_block()` para que, al registrar un bloqueo,
--    elimine el Straik y también los swipes previos mutuos entre ambos usuarios,
--    permitiendo volver a encontrarse en Explorar si se desbloquea en el futuro.
CREATE OR REPLACE FUNCTION public.handle_new_user_block()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
    DELETE FROM public.matches
    WHERE user1_id = LEAST(NEW.blocker_id, NEW.blocked_id)
      AND user2_id = GREATEST(NEW.blocker_id, NEW.blocked_id);

    DELETE FROM public.swipes
    WHERE (swiper_id = NEW.blocker_id AND swiped_id = NEW.blocked_id)
       OR (swiper_id = NEW.blocked_id AND swiped_id = NEW.blocker_id);

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_user_block_created ON public.user_blocks;
CREATE TRIGGER on_user_block_created
    AFTER INSERT ON public.user_blocks
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_user_block();

-- 3. RPC autoritativa `public.unmatch_straik(p_match_id UUID)`:
--    Verifica pertenencia del usuario autenticado al Straik, elimina el match
--    (y en cascada experiencia, secretos y propuestas) y limpia los swipes previos
--    de ambos usuarios para que puedan volver a verse en `get_discovery_feed`.
CREATE OR REPLACE FUNCTION public.unmatch_straik(p_match_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_user1 UUID;
    v_user2 UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    SELECT m.user1_id, m.user2_id
    INTO v_user1, v_user2
    FROM public.matches m
    WHERE m.id = p_match_id
      AND (m.user1_id = v_uid OR m.user2_id = v_uid);

    IF v_user1 IS NULL THEN
        RAISE EXCEPTION 'Straik no encontrado o no autorizado';
    END IF;

    DELETE FROM public.matches
    WHERE id = p_match_id;

    DELETE FROM public.swipes
    WHERE (swiper_id = v_user1 AND swiped_id = v_user2)
       OR (swiper_id = v_user2 AND swiped_id = v_user1);
END;
$$;

REVOKE ALL ON FUNCTION public.unmatch_straik(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unmatch_straik(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
