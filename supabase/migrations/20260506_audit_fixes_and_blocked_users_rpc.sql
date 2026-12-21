-- ============================================================================
-- STRAIKFAIL - MIGRACIÓN INCREMENTAL: GESTIÓN DE USUARIOS BLOQUEADOS (RPC)
--              Y COHERENCIA DE RESOLUCIÓN DE ETAPAS 4 Y 5 (2026-05-06)
-- ============================================================================
-- Propósito:
--   1. Exponer la RPC `public.get_own_blocked_users()` (`SECURITY DEFINER`) para
--      que el usuario autenticado pueda consultar y desbloquear únicamente a los
--      usuarios bloqueados por él mismo (`ub.blocker_id = auth.uid()`), sin
--      debilitar la política RLS de `public.profiles` ni revelar quién le bloqueó.
--   2. Reafirmar los permisos de mínimo privilegio en `public.user_blocks`
--      (incluyendo DELETE propio para desbloqueo).
--   3. Recargar el caché de esquema de PostgREST (`NOTIFY pgrst, 'reload schema'`).
--
-- Idempotente y no destructiva: segura para ejecutar en proyectos ya desplegados.
-- ============================================================================

REVOKE ALL ON TABLE public.user_blocks FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_blocks TO authenticated;

CREATE OR REPLACE FUNCTION public.get_own_blocked_users()
RETURNS TABLE (
    blocked_id UUID,
    full_name TEXT,
    created_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    RETURN QUERY
    SELECT
        ub.blocked_id,
        p.full_name,
        ub.created_at
    FROM public.user_blocks ub
    LEFT JOIN public.profiles p ON p.id = ub.blocked_id
    WHERE ub.blocker_id = v_uid
    ORDER BY ub.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_own_blocked_users() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_own_blocked_users() TO authenticated;

NOTIFY pgrst, 'reload schema';
