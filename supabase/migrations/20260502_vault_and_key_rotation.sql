-- ============================================================================
-- MIGRACIÓN INCREMENTAL: 20260502_vault_and_key_rotation.sql
-- Proyecto: StraikFail
-- Descripción:
--   1. Prioriza la lectura de la clave simétrica AES-256 desde Supabase Vault
--      (vault.decrypted_secrets, secreto 'straik_secrets_encryption_key') en
--      private_security.get_straik_secrets_key(), manteniendo compatibilidad
--      cuando la extensión supabase_vault no está habilitada y respetando el
--      orden de fallback: Vault -> app.settings.straik_secrets_key ->
--      private_security.encryption_keys (key_id = 1).
--   2. Añade la función administrativa private_security.rotate_straik_secrets_key(TEXT)
--      para recifrar atómicamente public.straik_stage_secrets con AES-256,
--      incrementar encryption_version y actualizar la clave interna.
-- Idempotente y no destructiva sobre bases de datos existentes.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE SCHEMA IF NOT EXISTS private_security;
REVOKE ALL ON SCHEMA private_security FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private_security.encryption_keys (
    key_id SMALLINT PRIMARY KEY,
    secret_key TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

REVOKE ALL ON TABLE private_security.encryption_keys FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
    v_prev_search_path TEXT := current_setting('search_path');
BEGIN
    PERFORM set_config('search_path', 'private_security, public, extensions, pg_catalog', true);
    INSERT INTO private_security.encryption_keys (key_id, secret_key)
    VALUES (1, encode(gen_random_bytes(32), 'hex'))
    ON CONFLICT (key_id) DO NOTHING;
    PERFORM set_config('search_path', v_prev_search_path, true);
END $$;

-- 1. Lectura prioritaria desde Supabase Vault con fallback seguro
CREATE OR REPLACE FUNCTION private_security.get_straik_secrets_key()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private_security, public, pg_catalog
AS $$
DECLARE
    v_vault_key TEXT;
    v_env_key TEXT;
    v_db_key TEXT;
BEGIN
    -- 1. Prioridad máxima: Supabase Vault (vault.decrypted_secrets) si está disponible
    IF to_regclass('vault.decrypted_secrets') IS NOT NULL THEN
        BEGIN
            EXECUTE $vault$
                SELECT ds.decrypted_secret
                FROM vault.decrypted_secrets ds
                WHERE ds.name = 'straik_secrets_encryption_key'
                LIMIT 1
            $vault$
            INTO v_vault_key;
        EXCEPTION
            WHEN insufficient_privilege OR undefined_table THEN
                v_vault_key := NULL;
        END;

        v_vault_key := NULLIF(btrim(COALESCE(v_vault_key, '')), '');
        IF v_vault_key IS NOT NULL AND char_length(v_vault_key) >= 16 THEN
            RETURN v_vault_key;
        END IF;
    END IF;

    -- 2. Parámetro de sesión o base de datos
    v_env_key := NULLIF(btrim(COALESCE(current_setting('app.settings.straik_secrets_key', true), '')), '');
    IF v_env_key IS NOT NULL AND char_length(v_env_key) >= 16 THEN
        RETURN v_env_key;
    END IF;

    -- 3. Fallback interno en esquema aislado private_security
    SELECT ek.secret_key
    INTO v_db_key
    FROM private_security.encryption_keys ek
    WHERE ek.key_id = 1;

    IF v_db_key IS NULL OR char_length(v_db_key) < 16 THEN
        RAISE EXCEPTION 'Clave de cifrado del servidor no configurada';
    END IF;

    RETURN v_db_key;
END;
$$;

REVOKE ALL ON FUNCTION private_security.get_straik_secrets_key() FROM PUBLIC, anon, authenticated;

-- 2. Función administrativa de rotación atómica de clave AES-256
-- Ejecutable únicamente por roles administrativos (postgres / service_role).
-- NOTA IMPORTANTE (Supabase Vault): si utilizas Supabase Vault con el secreto
-- 'straik_secrets_encryption_key', tras rotar la clave debes actualizar también
-- el secreto 'straik_secrets_encryption_key' en Supabase Vault con el mismo valor
-- p_new_key para mantener sincronizada la clave activa.
CREATE OR REPLACE FUNCTION private_security.rotate_straik_secrets_key(
    p_new_key TEXT
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private_security, public, extensions, pg_catalog
AS $$
DECLARE
    v_new_key TEXT;
    v_old_key TEXT;
    v_reencrypted_count INTEGER := 0;
BEGIN
    v_new_key := btrim(COALESCE(p_new_key, ''));
    IF char_length(v_new_key) < 32 THEN
        RAISE EXCEPTION 'La nueva clave de cifrado debe tener al menos 32 caracteres';
    END IF;

    -- Bloquear el registro de clave interna para evitar rotaciones concurrentes
    PERFORM 1
    FROM private_security.encryption_keys ek
    WHERE ek.key_id = 1
    FOR UPDATE;

    v_old_key := private_security.get_straik_secrets_key();

    UPDATE public.straik_stage_secrets s
    SET encrypted_payload = pgp_sym_encrypt(
            pgp_sym_decrypt(s.encrypted_payload, v_old_key),
            v_new_key,
            'cipher-algo=aes256, compress-algo=1'
        ),
        encryption_version = (COALESCE(s.encryption_version, 1) + 1)::smallint,
        updated_at = NOW()
    WHERE s.encrypted_payload IS NOT NULL;

    GET DIAGNOSTICS v_reencrypted_count = ROW_COUNT;

    INSERT INTO private_security.encryption_keys (key_id, secret_key)
    VALUES (1, v_new_key)
    ON CONFLICT (key_id) DO UPDATE
        SET secret_key = EXCLUDED.secret_key;

    RETURN v_reencrypted_count;
END;
$$;

REVOKE ALL ON FUNCTION private_security.rotate_straik_secrets_key(TEXT) FROM PUBLIC, anon, authenticated;

-- 3. Asegurar compatibilidad de pgcrypto en esquema extensions para encrypt/decrypt
CREATE OR REPLACE FUNCTION private_security.encrypt_stage_secret(
    p_payload JSONB
)
RETURNS BYTEA
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private_security, public, extensions, pg_catalog
AS $$
DECLARE
    v_key TEXT;
BEGIN
    IF p_payload IS NULL THEN
        RAISE EXCEPTION 'Payload secreto vacío';
    END IF;
    v_key := private_security.get_straik_secrets_key();
    RETURN pgp_sym_encrypt(
        p_payload::text,
        v_key,
        'cipher-algo=aes256, compress-algo=1'
    );
END;
$$;

REVOKE ALL ON FUNCTION private_security.encrypt_stage_secret(JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private_security.decrypt_stage_secret(
    p_encrypted BYTEA,
    p_legacy_plain JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private_security, public, extensions, pg_catalog
AS $$
DECLARE
    v_key TEXT;
    v_decrypted TEXT;
BEGIN
    IF p_encrypted IS NOT NULL THEN
        v_key := private_security.get_straik_secrets_key();
        v_decrypted := pgp_sym_decrypt(p_encrypted, v_key);
        RETURN v_decrypted::jsonb;
    END IF;

    RETURN p_legacy_plain;
END;
$$;

REVOKE ALL ON FUNCTION private_security.decrypt_stage_secret(BYTEA, JSONB) FROM PUBLIC, anon, authenticated;
