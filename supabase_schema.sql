-- ============================================================================
-- STRAIKFAIL - ESQUEMA SQL DEFINITIVO PARA INSTALACIÓN DESDE CERO EN SUPABASE
-- Ejecutable íntegramente en el SQL Editor de un proyecto Supabase nuevo y vacío
-- (también idempotente si se re-ejecuta para auditoría o recuperación).
-- ============================================================================

-- Habilitar extensiones requeridas en el esquema `extensions` (evita avisos del
-- Security Advisor de Supabase y garantiza disponibilidad tanto en SQL Editor como en psql):
-- - pgcrypto: UUIDs aleatorios + cifrado simétrico real AES-256 (OpenPGP) para secretos en reposo
-- - unaccent + pg_trgm: búsqueda indexada de municipios españoles insensible a tildes y mayúsculas
CREATE SCHEMA IF NOT EXISTS extensions;
GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;
CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "unaccent" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "pg_trgm" WITH SCHEMA extensions;

SET search_path = public, extensions;

-- ============================================================================
-- 0. ESQUEMA INTERNO DE SEGURIDAD Y GESTIÓN DE CLAVES (NO EXPUESTO EN POSTGREST)
-- ============================================================================
CREATE SCHEMA IF NOT EXISTS private_security;

REVOKE ALL ON SCHEMA private_security FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private_security.encryption_keys (
    key_id SMALLINT PRIMARY KEY,
    secret_key TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

REVOKE ALL ON TABLE private_security.encryption_keys FROM PUBLIC, anon, authenticated;

-- Generar una clave simétrica aleatoria de 256 bits en servidor si aún no existe.
-- Orden de resolución en private_security.get_straik_secrets_key():
--   1. Supabase Vault: secreto 'straik_secrets_encryption_key' en vault.decrypted_secrets
--   2. Parámetro de sesión/BD: ALTER DATABASE postgres SET app.settings.straik_secrets_key = '<clave-32+-chars>';
--   3. Fallback interno: private_security.encryption_keys (key_id = 1)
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

-- Rotación administrativa atómica de la clave AES-256 de secretos de Straik.
-- Ejecutable únicamente por roles administrativos (postgres / service_role).
-- NOTA IMPORTANTE (Supabase Vault): si utilizas Supabase Vault con el secreto
-- 'straik_secrets_encryption_key', tras ejecutar esta función debes actualizar
-- también el secreto 'straik_secrets_encryption_key' en Vault con el mismo valor
-- p_new_key (preferiblemente dentro de la misma ventana/transacción de mantenimiento)
-- para que get_straik_secrets_key() resuelva la nueva clave activa.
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

-- ============================================================================
-- 1. TIPOS ENUM EXACTOS
-- ============================================================================
DO $$ BEGIN
    CREATE TYPE public.skill_level AS ENUM (
        'Principiante',
        'Intermedio',
        'Avanzado',
        'Profesional'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.instrument_type AS ENUM (
        'Cantante',
        'Guitarra',
        'Batería',
        'Bajo',
        'Piano',
        'Mesa de mezclas',
        'Otro'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE public.genre_type AS ENUM (
        'Rock',
        'Clásica',
        'Reggaetón',
        'Rap',
        'Trap',
        'Indie',
        'Spiritual',
        'Folk'
    );
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- ============================================================================
-- 2. TABLAS RELACIONALES PRINCIPALES
-- ============================================================================

-- 2.1. Catálogo escalable de municipios españoles (50 capitales de provincia + Ceuta y Melilla + principales municipios + altas dinámicas validadas)
CREATE TABLE IF NOT EXISTS public.cities_spain (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    province TEXT NOT NULL,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    is_custom BOOLEAN NOT NULL DEFAULT FALSE,
    created_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    CONSTRAINT uq_cities_spain_name_province UNIQUE (name, province)
);

ALTER TABLE public.cities_spain
    ADD COLUMN IF NOT EXISTS is_custom BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS created_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.immutable_unaccent(p_text TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, extensions
AS $$
    SELECT unaccent(COALESCE(p_text, ''));
$$;

CREATE INDEX IF NOT EXISTS idx_cities_spain_name ON public.cities_spain (name);
CREATE INDEX IF NOT EXISTS idx_cities_spain_province ON public.cities_spain (province);
CREATE INDEX IF NOT EXISTS idx_cities_spain_lat_lon ON public.cities_spain (latitude, longitude);
CREATE INDEX IF NOT EXISTS idx_cities_spain_name_trgm
    ON public.cities_spain USING GIN (public.immutable_unaccent(lower(name)) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_cities_spain_province_trgm
    ON public.cities_spain USING GIN (public.immutable_unaccent(lower(province)) gin_trgm_ops);

-- Semilla ampliada e idempotente: todas las capitales de provincia, Ceuta, Melilla y más de 150 municipios clave de toda España
INSERT INTO public.cities_spain (name, province, latitude, longitude) VALUES
    -- Andalucía
    ('Almería', 'Almería', 36.8340, -2.4637),
    ('Roquetas de Mar', 'Almería', 36.7642, -2.6148),
    ('El Ejido', 'Almería', 36.7763, -2.8146),
    ('Cádiz', 'Cádiz', 36.5271, -6.2886),
    ('Jerez de la Frontera', 'Cádiz', 36.6850, -6.1261),
    ('Algeciras', 'Cádiz', 36.1408, -5.4562),
    ('San Fernando', 'Cádiz', 36.4647, -6.1981),
    ('El Puerto de Santa María', 'Cádiz', 36.5939, -6.2330),
    ('Chiclana de la Frontera', 'Cádiz', 36.4192, -6.1497),
    ('Córdoba', 'Córdoba', 37.8882, -4.7794),
    ('Lucena', 'Córdoba', 37.4089, -4.4853),
    ('Granada', 'Granada', 37.1773, -3.5986),
    ('Motril', 'Granada', 36.7460, -3.5205),
    ('Huelva', 'Huelva', 37.2614, -6.9447),
    ('Jaén', 'Jaén', 37.7796, -3.7849),
    ('Linares', 'Jaén', 38.0952, -3.6360),
    ('Úbeda', 'Jaén', 38.0114, -3.3709),
    ('Málaga', 'Málaga', 36.7213, -4.4214),
    ('Marbella', 'Málaga', 36.5101, -4.8824),
    ('Mijas', 'Málaga', 36.5956, -4.6372),
    ('Vélez-Málaga', 'Málaga', 36.7824, -4.1021),
    ('Fuengirola', 'Málaga', 36.5396, -4.6247),
    ('Torremolinos', 'Málaga', 36.6218, -4.4998),
    ('Estepona', 'Málaga', 36.4267, -5.1460),
    ('Benalmádena', 'Málaga', 36.5988, -4.5168),
    ('Ronda', 'Málaga', 36.7423, -5.1671),
    ('Antequera', 'Málaga', 37.0194, -4.5612),
    ('Sevilla', 'Sevilla', 37.3891, -5.9845),
    ('Dos Hermanas', 'Sevilla', 37.2829, -5.9209),
    ('Alcalá de Guadaíra', 'Sevilla', 37.3408, -5.8442),
    ('Utrera', 'Sevilla', 37.1856, -5.7810),
    -- Aragón
    ('Huesca', 'Huesca', 42.1401, -0.4089),
    ('Barbastro', 'Huesca', 42.0359, 0.1269),
    ('Monzón', 'Huesca', 41.9114, 0.1944),
    ('Jaca', 'Huesca', 42.5705, -0.5499),
    ('Teruel', 'Teruel', 40.3456, -1.1065),
    ('Alcañiz', 'Teruel', 41.0505, -0.1332),
    ('Zaragoza', 'Zaragoza', 41.6488, -0.8891),
    ('Calatayud', 'Zaragoza', 41.3535, -1.6432),
    ('Utebo', 'Zaragoza', 41.7131, -0.9964),
    ('Ejea de los Caballeros', 'Zaragoza', 42.1267, -1.1380),
    ('Tarazona', 'Zaragoza', 41.9042, -1.7273),
    -- Asturias
    ('Oviedo', 'Asturias', 43.3619, -5.8494),
    ('Gijón', 'Asturias', 43.5322, -5.6611),
    ('Avilés', 'Asturias', 43.5547, -5.9248),
    ('Mieres', 'Asturias', 43.2503, -5.7751),
    ('Langreo', 'Asturias', 43.2956, -5.6836),
    -- Illes Balears
    ('Palma de Mallorca', 'Illes Balears', 39.5696, 2.6502),
    ('Ibiza', 'Illes Balears', 38.9067, 1.4206),
    ('Manacor', 'Illes Balears', 39.5696, 3.2096),
    ('Calvià', 'Illes Balears', 39.5657, 2.5062),
    ('Mahón', 'Illes Balears', 39.8885, 4.2658),
    ('Ciutadella de Menorca', 'Illes Balears', 40.0011, 3.8414),
    -- Canarias
    ('Las Palmas de Gran Canaria', 'Las Palmas', 28.1235, -15.4363),
    ('Telde', 'Las Palmas', 27.9924, -15.4192),
    ('Arrecife', 'Las Palmas', 28.9630, -13.5477),
    ('Puerto del Rosario', 'Las Palmas', 28.5004, -13.8627),
    ('Santa Cruz de Tenerife', 'Santa Cruz de Tenerife', 28.4636, -16.2518),
    ('San Cristóbal de La Laguna', 'Santa Cruz de Tenerife', 28.4874, -16.3159),
    ('Arona', 'Santa Cruz de Tenerife', 28.0996, -16.6810),
    ('Adeje', 'Santa Cruz de Tenerife', 28.1227, -16.7260),
    ('Santa Cruz de La Palma', 'Santa Cruz de Tenerife', 28.6835, -17.7642),
    -- Cantabria
    ('Santander', 'Cantabria', 43.4623, -3.8099),
    ('Torrelavega', 'Cantabria', 43.3494, -4.0478),
    ('Castro-Urdiales', 'Cantabria', 43.3828, -3.2165),
    -- Castilla-La Mancha
    ('Albacete', 'Albacete', 38.9943, -1.8585),
    ('Hellín', 'Albacete', 38.5117, -1.7031),
    ('Ciudad Real', 'Ciudad Real', 38.9848, -3.9274),
    ('Puertollano', 'Ciudad Real', 38.6871, -4.1073),
    ('Tomelloso', 'Ciudad Real', 39.1578, -3.0241),
    ('Cuenca', 'Cuenca', 40.0704, -2.1374),
    ('Guadalajara', 'Guadalajara', 40.6325, -3.1601),
    ('Toledo', 'Toledo', 39.8628, -4.0273),
    ('Talavera de la Reina', 'Toledo', 39.9635, -4.8308),
    -- Castilla y León
    ('Ávila', 'Ávila', 40.6567, -4.6812),
    ('Burgos', 'Burgos', 42.3440, -3.6969),
    ('Miranda de Ebro', 'Burgos', 42.6865, -2.9470),
    ('Aranda de Duero', 'Burgos', 41.6704, -3.6892),
    ('León', 'León', 42.5987, -5.5671),
    ('Ponferrada', 'León', 42.5466, -6.5962),
    ('Palencia', 'Palencia', 42.0096, -4.5288),
    ('Salamanca', 'Salamanca', 40.9701, -5.6635),
    ('Segovia', 'Segovia', 40.9429, -4.1088),
    ('Soria', 'Soria', 41.7665, -2.4790),
    ('Valladolid', 'Valladolid', 41.6523, -4.7245),
    ('Medina del Campo', 'Valladolid', 41.3106, -4.9163),
    ('Zamora', 'Zamora', 41.5035, -5.7468),
    -- Cataluña
    ('Barcelona', 'Barcelona', 41.3874, 2.1686),
    ('L''Hospitalet de Llobregat', 'Barcelona', 41.3597, 2.1003),
    ('Terrassa', 'Barcelona', 41.5632, 2.0089),
    ('Badalona', 'Barcelona', 41.4500, 2.2474),
    ('Sabadell', 'Barcelona', 41.5463, 2.1086),
    ('Mataró', 'Barcelona', 41.5381, 2.4447),
    ('Santa Coloma de Gramenet', 'Barcelona', 41.4515, 2.2081),
    ('Sant Cugat del Vallès', 'Barcelona', 41.4735, 2.0863),
    ('Cornellà de Llobregat', 'Barcelona', 41.3574, 2.0706),
    ('Manresa', 'Barcelona', 41.7281, 1.8240),
    ('Granollers', 'Barcelona', 41.6079, 2.2876),
    ('Vic', 'Barcelona', 41.9304, 2.2546),
    ('Girona', 'Girona', 41.9794, 2.8214),
    ('Figueres', 'Girona', 42.2666, 2.9616),
    ('Blanes', 'Girona', 41.6742, 2.7904),
    ('Lleida', 'Lleida', 41.6176, 0.6200),
    ('Tarragona', 'Tarragona', 41.1189, 1.2445),
    ('Reus', 'Tarragona', 41.1561, 1.1069),
    ('Tortosa', 'Tarragona', 40.8125, 0.5216),
    -- Comunitat Valenciana
    ('Alicante', 'Alicante', 38.3452, -0.4810),
    ('Elche', 'Alicante', 38.2669, -0.6984),
    ('Torrevieja', 'Alicante', 37.9787, -0.6822),
    ('Orihuela', 'Alicante', 38.0848, -0.9440),
    ('Benidorm', 'Alicante', 38.5411, -0.1225),
    ('Alcoy', 'Alicante', 38.7054, -0.4743),
    ('Elda', 'Alicante', 38.4778, -0.7916),
    ('Dénia', 'Alicante', 38.8408, 0.1057),
    ('Castellón de la Plana', 'Castellón', 39.9864, -0.0513),
    ('Vila-real', 'Castellón', 39.9378, -0.1008),
    ('Valencia', 'Valencia', 39.4699, -0.3763),
    ('Torrent', 'Valencia', 39.4370, -0.4655),
    ('Gandía', 'Valencia', 38.9680, -0.1845),
    ('Paterna', 'Valencia', 39.5028, -0.4408),
    ('Sagunto', 'Valencia', 39.6798, -0.2784),
    ('Alzira', 'Valencia', 39.1516, -0.4357),
    ('Xàtiva', 'Valencia', 38.9888, -0.5193),
    -- Extremadura
    ('Badajoz', 'Badajoz', 38.8794, -6.9707),
    ('Mérida', 'Badajoz', 38.9161, -6.3437),
    ('Don Benito', 'Badajoz', 38.9547, -5.8617),
    ('Cáceres', 'Cáceres', 39.4753, -6.3724),
    ('Plasencia', 'Cáceres', 40.0297, -6.0885),
    -- Galicia
    ('A Coruña', 'A Coruña', 43.3623, -8.4115),
    ('Santiago de Compostela', 'A Coruña', 42.8782, -8.5448),
    ('Ferrol', 'A Coruña', 43.4847, -8.2330),
    ('Lugo', 'Lugo', 43.0097, -7.5568),
    ('Ourense', 'Ourense', 42.3358, -7.8639),
    ('Pontevedra', 'Pontevedra', 42.4310, -8.6444),
    ('Vigo', 'Pontevedra', 42.2406, -8.7207),
    ('Vilagarcía de Arousa', 'Pontevedra', 42.5963, -8.7644),
    -- La Rioja
    ('Logroño', 'La Rioja', 42.4627, -2.4449),
    ('Calahorra', 'La Rioja', 42.3051, -1.9652),
    -- Comunidad de Madrid
    ('Madrid', 'Madrid', 40.4168, -3.7038),
    ('Móstoles', 'Madrid', 40.3223, -3.8650),
    ('Alcalá de Henares', 'Madrid', 40.4818, -3.3643),
    ('Fuenlabrada', 'Madrid', 40.2842, -3.7942),
    ('Leganés', 'Madrid', 40.3272, -3.7635),
    ('Getafe', 'Madrid', 40.3083, -3.7327),
    ('Alcorcón', 'Madrid', 40.3458, -3.8249),
    ('Torrejón de Ardoz', 'Madrid', 40.4554, -3.4697),
    ('Parla', 'Madrid', 40.2361, -3.7675),
    ('Alcobendas', 'Madrid', 40.5475, -3.6419),
    ('Las Rozas de Madrid', 'Madrid', 40.4929, -3.8737),
    ('San Sebastián de los Reyes', 'Madrid', 40.5475, -3.6259),
    ('Pozuelo de Alarcón', 'Madrid', 40.4329, -3.8134),
    ('Rivas-Vaciamadrid', 'Madrid', 40.3396, -3.5186),
    ('Coslada', 'Madrid', 40.4238, -3.5613),
    ('Valdemoro', 'Madrid', 40.1908, -3.6789),
    ('Majadahonda', 'Madrid', 40.4735, -3.8718),
    ('Aranjuez', 'Madrid', 40.0311, -3.6025),
    -- Región de Murcia
    ('Murcia', 'Murcia', 37.9922, -1.1307),
    ('Cartagena', 'Murcia', 37.6257, -0.9966),
    ('Lorca', 'Murcia', 37.6712, -1.7017),
    ('Molina de Segura', 'Murcia', 38.0546, -1.2134),
    -- Navarra
    ('Pamplona', 'Navarra', 42.8125, -1.6458),
    ('Tudela', 'Navarra', 42.0617, -1.6067),
    -- País Vasco
    ('Vitoria-Gasteiz', 'Álava', 42.8467, -2.6716),
    ('Bilbao', 'Bizkaia', 43.2630, -2.9350),
    ('Barakaldo', 'Bizkaia', 43.2973, -2.9860),
    ('Getxo', 'Bizkaia', 43.3569, -3.0115),
    ('San Sebastián', 'Gipuzkoa', 43.3183, -1.9812),
    ('Irun', 'Gipuzkoa', 43.3378, -1.7888),
    ('Eibar', 'Gipuzkoa', 43.1849, -2.4716),
    -- Ciudades Autónomas
    ('Ceuta', 'Ceuta', 35.8894, -5.3213),
    ('Melilla', 'Melilla', 35.2923, -2.9381)
ON CONFLICT (name, province) DO NOTHING;

-- Tokenizador inmutable de disciplinas para índices GIN sin triggers sobre public.profiles
CREATE OR REPLACE FUNCTION public.extract_discipline_index_tokens(
    p_disciplines JSONB,
    p_instruments public.instrument_type[] DEFAULT '{}'::public.instrument_type[]
)
RETURNS TEXT[]
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
SET search_path = public
AS $$
DECLARE
    v_tokens TEXT[] := ARRAY[]::TEXT[];
    v_item JSONB;
    v_id TEXT;
    v_base TEXT;
    v_parts TEXT[];
    v_prefix TEXT;
    v_i INT;
    v_bp TEXT;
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
    IF p_disciplines IS NOT NULL
       AND jsonb_typeof(p_disciplines) = 'array'
       AND jsonb_array_length(p_disciplines) > 0 THEN
        FOR v_item IN SELECT jsonb_array_elements(p_disciplines)
        LOOP
            IF jsonb_typeof(v_item) <> 'object' THEN
                CONTINUE;
            END IF;

            v_id := btrim(COALESCE(v_item ->> 'id', ''));
            IF v_id = '' THEN
                CONTINUE;
            END IF;

            v_tokens := array_append(v_tokens, v_id);

            IF v_id LIKE 'any-%' THEN
                v_base := substring(v_id FROM 5);
                IF v_base <> '' THEN
                    v_tokens := array_append(v_tokens, v_base);
                END IF;
            ELSE
                v_base := v_id;
            END IF;

            v_parts := string_to_array(v_base, '-');
            IF v_parts IS NOT NULL AND cardinality(v_parts) > 0 THEN
                v_prefix := '';
                FOR v_i IN 1..cardinality(v_parts) LOOP
                    v_prefix := CASE
                        WHEN v_i = 1 THEN v_parts[v_i]
                        ELSE v_prefix || '-' || v_parts[v_i]
                    END;
                    v_tokens := array_append(v_tokens, 'any-' || v_prefix);
                END LOOP;
            END IF;

            IF v_id = ANY(v_music_instrument_ids) THEN
                v_tokens := array_append(v_tokens, 'any-musica-instrumentos');
                v_tokens := array_append(v_tokens, 'any-musica');
            ELSIF v_id = 'any-musica-instrumentos' THEN
                v_tokens := array_append(v_tokens, 'any-musica');
            ELSIF v_id = 'musica-estilo-todos'
                  OR v_id = 'musica-estilos'
                  OR v_id LIKE 'musica-estilo-%'
                  OR v_id = 'any-musica-estilos' THEN
                v_tokens := array_append(v_tokens, 'musica-estilo-todos');
                v_tokens := array_append(v_tokens, 'any-musica-estilos');
                v_tokens := array_append(v_tokens, 'any-musica');
            ELSIF v_id = 'any-musica' THEN
                v_tokens := array_append(v_tokens, 'musica-estilo-todos');
                v_tokens := array_append(v_tokens, 'any-musica-estilos');
                v_tokens := array_append(v_tokens, 'any-musica-instrumentos');
            ELSIF v_id LIKE 'cultura-%' THEN
                v_tokens := array_append(v_tokens, 'any-cultura-expresion');
            END IF;

            IF jsonb_typeof(v_item -> 'branchPath') = 'array' THEN
                FOR v_bp IN SELECT jsonb_array_elements_text(v_item -> 'branchPath')
                LOOP
                    IF btrim(COALESCE(v_bp, '')) <> '' THEN
                        v_tokens := array_append(v_tokens, 'bp:' || btrim(v_bp));
                    END IF;
                END LOOP;
            END IF;
        END LOOP;
    ELSIF cardinality(COALESCE(p_instruments, '{}'::public.instrument_type[])) > 0 THEN
        v_tokens := array_append(v_tokens, 'any-musica');
        v_tokens := array_append(v_tokens, 'any-musica-instrumentos');
        IF 'Piano'::public.instrument_type = ANY(p_instruments) THEN
            v_tokens := array_append(v_tokens, 'musica-piano');
        END IF;
        IF 'Guitarra'::public.instrument_type = ANY(p_instruments) THEN
            v_tokens := array_append(v_tokens, 'musica-guitarra');
        END IF;
        IF 'Batería'::public.instrument_type = ANY(p_instruments) THEN
            v_tokens := array_append(v_tokens, 'musica-percusion');
        END IF;
        IF 'Cantante'::public.instrument_type = ANY(p_instruments) THEN
            v_tokens := array_append(v_tokens, 'musica-voz');
        END IF;
        IF 'Bajo'::public.instrument_type = ANY(p_instruments) THEN
            v_tokens := array_append(v_tokens, 'musica-bajo');
        END IF;
        IF 'Otro'::public.instrument_type = ANY(p_instruments)
           OR 'Mesa de mezclas'::public.instrument_type = ANY(p_instruments) THEN
            v_tokens := array_append(v_tokens, 'musica-otros');
        END IF;
    END IF;

    IF cardinality(v_tokens) = 0 THEN
        RETURN ARRAY[]::TEXT[];
    END IF;

    RETURN ARRAY(SELECT DISTINCT t FROM unnest(v_tokens) AS t WHERE t <> '' ORDER BY t);
END;
$$;

-- 2.2. Perfiles de usuario (1:1 con auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT,
    bio TEXT,
    level public.skill_level NULL,
    city_id INT REFERENCES public.cities_spain(id) ON DELETE SET NULL NULL,
    instruments public.instrument_type[] NOT NULL DEFAULT '{}',
    genres public.genre_type[] NOT NULL DEFAULT '{}',
    media_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
    favorite_photo_url TEXT NULL,
    proud_photo_url TEXT NULL,
    proud_photo_caption TEXT NULL,
    favorite_cultural_work JSONB NULL,
    external_contacts JSONB NULL,
    disciplines_profile JSONB NOT NULL DEFAULT '[]'::jsonb,
    seeking_disciplines JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS favorite_photo_url TEXT NULL,
    ADD COLUMN IF NOT EXISTS proud_photo_url TEXT NULL,
    ADD COLUMN IF NOT EXISTS proud_photo_caption TEXT NULL,
    ADD COLUMN IF NOT EXISTS favorite_cultural_work JSONB NULL,
    ADD COLUMN IF NOT EXISTS external_contacts JSONB NULL,
    ADD COLUMN IF NOT EXISTS disciplines_profile JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS seeking_disciplines JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'discipline_tokens'
    ) THEN
        ALTER TABLE public.profiles
            ADD COLUMN discipline_tokens TEXT[]
            GENERATED ALWAYS AS (
                public.extract_discipline_index_tokens(disciplines_profile, instruments)
            ) STORED;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'profiles'
          AND column_name = 'seeking_tokens'
    ) THEN
        ALTER TABLE public.profiles
            ADD COLUMN seeking_tokens TEXT[]
            GENERATED ALWAYS AS (
                public.extract_discipline_index_tokens(seeking_disciplines, '{}'::public.instrument_type[])
            ) STORED;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_profiles_city_id ON public.profiles (city_id);
CREATE INDEX IF NOT EXISTS idx_profiles_city_active
    ON public.profiles (city_id, last_active_at DESC)
    WHERE city_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_last_active_at
    ON public.profiles (last_active_at DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_disciplines_profile_gin
    ON public.profiles USING GIN (disciplines_profile);
CREATE INDEX IF NOT EXISTS idx_profiles_seeking_disciplines_gin
    ON public.profiles USING GIN (seeking_disciplines);
CREATE INDEX IF NOT EXISTS idx_profiles_discipline_tokens_gin
    ON public.profiles USING GIN (discipline_tokens);
CREATE INDEX IF NOT EXISTS idx_profiles_seeking_tokens_gin
    ON public.profiles USING GIN (seeking_tokens);
CREATE INDEX IF NOT EXISTS idx_profiles_instruments_gin
    ON public.profiles USING GIN (instruments);
CREATE INDEX IF NOT EXISTS idx_profiles_genres_gin
    ON public.profiles USING GIN (genres);

-- 2.3. Swipes (like / pass)
CREATE TABLE IF NOT EXISTS public.swipes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    swiper_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    swiped_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    direction TEXT NOT NULL CHECK (direction IN ('like', 'pass')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_swipes_pair UNIQUE (swiper_id, swiped_id),
    CONSTRAINT chk_no_self_swipe CHECK (swiper_id <> swiped_id)
);

CREATE INDEX IF NOT EXISTS idx_swipes_swiper_id ON public.swipes (swiper_id);
CREATE INDEX IF NOT EXISTS idx_swipes_swiped_id ON public.swipes (swiped_id);
CREATE INDEX IF NOT EXISTS idx_swipes_mutual_like
    ON public.swipes (swiped_id, swiper_id)
    WHERE direction = 'like';

-- 2.4. Straiks confirmados (tabla técnica: public.matches)
CREATE TABLE IF NOT EXISTS public.matches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user1_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    user2_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_matches_pair UNIQUE (user1_id, user2_id),
    CONSTRAINT chk_ordered_match_users CHECK (user1_id < user2_id)
);

CREATE INDEX IF NOT EXISTS idx_matches_user1 ON public.matches (user1_id);
CREATE INDEX IF NOT EXISTS idx_matches_user2 ON public.matches (user2_id);
CREATE INDEX IF NOT EXISTS idx_matches_user1_created
    ON public.matches (user1_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_matches_user2_created
    ON public.matches (user2_id, created_at DESC, id DESC);

-- 2.5. Bloqueos de usuarios (user_blocks)
CREATE TABLE IF NOT EXISTS public.user_blocks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    blocker_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    blocked_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_user_blocks_pair UNIQUE (blocker_id, blocked_id),
    CONSTRAINT chk_no_self_user_block CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS idx_user_blocks_blocker ON public.user_blocks (blocker_id);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON public.user_blocks (blocked_id);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocker_created
    ON public.user_blocks (blocker_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked_blocker
    ON public.user_blocks (blocked_id, blocker_id);

-- ============================================================================
-- 3. TRIGGERS Y FUNCIONES PL/pgSQL DE CATÁLOGO, PERFILES Y DESCUBRIMIENTO
-- ============================================================================

-- 3.0. Búsqueda escalable de municipios españoles (insensible a tildes y mayúsculas)
CREATE OR REPLACE FUNCTION public.search_cities_spain(
    p_query TEXT DEFAULT '',
    p_limit INT DEFAULT 30
)
RETURNS TABLE (
    id INT,
    name TEXT,
    province TEXT,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_clean_query TEXT := btrim(COALESCE(p_query, ''));
    v_norm_query TEXT := public.immutable_unaccent(lower(v_clean_query));
    v_safe_limit INT := GREATEST(1, LEAST(COALESCE(p_limit, 30), 200));
BEGIN
    IF v_clean_query = '' THEN
        RETURN QUERY
        SELECT c.id, c.name, c.province, c.latitude, c.longitude
        FROM public.cities_spain c
        ORDER BY c.is_custom ASC, c.name ASC
        LIMIT v_safe_limit;
        RETURN;
    END IF;

    RETURN QUERY
    SELECT c.id, c.name, c.province, c.latitude, c.longitude
    FROM public.cities_spain c
    WHERE public.immutable_unaccent(lower(c.name)) LIKE ('%' || v_norm_query || '%')
       OR public.immutable_unaccent(lower(c.province)) LIKE ('%' || v_norm_query || '%')
       OR public.immutable_unaccent(lower(c.name || ' (' || c.province || ')')) LIKE ('%' || v_norm_query || '%')
    ORDER BY
        CASE
            WHEN public.immutable_unaccent(lower(c.name)) = v_norm_query THEN 0
            WHEN public.immutable_unaccent(lower(c.name)) LIKE (v_norm_query || '%') THEN 1
            ELSE 2
        END ASC,
        c.is_custom ASC,
        c.name ASC
    LIMIT v_safe_limit;
END;
$$;

-- 3.0b. Alta controlada y validada de cualquier municipio español no presente en la semilla inicial
CREATE OR REPLACE FUNCTION public.upsert_spain_municipality(
    p_name TEXT,
    p_province TEXT,
    p_latitude DOUBLE PRECISION,
    p_longitude DOUBLE PRECISION
)
RETURNS public.cities_spain
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_name TEXT := regexp_replace(btrim(COALESCE(p_name, '')), '\s+', ' ', 'g');
    v_province TEXT := regexp_replace(btrim(COALESCE(p_province, '')), '\s+', ' ', 'g');
    v_in_peninsula_or_balearics BOOLEAN;
    v_in_canaries BOOLEAN;
    v_row public.cities_spain;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
        RAISE EXCEPTION 'Nombre de municipio inválido';
    END IF;

    IF char_length(v_province) < 2 OR char_length(v_province) > 80 THEN
        RAISE EXCEPTION 'Provincia inválida';
    END IF;

    IF p_latitude IS NULL OR p_longitude IS NULL THEN
        RAISE EXCEPTION 'Coordenadas obligatorias';
    END IF;

    v_in_peninsula_or_balearics :=
        p_latitude BETWEEN 35.0 AND 44.0
        AND p_longitude BETWEEN -10.0 AND 5.0;
    v_in_canaries :=
        p_latitude BETWEEN 27.5 AND 29.6
        AND p_longitude BETWEEN -18.5 AND -13.2;

    IF NOT (v_in_peninsula_or_balearics OR v_in_canaries) THEN
        RAISE EXCEPTION 'Las coordenadas deben corresponder a territorio español';
    END IF;

    -- Reutilizar coincidencia exacta insensible a tildes si ya existe en la provincia
    SELECT *
    INTO v_row
    FROM public.cities_spain c
    WHERE unaccent(lower(c.name)) = unaccent(lower(v_name))
      AND unaccent(lower(c.province)) = unaccent(lower(v_province))
    LIMIT 1;

    IF v_row.id IS NOT NULL THEN
        RETURN v_row;
    END IF;

    INSERT INTO public.cities_spain (name, province, latitude, longitude, is_custom, created_by)
    VALUES (v_name, v_province, p_latitude, p_longitude, TRUE, v_uid)
    ON CONFLICT (name, province) DO UPDATE
        SET name = public.cities_spain.name
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

-- 3.1. Trigger handle_new_user: Crea el perfil automáticamente tras el registro
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.profiles (
        id,
        full_name,
        bio,
        level,
        city_id,
        instruments,
        genres,
        media_urls,
        disciplines_profile,
        seeking_disciplines,
        updated_at
    )
    VALUES (
        NEW.id,
        COALESCE(
            NEW.raw_user_meta_data->>'full_name',
            NEW.raw_user_meta_data->>'name',
            split_part(NEW.email, '@', 1)
        ),
        NULL,
        NULL,
        NULL,
        '{}',
        '{}',
        '[]'::jsonb,
        '[]'::jsonb,
        '[]'::jsonb,
        NOW()
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_user();

-- 3.2. Trigger handle_new_swipe: Detecta like recíproco y crea Straik en matches (si no hay bloqueo bidireccional)
CREATE OR REPLACE FUNCTION public.handle_new_swipe()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_mutual_exists BOOLEAN;
    v_block_exists BOOLEAN;
BEGIN
    IF NEW.direction = 'like' THEN
        SELECT EXISTS (
            SELECT 1
            FROM public.user_blocks ub
            WHERE (ub.blocker_id = NEW.swiper_id AND ub.blocked_id = NEW.swiped_id)
               OR (ub.blocker_id = NEW.swiped_id AND ub.blocked_id = NEW.swiper_id)
        ) INTO v_block_exists;

        IF v_block_exists THEN
            RETURN NEW;
        END IF;

        SELECT EXISTS (
            SELECT 1
            FROM public.swipes s
            WHERE s.swiper_id = NEW.swiped_id
              AND s.swiped_id = NEW.swiper_id
              AND s.direction = 'like'
        ) INTO v_mutual_exists;

        IF v_mutual_exists THEN
            INSERT INTO public.matches (user1_id, user2_id, created_at)
            VALUES (
                LEAST(NEW.swiper_id, NEW.swiped_id),
                GREATEST(NEW.swiper_id, NEW.swiped_id),
                NOW()
            )
            ON CONFLICT (user1_id, user2_id) DO NOTHING;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_swipe_created ON public.swipes;
CREATE TRIGGER on_swipe_created
    AFTER INSERT OR UPDATE ON public.swipes
    FOR EACH ROW
    WHEN (NEW.direction = 'like')
    EXECUTE FUNCTION public.handle_new_swipe();

-- 3.2b. Trigger de limpieza automática de Straiks y swipes mutuos al registrar un bloqueo en user_blocks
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

-- 3.2c. Garantizar que no existen triggers residuales en public.profiles que afecten a matches/experiencias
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

-- 3.2d. RPC autoritativa para deshacer un Straik y limpiar los swipes mutuos previos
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

-- 3.3. Helper de coincidencia jerárquica de disciplinas (Música, Deportes y Cultura y expresión)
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

-- 3.3b. RPC get_discovery_feed:
-- - Aplica compatibilidad bidireccional estricta en servidor (Usuario -> Candidato y Candidato -> Usuario)
--   cuando p_browse_all = FALSE, o modo de descubrimiento abierto ("Ver a todo el mundo") cuando p_browse_all = TRUE
-- - Usa `seeking_disciplines` internamente SIN devolverlo al cliente
-- - Soporta perfiles sin coordenadas en modo Toda España sin fallo silencioso
DROP FUNCTION IF EXISTS public.get_discovery_feed(DOUBLE PRECISION, INT);
DROP FUNCTION IF EXISTS public.get_discovery_feed(DOUBLE PRECISION, INT, public.instrument_type[], public.genre_type[]);
DROP FUNCTION IF EXISTS public.get_discovery_feed(DOUBLE PRECISION, INT, public.instrument_type[], public.genre_type[], JSONB, TEXT);
DROP FUNCTION IF EXISTS public.get_discovery_feed(DOUBLE PRECISION, INT, public.instrument_type[], public.genre_type[], JSONB, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.get_discovery_feed(DOUBLE PRECISION, INT, public.instrument_type[], public.genre_type[], JSONB, TEXT, BOOLEAN, BOOLEAN);

CREATE OR REPLACE FUNCTION public.get_discovery_feed(
    p_radius_km DOUBLE PRECISION DEFAULT NULL,
    p_limit INT DEFAULT 10,
    p_instruments public.instrument_type[] DEFAULT NULL,
    p_genres public.genre_type[] DEFAULT NULL,
    p_disciplines JSONB DEFAULT NULL,
    p_level TEXT DEFAULT NULL,
    p_all_spain BOOLEAN DEFAULT FALSE,
    p_browse_all BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    id UUID,
    full_name TEXT,
    bio TEXT,
    level public.skill_level,
    city_id INT,
    city_name TEXT,
    province TEXT,
    instruments public.instrument_type[],
    genres public.genre_type[],
    media_urls JSONB,
    disciplines_profile JSONB,
    distance_km NUMERIC(6, 1)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_user_lat DOUBLE PRECISION;
    v_user_lon DOUBLE PRECISION;
    v_user_disciplines JSONB := '[]'::jsonb;
    v_user_instruments public.instrument_type[] := '{}'::public.instrument_type[];
    v_user_level public.skill_level := NULL;
    v_user_seeking JSONB := '[]'::jsonb;
    v_user_offer_tokens TEXT[] := ARRAY[]::TEXT[];
    v_user_seek_tokens TEXT[] := ARRAY[]::TEXT[];
    v_filter_tokens TEXT[] := ARRAY[]::TEXT[];
    v_has_disciplines_filter BOOLEAN := (
        p_disciplines IS NOT NULL
        AND jsonb_typeof(p_disciplines) = 'array'
        AND jsonb_array_length(p_disciplines) > 0
    );
    v_clean_level TEXT := NULLIF(btrim(COALESCE(p_level, '')), '');
    v_all_spain BOOLEAN := COALESCE(p_all_spain, FALSE);
    v_browse_all BOOLEAN := COALESCE(p_browse_all, FALSE);
    v_safe_radius_km DOUBLE PRECISION := CASE
        WHEN p_radius_km IS NULL THEN NULL
        ELSE GREATEST(1.0, LEAST(p_radius_km, 2500.0))
    END;
    v_lat_delta DOUBLE PRECISION;
    v_lon_delta DOUBLE PRECISION;
    v_min_lat DOUBLE PRECISION;
    v_max_lat DOUBLE PRECISION;
    v_min_lon DOUBLE PRECISION;
    v_max_lon DOUBLE PRECISION;
    v_use_geo_box BOOLEAN := FALSE;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF v_clean_level = 'Cualquiera' THEN
        v_clean_level := NULL;
    END IF;

    -- Obtener coordenadas opcionales, disciplinas ofrecidas y preferencias privadas "Qué busco" del usuario autenticado
    SELECT
        c.latitude,
        c.longitude,
        COALESCE(p.disciplines_profile, '[]'::jsonb),
        COALESCE(p.instruments, '{}'::public.instrument_type[]),
        p.level,
        COALESCE(p.seeking_disciplines, '[]'::jsonb),
        COALESCE(p.discipline_tokens, ARRAY[]::TEXT[]),
        COALESCE(p.seeking_tokens, ARRAY[]::TEXT[])
    INTO
        v_user_lat,
        v_user_lon,
        v_user_disciplines,
        v_user_instruments,
        v_user_level,
        v_user_seeking,
        v_user_offer_tokens,
        v_user_seek_tokens
    FROM public.profiles p
    LEFT JOIN public.cities_spain c ON c.id = p.city_id
    WHERE p.id = v_user_id;

    -- En búsqueda por radio geográfico se requiere localidad del usuario; en Toda España funciona aunque aún no tenga coordenadas
    IF (v_user_lat IS NULL OR v_user_lon IS NULL) AND NOT v_all_spain THEN
        RETURN;
    END IF;

    -- En modo de compatibilidad bidireccional (p_browse_all = FALSE), se exigen "Mi perfil" y "Qué busco"
    IF NOT v_browse_all THEN
        IF v_user_seeking IS NULL
           OR jsonb_typeof(v_user_seeking) <> 'array'
           OR jsonb_array_length(v_user_seeking) = 0
           OR cardinality(v_user_seek_tokens) = 0 THEN
            RETURN;
        END IF;

        IF (
            v_user_disciplines IS NULL
            OR jsonb_typeof(v_user_disciplines) <> 'array'
            OR jsonb_array_length(v_user_disciplines) = 0
        ) AND cardinality(COALESCE(v_user_instruments, '{}'::public.instrument_type[])) = 0 THEN
            RETURN;
        END IF;

        IF cardinality(v_user_offer_tokens) = 0 THEN
            RETURN;
        END IF;
    END IF;

    IF v_has_disciplines_filter THEN
        v_filter_tokens := public.extract_discipline_index_tokens(
            p_disciplines,
            '{}'::public.instrument_type[]
        );
    END IF;

    IF NOT v_all_spain
       AND v_safe_radius_km IS NOT NULL
       AND v_user_lat IS NOT NULL
       AND v_user_lon IS NOT NULL THEN
        v_use_geo_box := TRUE;
        v_lat_delta := (v_safe_radius_km / 111.045) + 0.05;
        v_lon_delta := (
            v_safe_radius_km / (111.045 * GREATEST(0.2, COS(RADIANS(v_user_lat))))
        ) + 0.05;
        v_min_lat := v_user_lat - v_lat_delta;
        v_max_lat := v_user_lat + v_lat_delta;
        v_min_lon := v_user_lon - v_lon_delta;
        v_max_lon := v_user_lon + v_lon_delta;
    END IF;

    RETURN QUERY
    WITH nearby_cities AS (
        SELECT
            c.id AS city_id,
            c.name AS city_name,
            c.province,
            CASE
                WHEN v_user_lat IS NOT NULL
                     AND v_user_lon IS NOT NULL
                     AND c.latitude IS NOT NULL
                     AND c.longitude IS NOT NULL THEN
                    (
                        6371.0 * 2.0 * ASIN(
                            LEAST(
                                1.0,
                                GREATEST(
                                    0.0,
                                    SQRT(
                                        POWER(SIN(RADIANS(c.latitude - v_user_lat) / 2.0), 2) +
                                        COS(RADIANS(v_user_lat)) * COS(RADIANS(c.latitude)) *
                                        POWER(SIN(RADIANS(c.longitude - v_user_lon) / 2.0), 2)
                                    )
                                )
                            )
                        )
                    )
                ELSE NULL
            END AS city_distance_km
        FROM public.cities_spain c
        WHERE NOT v_use_geo_box
           OR (
               c.latitude BETWEEN v_min_lat AND v_max_lat
               AND c.longitude BETWEEN v_min_lon AND v_max_lon
           )
    ),
    eligible_cities AS (
        SELECT
            nc.city_id,
            nc.city_name,
            nc.province,
            nc.city_distance_km
        FROM nearby_cities nc
        WHERE v_all_spain
           OR v_safe_radius_km IS NULL
           OR (nc.city_distance_km IS NOT NULL AND nc.city_distance_km <= v_safe_radius_km)
    ),
    filtered_candidates AS (
        SELECT
            p.id,
            p.full_name,
            p.bio,
            p.level,
            p.city_id,
            ec.city_name,
            ec.province,
            p.instruments,
            p.genres,
            p.media_urls,
            COALESCE(p.disciplines_profile, '[]'::jsonb) AS disciplines_profile,
            p.seeking_disciplines,
            p.last_active_at,
            ec.city_distance_km AS raw_distance_km
        FROM public.profiles p
        LEFT JOIN eligible_cities ec ON ec.city_id = p.city_id
        WHERE p.id <> v_user_id
          AND (
              v_all_spain
              OR ec.city_id IS NOT NULL
          )
          AND (
              v_browse_all
              OR (
                  p.discipline_tokens && v_user_seek_tokens
                  AND p.seeking_tokens && v_user_offer_tokens
                  -- Dirección 1 (Usuario -> Candidato): el candidato encaja con al menos una preferencia de v_user_seeking
                  AND EXISTS (
                      SELECT 1
                      FROM jsonb_array_elements(v_user_seeking) AS user_seek_crit
                      WHERE public.profile_matches_discipline_criterion(
                          p.disciplines_profile,
                          p.instruments,
                          p.level,
                          user_seek_crit
                      )
                  )
                  -- Dirección 2 (Candidato -> Usuario): el usuario encaja con al menos una preferencia de p.seeking_disciplines
                  AND p.seeking_disciplines IS NOT NULL
                  AND jsonb_typeof(p.seeking_disciplines) = 'array'
                  AND jsonb_array_length(p.seeking_disciplines) > 0
                  AND EXISTS (
                      SELECT 1
                      FROM jsonb_array_elements(p.seeking_disciplines) AS cand_seek_crit
                      WHERE public.profile_matches_discipline_criterion(
                          v_user_disciplines,
                          v_user_instruments,
                          v_user_level,
                          cand_seek_crit
                      )
                  )
              )
          )
          -- Filtros opcionales adicionales del panel lateral
          AND (
              p_instruments IS NULL
              OR cardinality(p_instruments) = 0
              OR p.instruments && p_instruments
          )
          AND (
              p_genres IS NULL
              OR cardinality(p_genres) = 0
              OR p.genres && p_genres
          )
          AND (
              NOT v_has_disciplines_filter
              OR (
                  p.discipline_tokens && v_filter_tokens
                  AND EXISTS (
                      SELECT 1
                      FROM jsonb_array_elements(p_disciplines) AS filt_crit
                      WHERE public.profile_matches_discipline_criterion(
                          p.disciplines_profile,
                          p.instruments,
                          p.level,
                          filt_crit
                      )
                  )
              )
          )
          AND (
              v_clean_level IS NULL
              OR p.level::text = v_clean_level
              OR (
                  v_clean_level IN ('Avanzado', 'Avanzado/Profesional', 'Profesional')
                  AND p.level::text IN ('Avanzado', 'Profesional')
              )
              OR (
                  jsonb_typeof(p.disciplines_profile) = 'array'
                  AND EXISTS (
                      SELECT 1
                      FROM jsonb_array_elements(p.disciplines_profile) AS d_elem
                      WHERE d_elem->>'level' = v_clean_level
                         OR (
                             v_clean_level IN ('Avanzado', 'Avanzado/Profesional', 'Profesional')
                             AND d_elem->>'level' IN ('Avanzado', 'Avanzado/Profesional', 'Profesional')
                         )
                  )
              )
          )
          AND NOT EXISTS (
              SELECT 1
              FROM public.swipes s
              WHERE s.swiper_id = v_user_id
                AND s.swiped_id = p.id
          )
          AND NOT EXISTS (
              SELECT 1
              FROM public.user_blocks ub
              WHERE (ub.blocker_id = v_user_id AND ub.blocked_id = p.id)
                 OR (ub.blocker_id = p.id AND ub.blocked_id = v_user_id)
          )
    ),
    scored_candidates AS (
        SELECT
            fc.id,
            fc.full_name,
            fc.bio,
            fc.level,
            fc.city_id,
            fc.city_name,
            fc.province,
            fc.instruments,
            fc.genres,
            fc.media_urls,
            fc.disciplines_profile,
            fc.last_active_at,
            fc.raw_distance_km,
            (
                CASE
                    WHEN cardinality(v_user_seek_tokens) > 0
                         AND v_user_seeking IS NOT NULL
                         AND jsonb_typeof(v_user_seeking) = 'array'
                         AND jsonb_array_length(v_user_seeking) > 0 THEN
                        (
                            SELECT COUNT(*)::INT
                            FROM jsonb_array_elements(v_user_seeking) AS seek_crit
                            WHERE public.profile_matches_discipline_criterion(
                                fc.disciplines_profile,
                                fc.instruments,
                                fc.level,
                                seek_crit
                            )
                        )
                    ELSE 0
                END +
                CASE
                    WHEN cardinality(v_user_offer_tokens) > 0
                         AND fc.seeking_disciplines IS NOT NULL
                         AND jsonb_typeof(fc.seeking_disciplines) = 'array'
                         AND jsonb_array_length(fc.seeking_disciplines) > 0 THEN
                        (
                            SELECT COUNT(*)::INT
                            FROM jsonb_array_elements(fc.seeking_disciplines) AS cand_seek_crit
                            WHERE public.profile_matches_discipline_criterion(
                                v_user_disciplines,
                                v_user_instruments,
                                v_user_level,
                                cand_seek_crit
                            )
                        )
                    ELSE 0
                END
            ) AS affinity_score
        FROM filtered_candidates fc
    )
    SELECT
        sc.id,
        sc.full_name,
        sc.bio,
        sc.level,
        sc.city_id,
        sc.city_name,
        sc.province,
        sc.instruments,
        sc.genres,
        sc.media_urls,
        sc.disciplines_profile,
        CASE
            WHEN sc.raw_distance_km IS NOT NULL
                THEN ROUND(sc.raw_distance_km::numeric, 1)
            ELSE NULL::numeric(6, 1)
        END AS distance_km
    FROM scored_candidates sc
    ORDER BY
        (CASE WHEN sc.affinity_score > 0 THEN 0 ELSE 1 END) ASC,
        sc.affinity_score DESC,
        sc.raw_distance_km ASC NULLS LAST,
        sc.last_active_at DESC,
        sc.id ASC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 10), 50));
END;
$$;

-- 3.3c. Presencia escalable (`last_active_at`) sin canal global y paginación keyset de Straiks
CREATE OR REPLACE FUNCTION public.touch_own_last_active()
RETURNS VOID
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

    UPDATE public.profiles
    SET last_active_at = NOW()
    WHERE id = v_uid
      AND (last_active_at IS NULL OR last_active_at < NOW() - INTERVAL '60 seconds');
END;
$$;

CREATE OR REPLACE FUNCTION public.get_match_partners_activity(
    p_partner_ids UUID[]
)
RETURNS TABLE (
    user_id UUID,
    last_active_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_capped_ids UUID[];
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF p_partner_ids IS NULL OR cardinality(p_partner_ids) = 0 THEN
        RETURN;
    END IF;

    v_capped_ids := p_partner_ids[1:LEAST(cardinality(p_partner_ids), 100)];

    RETURN QUERY
    SELECT
        p.id AS user_id,
        p.last_active_at
    FROM public.profiles p
    WHERE p.id = ANY(v_capped_ids)
      AND EXISTS (
          SELECT 1
          FROM public.matches m
          WHERE (
              (m.user1_id = v_uid AND m.user2_id = p.id)
              OR (m.user2_id = v_uid AND m.user1_id = p.id)
          )
            AND NOT EXISTS (
                SELECT 1
                FROM public.user_blocks ub
                WHERE (ub.blocker_id = v_uid AND ub.blocked_id = p.id)
                   OR (ub.blocker_id = p.id AND ub.blocked_id = v_uid)
            )
      );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_own_matches_paginated(
    p_limit INT DEFAULT 25,
    p_cursor_created_at TIMESTAMPTZ DEFAULT NULL,
    p_cursor_id UUID DEFAULT NULL
)
RETURNS TABLE (
    match_id UUID,
    user1_id UUID,
    user2_id UUID,
    created_at TIMESTAMPTZ,
    partner_id UUID,
    partner_full_name TEXT,
    partner_bio TEXT,
    partner_level public.skill_level,
    partner_city_id INT,
    partner_city_name TEXT,
    partner_province TEXT,
    partner_instruments public.instrument_type[],
    partner_genres public.genre_type[],
    partner_media_urls JSONB,
    partner_disciplines_profile JSONB,
    partner_updated_at TIMESTAMPTZ,
    partner_last_active_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_safe_limit INT := GREATEST(1, LEAST(COALESCE(p_limit, 25), 51));
    v_cursor_id UUID := COALESCE(p_cursor_id, '00000000-0000-0000-0000-000000000000'::uuid);
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    RETURN QUERY
    WITH user_matches AS (
        SELECT m.id, m.user1_id, m.user2_id, m.created_at, m.user2_id AS partner_uid
        FROM public.matches m
        WHERE m.user1_id = v_uid
          AND (
              p_cursor_created_at IS NULL
              OR (m.created_at, m.id) < (p_cursor_created_at, v_cursor_id)
          )
        UNION ALL
        SELECT m.id, m.user1_id, m.user2_id, m.created_at, m.user1_id AS partner_uid
        FROM public.matches m
        WHERE m.user2_id = v_uid
          AND (
              p_cursor_created_at IS NULL
              OR (m.created_at, m.id) < (p_cursor_created_at, v_cursor_id)
          )
    )
    SELECT
        um.id AS match_id,
        um.user1_id,
        um.user2_id,
        um.created_at,
        p.id AS partner_id,
        p.full_name AS partner_full_name,
        p.bio AS partner_bio,
        p.level AS partner_level,
        p.city_id AS partner_city_id,
        c.name AS partner_city_name,
        c.province AS partner_province,
        p.instruments AS partner_instruments,
        p.genres AS partner_genres,
        p.media_urls AS partner_media_urls,
        COALESCE(p.disciplines_profile, '[]'::jsonb) AS partner_disciplines_profile,
        p.updated_at AS partner_updated_at,
        p.last_active_at AS partner_last_active_at
    FROM user_matches um
    JOIN public.profiles p ON p.id = um.partner_uid
    LEFT JOIN public.cities_spain c ON c.id = p.city_id
    WHERE NOT EXISTS (
        SELECT 1
        FROM public.user_blocks ub
        WHERE (ub.blocker_id = v_uid AND ub.blocked_id = um.partner_uid)
           OR (ub.blocker_id = um.partner_uid AND ub.blocked_id = v_uid)
    )
    ORDER BY um.created_at DESC, um.id DESC
    LIMIT v_safe_limit;
END;
$$;

-- 3.4. RPC delete_own_account: Eliminación definitiva de la cuenta propia (CASCADE)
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

-- ============================================================================
-- 4. SEGURIDAD ROW LEVEL SECURITY (RLS) Y PERMISOS DE COLUMNA EN TABLAS PRINCIPALES
-- ============================================================================

ALTER TABLE public.cities_spain ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.swipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Políticas cities_spain (lectura pública/autenticada; inserciones solo vía RPC validada)
DROP POLICY IF EXISTS "Cities readable by everyone" ON public.cities_spain;
CREATE POLICY "Cities readable by everyone"
    ON public.cities_spain FOR SELECT
    TO anon, authenticated
    USING (true);

REVOKE INSERT, UPDATE, DELETE ON TABLE public.cities_spain FROM anon, authenticated;
GRANT SELECT ON TABLE public.cities_spain TO anon, authenticated;

-- Políticas profiles (visibles para autenticados sin bloqueo bidireccional; editables solo por su dueño)
DROP POLICY IF EXISTS "Profiles viewable by authenticated users" ON public.profiles;
CREATE POLICY "Profiles viewable by authenticated users"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (
        (SELECT auth.uid()) = id
        OR NOT EXISTS (
            SELECT 1 FROM public.user_blocks ub
            WHERE (ub.blocker_id = (SELECT auth.uid()) AND ub.blocked_id = profiles.id)
               OR (ub.blocker_id = profiles.id AND ub.blocked_id = (SELECT auth.uid()))
        )
    );

-- Protección estricta a nivel de columna sobre public.profiles:
-- Los datos privados y desbloqueables (`favorite_photo_url`, `proud_photo_url`,
-- `proud_photo_caption`, `favorite_cultural_work`, `external_contacts`, `seeking_disciplines`,
-- `discipline_tokens` y `seeking_tokens`) NO son legibles mediante SELECT directo ni PostgREST.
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
    updated_at,
    last_active_at
) ON TABLE public.profiles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.profiles TO authenticated;

-- RPC segura para que el usuario autenticado lea únicamente sus propios campos privados/desbloqueables en el editor de perfil
CREATE OR REPLACE FUNCTION public.get_own_private_profile_data()
RETURNS TABLE (
    favorite_photo_url TEXT,
    proud_photo_url TEXT,
    proud_photo_caption TEXT,
    favorite_cultural_work JSONB,
    external_contacts JSONB,
    seeking_disciplines JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    RETURN QUERY
    SELECT
        p.favorite_photo_url,
        p.proud_photo_url,
        p.proud_photo_caption,
        p.favorite_cultural_work,
        p.external_contacts,
        COALESCE(p.seeking_disciplines, '[]'::jsonb) AS seeking_disciplines
    FROM public.profiles p
    WHERE p.id = v_uid;
END;
$$;

-- Limpieza de RPC redundante sustituida por get_own_private_profile_data()
DROP FUNCTION IF EXISTS public.get_own_external_contacts();

-- RPC segura para guardar/actualizar el perfil propio completo (incluyendo campos privados y desbloqueables)
-- sin conceder SELECT a nivel de columna sobre external_contacts, fotos desbloqueables ni seeking_disciplines.
-- Evita el error PostgreSQL 42501 ("permission denied for table profiles") que ocurre cuando PostgREST
-- genera INSERT ... ON CONFLICT (id) DO UPDATE SET col = EXCLUDED.col sobre columnas sin permiso SELECT.
CREATE OR REPLACE FUNCTION public.upsert_own_profile(
    p_full_name TEXT,
    p_bio TEXT DEFAULT '',
    p_level public.skill_level DEFAULT NULL,
    p_city_id INT DEFAULT NULL,
    p_instruments public.instrument_type[] DEFAULT '{}'::public.instrument_type[],
    p_genres public.genre_type[] DEFAULT '{}'::public.genre_type[],
    p_media_urls JSONB DEFAULT '[]'::jsonb,
    p_favorite_photo_url TEXT DEFAULT NULL,
    p_proud_photo_url TEXT DEFAULT NULL,
    p_proud_photo_caption TEXT DEFAULT NULL,
    p_favorite_cultural_work JSONB DEFAULT NULL,
    p_external_contacts JSONB DEFAULT NULL,
    p_disciplines_profile JSONB DEFAULT '[]'::jsonb,
    p_seeking_disciplines JSONB DEFAULT '[]'::jsonb
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_full_name TEXT := btrim(COALESCE(p_full_name, ''));
    v_bio TEXT := btrim(COALESCE(p_bio, ''));
    v_favorite_photo_url TEXT := NULLIF(btrim(COALESCE(p_favorite_photo_url, '')), '');
    v_proud_photo_url TEXT := NULLIF(btrim(COALESCE(p_proud_photo_url, '')), '');
    v_proud_photo_caption TEXT := NULLIF(btrim(COALESCE(p_proud_photo_caption, '')), '');
    v_media_urls JSONB := COALESCE(p_media_urls, '[]'::jsonb);
    v_disciplines_profile JSONB := COALESCE(p_disciplines_profile, '[]'::jsonb);
    v_seeking_disciplines JSONB := COALESCE(p_seeking_disciplines, '[]'::jsonb);
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF v_full_name = '' THEN
        RAISE EXCEPTION 'El nombre no puede estar vacío.';
    END IF;

    IF p_city_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.cities_spain c WHERE c.id = p_city_id
    ) THEN
        RAISE EXCEPTION 'El municipio seleccionado no es válido.';
    END IF;

    IF jsonb_typeof(v_media_urls) <> 'array' THEN
        RAISE EXCEPTION 'media_urls debe ser un array JSON.';
    END IF;

    IF jsonb_typeof(v_disciplines_profile) <> 'array' THEN
        RAISE EXCEPTION 'disciplines_profile debe ser un array JSON.';
    END IF;

    IF jsonb_typeof(v_seeking_disciplines) <> 'array' THEN
        RAISE EXCEPTION 'seeking_disciplines debe ser un array JSON.';
    END IF;

    IF p_favorite_cultural_work IS NOT NULL AND jsonb_typeof(p_favorite_cultural_work) <> 'object' THEN
        RAISE EXCEPTION 'favorite_cultural_work debe ser un objeto JSON.';
    END IF;

    IF p_external_contacts IS NOT NULL AND jsonb_typeof(p_external_contacts) <> 'object' THEN
        RAISE EXCEPTION 'external_contacts debe ser un objeto JSON.';
    END IF;

    IF v_favorite_photo_url IS NOT NULL AND v_favorite_photo_url !~* '^https?://' THEN
        RAISE EXCEPTION 'La URL de favorite_photo_url debe comenzar por http:// o https://.';
    END IF;

    IF v_proud_photo_url IS NOT NULL AND v_proud_photo_url !~* '^https?://' THEN
        RAISE EXCEPTION 'La URL de proud_photo_url debe comenzar por http:// o https://.';
    END IF;

    INSERT INTO public.profiles (
        id,
        full_name,
        bio,
        level,
        city_id,
        instruments,
        genres,
        media_urls,
        favorite_photo_url,
        proud_photo_url,
        proud_photo_caption,
        favorite_cultural_work,
        external_contacts,
        disciplines_profile,
        seeking_disciplines,
        updated_at
    )
    VALUES (
        v_uid,
        v_full_name,
        v_bio,
        p_level,
        p_city_id,
        COALESCE(p_instruments, '{}'::public.instrument_type[]),
        COALESCE(p_genres, '{}'::public.genre_type[]),
        v_media_urls,
        v_favorite_photo_url,
        v_proud_photo_url,
        v_proud_photo_caption,
        p_favorite_cultural_work,
        p_external_contacts,
        v_disciplines_profile,
        v_seeking_disciplines,
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        bio = EXCLUDED.bio,
        level = EXCLUDED.level,
        city_id = EXCLUDED.city_id,
        instruments = EXCLUDED.instruments,
        genres = EXCLUDED.genres,
        media_urls = EXCLUDED.media_urls,
        favorite_photo_url = EXCLUDED.favorite_photo_url,
        proud_photo_url = EXCLUDED.proud_photo_url,
        proud_photo_caption = EXCLUDED.proud_photo_caption,
        favorite_cultural_work = EXCLUDED.favorite_cultural_work,
        external_contacts = EXCLUDED.external_contacts,
        disciplines_profile = EXCLUDED.disciplines_profile,
        seeking_disciplines = EXCLUDED.seeking_disciplines,
        updated_at = NOW();
END;
$$;

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
    ON public.profiles FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
    ON public.profiles FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = id)
    WITH CHECK ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "Users can delete own profile" ON public.profiles;
CREATE POLICY "Users can delete own profile"
    ON public.profiles FOR DELETE
    TO authenticated
    USING ((SELECT auth.uid()) = id);

-- Permisos explícitos de mínimo privilegio en swipes, matches y user_blocks
REVOKE ALL ON TABLE public.swipes FROM anon;
REVOKE DELETE ON TABLE public.swipes FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.swipes TO authenticated;

-- Políticas swipes
DROP POLICY IF EXISTS "Users can view own swipes" ON public.swipes;
CREATE POLICY "Users can view own swipes"
    ON public.swipes FOR SELECT
    TO authenticated
    USING ((SELECT auth.uid()) = swiper_id);

DROP POLICY IF EXISTS "Users can create own swipes" ON public.swipes;
CREATE POLICY "Users can create own swipes"
    ON public.swipes FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = swiper_id);

DROP POLICY IF EXISTS "Users can update own swipes" ON public.swipes;
CREATE POLICY "Users can update own swipes"
    ON public.swipes FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = swiper_id)
    WITH CHECK ((SELECT auth.uid()) = swiper_id);

-- matches: los Straiks solo se crean vía trigger SECURITY DEFINER handle_new_swipe
REVOKE ALL ON TABLE public.matches FROM anon;
REVOKE INSERT, UPDATE ON TABLE public.matches FROM authenticated;
GRANT SELECT, DELETE ON TABLE public.matches TO authenticated;
ALTER TABLE public.matches REPLICA IDENTITY FULL;

-- Políticas matches
DROP POLICY IF EXISTS "Users can view own matches" ON public.matches;
CREATE POLICY "Users can view own matches"
    ON public.matches FOR SELECT
    TO authenticated
    USING (
        ((SELECT auth.uid()) = user1_id OR (SELECT auth.uid()) = user2_id)
        AND NOT EXISTS (
            SELECT 1 FROM public.user_blocks ub
            WHERE (ub.blocker_id = matches.user1_id AND ub.blocked_id = matches.user2_id)
               OR (ub.blocker_id = matches.user2_id AND ub.blocked_id = matches.user1_id)
        )
    );

DROP POLICY IF EXISTS "Users can delete own matches" ON public.matches;
CREATE POLICY "Users can delete own matches"
    ON public.matches FOR DELETE
    TO authenticated
    USING ((SELECT auth.uid()) = user1_id OR (SELECT auth.uid()) = user2_id);

-- user_blocks: requerido tanto por consultas del cliente como por las subconsultas RLS de otras tablas
REVOKE ALL ON TABLE public.user_blocks FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_blocks TO authenticated;
ALTER TABLE public.user_blocks REPLICA IDENTITY FULL;

-- Políticas user_blocks
DROP POLICY IF EXISTS "Users can view blocks involving them" ON public.user_blocks;
CREATE POLICY "Users can view blocks involving them"
    ON public.user_blocks FOR SELECT
    TO authenticated
    USING ((SELECT auth.uid()) = blocker_id OR (SELECT auth.uid()) = blocked_id);

DROP POLICY IF EXISTS "Users can insert own user_blocks" ON public.user_blocks;
CREATE POLICY "Users can insert own user_blocks"
    ON public.user_blocks FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = blocker_id AND blocker_id <> blocked_id);

DROP POLICY IF EXISTS "Users can update own user_blocks" ON public.user_blocks;
CREATE POLICY "Users can update own user_blocks"
    ON public.user_blocks FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = blocker_id)
    WITH CHECK ((SELECT auth.uid()) = blocker_id AND blocker_id <> blocked_id);

DROP POLICY IF EXISTS "Users can delete own user_blocks" ON public.user_blocks;
CREATE POLICY "Users can delete own user_blocks"
    ON public.user_blocks FOR DELETE
    TO authenticated
    USING ((SELECT auth.uid()) = blocker_id);

-- RPC segura para consultar únicamente la lista de usuarios bloqueados por el propio usuario autenticado
-- (sin debilitar el aislamiento RLS de public.profiles ni revelar quién te ha bloqueado)
CREATE OR REPLACE FUNCTION public.get_own_blocked_users()
RETURNS TABLE (
    blocked_id UUID,
    full_name TEXT,
    created_at TIMESTAMP WITH TIME ZONE
)
LANGUAGE plpgsql
STABLE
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
    ORDER BY ub.created_at DESC
    LIMIT 500;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_own_blocked_users_paginated(
    p_limit INT DEFAULT 30,
    p_offset INT DEFAULT 0
)
RETURNS TABLE (
    blocked_id UUID,
    full_name TEXT,
    created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_safe_limit INT := GREATEST(1, LEAST(COALESCE(p_limit, 30), 101));
    v_safe_offset INT := GREATEST(0, COALESCE(p_offset, 0));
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
    ORDER BY ub.created_at DESC, ub.blocked_id ASC
    LIMIT v_safe_limit
    OFFSET v_safe_offset;
END;
$$;

-- ============================================================================
-- 5. BUCKET 'profile-media' EN SUPABASE STORAGE (SOLO VÍDEO/AUDIO) Y POLÍTICAS RLS
--    Todas las fotografías (galería y bóveda privada) se almacenan en Cloudflare R2
--    (bucket privado `red-social-fotografias`), nunca en Supabase Storage público.
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'profile-media',
    'profile-media',
    true,
    15728640,
    ARRAY[
        'video/mp4', 'video/webm', 'video/quicktime',
        'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/ogg', 'audio/aac', 'audio/mp4'
    ]
)
ON CONFLICT (id) DO UPDATE SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public read access for profile-media" ON storage.objects;
CREATE POLICY "Public read access for profile-media"
    ON storage.objects FOR SELECT
    TO public
    USING (bucket_id = 'profile-media');

DROP POLICY IF EXISTS "Authenticated users upload to own folder" ON storage.objects;
CREATE POLICY "Authenticated users upload to own folder"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'profile-media'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Authenticated users update own folder" ON storage.objects;
CREATE POLICY "Authenticated users update own folder"
    ON storage.objects FOR UPDATE
    TO authenticated
    USING (
        bucket_id = 'profile-media'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

DROP POLICY IF EXISTS "Authenticated users delete from own folder" ON storage.objects;
CREATE POLICY "Authenticated users delete from own folder"
    ON storage.objects FOR DELETE
    TO authenticated
    USING (
        bucket_id = 'profile-media'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );

-- ============================================================================
-- 6. EXPERIENCIA COMPARTIDA DE 5 ETAPAS POR STRAIK (AUTORITATIVA EN SERVIDOR)
-- ============================================================================

-- 6.1. Estado compartido y progreso de las 5 etapas por match_id
-- Las escrituras directas desde clientes están revocadas; toda mutación pasa por RPCs verificadas
CREATE TABLE IF NOT EXISTS public.straik_experiences (
    match_id UUID PRIMARY KEY REFERENCES public.matches(id) ON DELETE CASCADE,
    seed TEXT NOT NULL,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    current_stage SMALLINT NOT NULL DEFAULT 1 CHECK (current_stage BETWEEN 1 AND 5),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
    stage_results JSONB NOT NULL DEFAULT '{}'::jsonb,
    unlocked_rewards JSONB NOT NULL DEFAULT '[]'::jsonb,
    plan_ready_by JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.straik_experiences
    ADD COLUMN IF NOT EXISTS plan_ready_by JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_straik_experiences_status
    ON public.straik_experiences (status);
CREATE INDEX IF NOT EXISTS idx_straik_experiences_status_updated
    ON public.straik_experiences (status, updated_at DESC);

-- 6.2. Secretos privados por jugador y etapa (cifrados en reposo con AES-256 en encrypted_payload BYTEA)
CREATE TABLE IF NOT EXISTS public.straik_stage_secrets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
    stage_number SMALLINT NOT NULL CHECK (stage_number BETWEEN 1 AND 5),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    secret_payload JSONB NULL DEFAULT NULL,
    encrypted_payload BYTEA NULL,
    encryption_version SMALLINT NOT NULL DEFAULT 1,
    is_locked BOOLEAN NOT NULL DEFAULT FALSE,
    is_revealed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_straik_stage_secrets_pair UNIQUE (match_id, stage_number, user_id)
);

ALTER TABLE public.straik_stage_secrets
    ADD COLUMN IF NOT EXISTS encrypted_payload BYTEA NULL,
    ADD COLUMN IF NOT EXISTS encryption_version SMALLINT NOT NULL DEFAULT 1;

ALTER TABLE public.straik_stage_secrets
    ALTER COLUMN secret_payload DROP NOT NULL,
    ALTER COLUMN secret_payload SET DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_straik_stage_secrets_match_stage
    ON public.straik_stage_secrets (match_id, stage_number);
CREATE INDEX IF NOT EXISTS idx_straik_stage_secrets_user_id
    ON public.straik_stage_secrets (user_id);

-- Migración idempotente segura: cifra cualquier secreto histórico almacenado en texto plano JSONB y elimina el texto plano
DO $$
BEGIN
    UPDATE public.straik_stage_secrets
    SET encrypted_payload = private_security.encrypt_stage_secret(secret_payload),
        encryption_version = 1,
        secret_payload = NULL,
        updated_at = NOW()
    WHERE encrypted_payload IS NULL
      AND secret_payload IS NOT NULL;
END $$;

-- 6.3. Propuesta personalizada de plan por Straik concreto (match_id, author_user_id)
CREATE TABLE IF NOT EXISTS public.straik_plan_proposals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
    author_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    plan_text TEXT NOT NULL CHECK (char_length(trim(plan_text)) > 0 AND char_length(plan_text) <= 240),
    is_revealed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_straik_plan_proposals_pair UNIQUE (match_id, author_user_id)
);

CREATE INDEX IF NOT EXISTS idx_straik_plan_proposals_match
    ON public.straik_plan_proposals (match_id);
CREATE INDEX IF NOT EXISTS idx_straik_plan_proposals_author
    ON public.straik_plan_proposals (author_user_id);

-- 6.3b. Helpers internos de verificación de estado y recompensas en servidor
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

-- 6.3c. RPC autoritativa para inicializar una experiencia en Etapa 1 (idempotente)
CREATE OR REPLACE FUNCTION public.init_straik_experience(
    p_match_id UUID,
    p_seed TEXT,
    p_config JSONB
)
RETURNS public.straik_experiences
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_is_participant BOOLEAN;
    v_row public.straik_experiences;
    v_initial_stages JSONB := jsonb_build_object(
        '1', jsonb_build_object('stage', 1, 'outcome', 'pending', 'submitted_by', '{}'::jsonb, 'revealed', FALSE, 'score', 0, 'summary', NULL, 'completed_at', NULL),
        '2', jsonb_build_object('stage', 2, 'outcome', 'pending', 'submitted_by', '{}'::jsonb, 'revealed', FALSE, 'score', 0, 'summary', NULL, 'completed_at', NULL),
        '3', jsonb_build_object('stage', 3, 'outcome', 'pending', 'submitted_by', '{}'::jsonb, 'revealed', FALSE, 'score', 0, 'summary', NULL, 'completed_at', NULL),
        '4', jsonb_build_object('stage', 4, 'outcome', 'pending', 'submitted_by', '{}'::jsonb, 'revealed', FALSE, 'score', 0, 'summary', NULL, 'completed_at', NULL),
        '5', jsonb_build_object('stage', 5, 'outcome', 'pending', 'submitted_by', '{}'::jsonb, 'revealed', FALSE, 'score', 0, 'summary', NULL, 'completed_at', NULL)
    );
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.matches m
        WHERE m.id = p_match_id
          AND (m.user1_id = v_uid OR m.user2_id = v_uid)
          AND NOT EXISTS (
              SELECT 1 FROM public.user_blocks ub
              WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                 OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
          )
    ) INTO v_is_participant;

    IF NOT v_is_participant THEN
        RAISE EXCEPTION 'No autorizado para este Straik';
    END IF;

    INSERT INTO public.straik_experiences (
        match_id,
        seed,
        config,
        current_stage,
        status,
        stage_results,
        unlocked_rewards,
        plan_ready_by
    )
    VALUES (
        p_match_id,
        COALESCE(NULLIF(btrim(p_seed), ''), 'SF-' || upper(substr(replace(p_match_id::text, '-', ''), 1, 8))),
        CASE WHEN p_config IS NOT NULL AND jsonb_typeof(p_config) = 'object' THEN p_config ELSE '{}'::jsonb END,
        1,
        'active',
        v_initial_stages,
        '[]'::jsonb,
        '{}'::jsonb
    )
    ON CONFLICT (match_id) DO NOTHING;

    SELECT *
    INTO v_row
    FROM public.straik_experiences e
    WHERE e.match_id = p_match_id;

    RETURN v_row;
END;
$$;

-- 6.3d. RPC segura para guardar un secreto privado cifrado con AES-256 en servidor
-- Garantiza idempotencia en secretos ya bloqueados con payload idéntico y sincronización atómica en straik_experiences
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

-- 6.3e. RPC segura para leer únicamente los secretos propios descifrados en servidor
CREATE OR REPLACE FUNCTION public.get_own_straik_stage_secrets(
    p_match_id UUID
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

    RETURN QUERY
    SELECT
        s.match_id,
        s.stage_number,
        s.user_id,
        private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload) AS secret_payload,
        s.is_locked,
        s.is_revealed,
        s.updated_at
    FROM public.straik_stage_secrets s
    WHERE s.match_id = p_match_id
      AND s.user_id = v_uid
    ORDER BY s.stage_number ASC;
END;
$$;

-- 6.4. RPC endurecida para leer secretos revelados de una etapa (SIN p_allow_partial controlado por el cliente)
DROP FUNCTION IF EXISTS public.reveal_straik_stage(UUID, SMALLINT, BOOLEAN);
DROP FUNCTION IF EXISTS public.reveal_straik_stage(UUID, SMALLINT);

CREATE OR REPLACE FUNCTION public.reveal_straik_stage(
    p_match_id UUID,
    p_stage_number SMALLINT
)
RETURNS TABLE (
    user_id UUID,
    secret_payload JSONB,
    is_locked BOOLEAN,
    is_revealed BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private_security
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_exp public.straik_experiences;
    v_stage_completed BOOLEAN;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF p_stage_number < 1 OR p_stage_number > 5 THEN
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
    INTO v_exp
    FROM public.straik_experiences e
    WHERE e.match_id = p_match_id;

    IF v_exp.match_id IS NULL THEN
        RAISE EXCEPTION 'Experiencia del Straik no encontrada';
    END IF;

    -- Solo se devuelven secretos del compañero cuando el servidor ya ha verificado y completado la etapa
    v_stage_completed := public.is_straik_stage_completed(v_exp.stage_results, p_stage_number);

    RETURN QUERY
    SELECT
        s.user_id,
        private_security.decrypt_stage_secret(s.encrypted_payload, s.secret_payload) AS secret_payload,
        s.is_locked,
        s.is_revealed
    FROM public.straik_stage_secrets s
    WHERE s.match_id = p_match_id
      AND s.stage_number = p_stage_number
      AND (
          s.user_id = v_uid
          OR (v_stage_completed AND s.is_revealed = TRUE)
      );
END;
$$;

-- 6.5. RPC endurecida para revelar y consultar propuestas de plan solo tras completar legítimamente las Etapas 1..4
CREATE OR REPLACE FUNCTION public.reveal_straik_plan_proposals(
    p_match_id UUID
)
RETURNS TABLE (
    match_id UUID,
    author_user_id UUID,
    plan_text TEXT,
    is_revealed BOOLEAN,
    updated_at TIMESTAMPTZ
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

-- 6.5a. RPC segura para leer las recompensas progresivas del perfil del compañero (Etapas 1, 2, 3 y 5)
-- Solo entrega los campos de las etapas realmente completadas en servidor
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

-- 6.5b. Limpieza de RPC redundante sustituida por get_straik_unlocked_profile_rewards(UUID)
DROP FUNCTION IF EXISTS public.get_straik_unlocked_contacts(UUID);

-- 6.5c. RPC atómica para marcar `plan_ready_by[auth.uid()] = true` (verificando que realmente guardó su propuesta)
CREATE OR REPLACE FUNCTION public.mark_straik_plan_ready(
    p_match_id UUID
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

    IF NOT EXISTS (
        SELECT 1
        FROM public.straik_plan_proposals p
        WHERE p.match_id = p_match_id
          AND p.author_user_id = v_uid
    ) THEN
        RAISE EXCEPTION 'Debes guardar primero tu propuesta de plan';
    END IF;

    UPDATE public.straik_experiences e
    SET plan_ready_by = COALESCE(e.plan_ready_by, '{}'::jsonb) || jsonb_build_object(v_uid::text, TRUE),
        updated_at = NOW()
    WHERE e.match_id = p_match_id
    RETURNING * INTO v_row;

    IF v_row.match_id IS NULL THEN
        RAISE EXCEPTION 'Experiencia del Straik no encontrada';
    END IF;

    RETURN v_row;
END;
$$;

-- 6.5d. RPC endurecida para actualizar ÚNICAMENTE el estado en curso de la etapa activa.
-- NUNCA permite marcar `revealed = true`, asignar `outcome`, otorgar recompensas ni finalizar etapas.
DROP FUNCTION IF EXISTS public.patch_straik_stage_result(UUID, SMALLINT, JSONB, JSONB, BOOLEAN);
DROP FUNCTION IF EXISTS public.patch_straik_stage_result(UUID, SMALLINT, JSONB);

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

-- 6.5d-bis. RPC autoritativa en servidor para resolver rondas de Asociación de imágenes y palabras (Etapas 2, 4 y 5)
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

-- 6.5d-ter. RPC autoritativa en servidor para resolver turnos de El impostor (Etapas 3, 4 y 5)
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

-- 6.5e. RPC autoritativa para completar y revelar las Etapas 1 a 5 tras final real de partida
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

-- 6.5e-bis. RPC autoritativa para cierre por abandono consensuado entre los 2 jugadores (Etapas 1 a 5 durante partida activa)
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

-- 6.5f. RPC 100% autoritativa en servidor para resolver la votación de Etapas 4 y 5 y abrir la partida del minijuego ganador (`playing_winner`)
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

-- 6.5g. RPC endurecida para avanzar `current_stage` estrictamente de 1 en 1 y solo si la etapa actual está completada en servidor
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

    -- Idempotencia segura si ya avanzó previamente o ya está completada
    IF v_row.status = 'completed' OR v_row.current_stage > p_from_stage THEN
        RETURN v_row;
    END IF;

    -- Impedir saltarse etapas (ej. enviar p_from_stage=5 estando en Etapa 1)
    IF v_row.current_stage <> p_from_stage THEN
        RAISE EXCEPTION 'No puedes avanzar desde la Etapa % cuando la etapa actual es %', p_from_stage, v_row.current_stage;
    END IF;

    -- Exigir finalización verificada en servidor de la etapa actual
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

-- 6.6. RLS estricta y revocación de escrituras directas sobre straik_experiences y straik_stage_secrets
ALTER TABLE public.straik_experiences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.straik_stage_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.straik_plan_proposals ENABLE ROW LEVEL SECURITY;

-- straik_experiences: SOLO lectura para participantes sin bloqueo; mutaciones exclusivamente vía RPCs SECURITY DEFINER
REVOKE ALL ON TABLE public.straik_experiences FROM anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.straik_experiences FROM anon, authenticated;
GRANT SELECT ON TABLE public.straik_experiences TO authenticated;

DROP POLICY IF EXISTS "Match participants can read straik experiences" ON public.straik_experiences;
CREATE POLICY "Match participants can read straik experiences"
    ON public.straik_experiences FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_experiences.match_id
              AND (m.user1_id = (SELECT auth.uid()) OR m.user2_id = (SELECT auth.uid()))
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    );

DROP POLICY IF EXISTS "Match participants can insert straik experiences" ON public.straik_experiences;
DROP POLICY IF EXISTS "Match participants can update straik experiences" ON public.straik_experiences;

-- straik_stage_secrets: acceso directo bloqueado por completo; lectura/escritura cifrada únicamente vía RPCs SECURITY DEFINER
REVOKE ALL ON TABLE public.straik_stage_secrets FROM anon, authenticated;

DROP POLICY IF EXISTS "Users read own secrets or revealed partner secrets" ON public.straik_stage_secrets;
DROP POLICY IF EXISTS "Users insert own straik secrets" ON public.straik_stage_secrets;
DROP POLICY IF EXISTS "Users update own straik secrets" ON public.straik_stage_secrets;
DROP POLICY IF EXISTS "Users delete own straik secrets" ON public.straik_stage_secrets;

-- Propuestas personalizadas de plan por Straik: privadas hasta is_revealed = TRUE (tras Etapa 4 verificada) y sin bloqueo
REVOKE ALL ON TABLE public.straik_plan_proposals FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.straik_plan_proposals TO authenticated;

DROP POLICY IF EXISTS "Users read own plan or revealed partner plan" ON public.straik_plan_proposals;
CREATE POLICY "Users read own plan or revealed partner plan"
    ON public.straik_plan_proposals FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_plan_proposals.match_id
              AND (m.user1_id = (SELECT auth.uid()) OR m.user2_id = (SELECT auth.uid()))
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
        AND (
            (SELECT auth.uid()) = author_user_id
            OR is_revealed = TRUE
        )
    );

DROP POLICY IF EXISTS "Users insert own straik plan proposal" ON public.straik_plan_proposals;
CREATE POLICY "Users insert own straik plan proposal"
    ON public.straik_plan_proposals FOR INSERT
    TO authenticated
    WITH CHECK (
        (SELECT auth.uid()) = author_user_id
        AND is_revealed = FALSE
        AND EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_plan_proposals.match_id
              AND (m.user1_id = (SELECT auth.uid()) OR m.user2_id = (SELECT auth.uid()))
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    );

DROP POLICY IF EXISTS "Users update own straik plan proposal" ON public.straik_plan_proposals;
CREATE POLICY "Users update own straik plan proposal"
    ON public.straik_plan_proposals FOR UPDATE
    TO authenticated
    USING (
        (SELECT auth.uid()) = author_user_id
        AND is_revealed = FALSE
        AND EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_plan_proposals.match_id
              AND (m.user1_id = (SELECT auth.uid()) OR m.user2_id = (SELECT auth.uid()))
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    )
    WITH CHECK (
        (SELECT auth.uid()) = author_user_id
        AND is_revealed = FALSE
        AND EXISTS (
            SELECT 1 FROM public.matches m
            WHERE m.id = straik_plan_proposals.match_id
              AND (m.user1_id = (SELECT auth.uid()) OR m.user2_id = (SELECT auth.uid()))
              AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks ub
                  WHERE (ub.blocker_id = m.user1_id AND ub.blocked_id = m.user2_id)
                     OR (ub.blocker_id = m.user2_id AND ub.blocked_id = m.user1_id)
              )
        )
    );

DROP POLICY IF EXISTS "Users delete own straik plan proposal" ON public.straik_plan_proposals;
CREATE POLICY "Users delete own straik plan proposal"
    ON public.straik_plan_proposals FOR DELETE
    TO authenticated
    USING ((SELECT auth.uid()) = author_user_id AND is_revealed = FALSE);

-- ============================================================================
-- 7. PERMISOS RPC Y PUBLICACIÓN REALTIME
-- ============================================================================

REVOKE ALL ON FUNCTION public.search_cities_spain(TEXT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_cities_spain(TEXT, INT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.upsert_spain_municipality(TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_spain_municipality(TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION) TO authenticated;

REVOKE ALL ON FUNCTION public.get_own_private_profile_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_own_private_profile_data() TO authenticated;

REVOKE ALL ON FUNCTION public.upsert_own_profile(
    TEXT,
    TEXT,
    public.skill_level,
    INT,
    public.instrument_type[],
    public.genre_type[],
    JSONB,
    TEXT,
    TEXT,
    TEXT,
    JSONB,
    JSONB,
    JSONB,
    JSONB
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_own_profile(
    TEXT,
    TEXT,
    public.skill_level,
    INT,
    public.instrument_type[],
    public.genre_type[],
    JSONB,
    TEXT,
    TEXT,
    TEXT,
    JSONB,
    JSONB,
    JSONB,
    JSONB
) TO authenticated;

REVOKE ALL ON FUNCTION public.get_straik_unlocked_profile_rewards(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_straik_unlocked_profile_rewards(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.init_straik_experience(UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.init_straik_experience(UUID, TEXT, JSONB) TO authenticated;

REVOKE ALL ON FUNCTION public.save_straik_stage_secret(UUID, SMALLINT, JSONB, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_straik_stage_secret(UUID, SMALLINT, JSONB, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.get_own_straik_stage_secrets(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_own_straik_stage_secrets(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.mark_straik_plan_ready(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_straik_plan_ready(UUID) TO authenticated;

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

REVOKE ALL ON FUNCTION public.advance_straik_stage(UUID, SMALLINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_straik_stage(UUID, SMALLINT) TO authenticated;

REVOKE ALL ON FUNCTION public.is_straik_stage_completed(JSONB, SMALLINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_straik_stage_completed(JSONB, SMALLINT) TO authenticated;

REVOKE ALL ON FUNCTION public.is_straik_stage_completed(JSONB, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_straik_stage_completed(JSONB, INT) TO authenticated;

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

REVOKE ALL ON FUNCTION public.get_discovery_feed(
    DOUBLE PRECISION,
    INT,
    public.instrument_type[],
    public.genre_type[],
    JSONB,
    TEXT,
    BOOLEAN,
    BOOLEAN
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_discovery_feed(
    DOUBLE PRECISION,
    INT,
    public.instrument_type[],
    public.genre_type[],
    JSONB,
    TEXT,
    BOOLEAN,
    BOOLEAN
) TO authenticated;

REVOKE ALL ON FUNCTION public.delete_own_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_own_account() TO authenticated;

REVOKE ALL ON FUNCTION public.reveal_straik_stage(UUID, SMALLINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reveal_straik_stage(UUID, SMALLINT) TO authenticated;

REVOKE ALL ON FUNCTION public.reveal_straik_plan_proposals(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reveal_straik_plan_proposals(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.immutable_unaccent(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.immutable_unaccent(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.extract_discipline_index_tokens(JSONB, public.instrument_type[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.extract_discipline_index_tokens(JSONB, public.instrument_type[]) TO authenticated;

REVOKE ALL ON FUNCTION public.touch_own_last_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.touch_own_last_active() TO authenticated;

REVOKE ALL ON FUNCTION public.get_match_partners_activity(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_match_partners_activity(UUID[]) TO authenticated;

REVOKE ALL ON FUNCTION public.get_own_matches_paginated(INT, TIMESTAMPTZ, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_own_matches_paginated(INT, TIMESTAMPTZ, UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.get_own_blocked_users_paginated(INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_own_blocked_users_paginated(INT, INT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_own_blocked_users() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_own_blocked_users() TO authenticated;

REVOKE ALL ON FUNCTION public.unmatch_straik(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unmatch_straik(UUID) TO authenticated;

-- Habilitar Realtime de forma idempotente exclusivamente para Straiks, bloqueos y experiencias de 5 etapas
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'matches'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.matches;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'user_blocks'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.user_blocks;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'straik_experiences'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.straik_experiences;
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';
