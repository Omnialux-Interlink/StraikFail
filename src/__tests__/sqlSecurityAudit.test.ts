import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

const ROOT_DIR = process.cwd();
const SCHEMA_SQL = fs.readFileSync(
  path.join(ROOT_DIR, 'supabase_schema.sql'),
  'utf8'
);
const MIGRATION_SQL = fs.readFileSync(
  path.join(
    ROOT_DIR,
    'supabase/migrations/20260501_security_hardening_and_cities.sql'
  ),
  'utf8'
);

const SQL_ARTIFACTS = [
  { name: 'supabase_schema.sql', content: SCHEMA_SQL },
  {
    name: 'supabase/migrations/20260501_security_hardening_and_cities.sql',
    content: MIGRATION_SQL,
  },
];

describe('Invariantes de seguridad y catálogo en SQL de Supabase', () => {
  for (const artifact of SQL_ARTIFACTS) {
    describe(artifact.name, () => {
      it('elimina p_allow_partial de reveal_straik_stage y exige comprobación real en servidor', () => {
        expect(artifact.content).not.toMatch(/p_allow_partial\s+BOOLEAN\s+DEFAULT/i);
        expect(artifact.content).toMatch(
          /CREATE OR REPLACE FUNCTION public\.reveal_straik_stage\(\s*p_match_id UUID,\s*p_stage_number SMALLINT\s*\)/i
        );
        expect(artifact.content).toMatch(
          /DROP FUNCTION IF EXISTS public\.reveal_straik_stage\(UUID, SMALLINT, BOOLEAN\)/i
        );
      });

      it('revoca escritura directa del cliente en straik_experiences y obliga a usar RPCs autoritativas', () => {
        expect(artifact.content).toMatch(
          /REVOKE INSERT, UPDATE, DELETE ON (?:TABLE )?public\.straik_experiences FROM anon, authenticated/i
        );
        expect(artifact.content).toMatch(
          /CREATE OR REPLACE FUNCTION public\.complete_straik_stage/i
        );
        expect(artifact.content).toMatch(
          /CREATE OR REPLACE FUNCTION public\.resolve_shared_choice_stage/i
        );
        expect(artifact.content).toMatch(
          /CREATE OR REPLACE FUNCTION public\.advance_straik_stage/i
        );
      });

      it('cifra secretos en reposo con pgcrypto AES-256 en esquema private_security no expuesto y revoca acceso directo', () => {
        expect(artifact.content).toMatch(
          /CREATE EXTENSION IF NOT EXISTS "?pgcrypto"?/i
        );
        expect(artifact.content).toMatch(/CREATE SCHEMA IF NOT EXISTS private_security/i);
        expect(artifact.content).toMatch(
          /REVOKE ALL ON SCHEMA private_security FROM PUBLIC, anon, authenticated/i
        );
        expect(artifact.content).toMatch(/pgp_sym_encrypt/i);
        expect(artifact.content).toMatch(/pgp_sym_decrypt/i);
        expect(artifact.content).toMatch(/cipher-algo=aes256/i);
        expect(artifact.content).toMatch(
          /REVOKE ALL ON (?:TABLE )?public\.straik_stage_secrets FROM anon, authenticated/i
        );
      });

      it('protege columnas privadas y recompensas en public.profiles mediante permisos de columna y RPCs', () => {
        expect(artifact.content).toMatch(
          /REVOKE SELECT ON (?:TABLE )?public\.profiles FROM anon, authenticated/i
        );
        expect(artifact.content).toMatch(
          /CREATE OR REPLACE FUNCTION public\.get_own_private_profile_data\(\)/i
        );
        expect(artifact.content).toMatch(
          /CREATE OR REPLACE FUNCTION public\.get_straik_unlocked_profile_rewards/i
        );

        const grantMatch = artifact.content.match(
          /GRANT SELECT\s*\(([^)]+)\)\s*ON (?:TABLE )?public\.profiles TO authenticated/i
        );
        expect(grantMatch).not.toBeNull();
        const grantedCols = grantMatch?.[1] ?? '';
        expect(grantedCols).not.toMatch(/favorite_photo_url/i);
        expect(grantedCols).not.toMatch(/proud_photo_url/i);
        expect(grantedCols).not.toMatch(/proud_photo_caption/i);
        expect(grantedCols).not.toMatch(/favorite_cultural_work/i);
        expect(grantedCols).not.toMatch(/external_contacts/i);
        expect(grantedCols).not.toMatch(/seeking_disciplines/i);
      });

      it('excluye seeking_disciplines del output de get_discovery_feed y soporta perfiles sin coordenadas en Toda España', () => {
        const feedFnMatch = artifact.content.match(
          /CREATE OR REPLACE FUNCTION public\.get_discovery_feed\([\s\S]*?RETURNS TABLE\s*\(([\s\S]*?)\)\s*LANGUAGE plpgsql/i
        );
        expect(feedFnMatch).not.toBeNull();
        const returnsCols = feedFnMatch?.[1] ?? '';
        expect(returnsCols).not.toMatch(/seeking_disciplines/i);
        expect(artifact.content).toMatch(/LEFT JOIN public\.cities_spain c ON c\.id = p\.city_id/i);
      });

      it('siembra 150+ municipios españoles incluyendo capitales, Ceuta y Melilla, y añade búsqueda y alta validada', () => {
        expect(artifact.content).toMatch(
          /CREATE OR REPLACE FUNCTION public\.search_cities_spain/i
        );
        expect(artifact.content).toMatch(
          /CREATE OR REPLACE FUNCTION public\.upsert_spain_municipality/i
        );

        const cityTupleMatches = artifact.content.match(
          /\(\s*'[^']+',\s*'[^']+',\s*[0-9]{2}\.[0-9]+,\s*-?[0-9]{1,2}\.[0-9]+\s*\)/g
        );
        expect(cityTupleMatches?.length ?? 0).toBeGreaterThanOrEqual(150);

        for (const requiredCity of [
          'Madrid',
          'Barcelona',
          'Valencia',
          'Sevilla',
          'Zaragoza',
          'Ceuta',
          'Melilla',
          'Las Palmas de Gran Canaria',
          'Santa Cruz de Tenerife',
          'Palma de Mallorca',
        ]) {
          expect(artifact.content).toContain(`'${requiredCity}'`);
        }
      });
    });
  }
});

describe('Soporte de Supabase Vault, rotación de claves y verificación de seguridad SQL', () => {
  const VAULT_MIGRATION_PATH = path.join(
    ROOT_DIR,
    'supabase/migrations/20260502_vault_and_key_rotation.sql'
  );
  const VERIFY_SECURITY_PATH = path.join(ROOT_DIR, 'supabase/verify_security.sql');
  const README_PATH = path.join(ROOT_DIR, 'README.md');

  const VAULT_MIGRATION_SQL = fs.readFileSync(VAULT_MIGRATION_PATH, 'utf8');
  const VERIFY_SECURITY_SQL = fs.readFileSync(VERIFY_SECURITY_PATH, 'utf8');
  const README_MD = fs.readFileSync(README_PATH, 'utf8');

  const VAULT_ARTIFACTS = [
    { name: 'supabase_schema.sql', content: SCHEMA_SQL },
    {
      name: 'supabase/migrations/20260502_vault_and_key_rotation.sql',
      content: VAULT_MIGRATION_SQL,
    },
  ];

  for (const artifact of VAULT_ARTIFACTS) {
    describe(artifact.name, () => {
      it('consulta de forma segura vault.decrypted_secrets con prioridad para straik_secrets_encryption_key', () => {
        expect(artifact.content).toMatch(
          /to_regclass\(\s*'vault\.decrypted_secrets'\s*\)\s*IS NOT NULL/i
        );
        expect(artifact.content).toMatch(/FROM\s+vault\.decrypted_secrets/i);
        expect(artifact.content).toMatch(/straik_secrets_encryption_key/);
        expect(artifact.content).toMatch(/EXECUTE\s+\$vault\$[\s\S]*?vault\.decrypted_secrets[\s\S]*?\$vault\$/i);
      });

      it('define private_security.rotate_straik_secrets_key revocada a PUBLIC, anon y authenticated', () => {
        expect(artifact.content).toMatch(
          /CREATE OR REPLACE FUNCTION private_security\.rotate_straik_secrets_key\s*\(\s*p_new_key TEXT\s*\)/i
        );
        expect(artifact.content).toMatch(/char_length\([^)]+\)\s*<\s*32/i);
        expect(artifact.content).toMatch(/pgp_sym_decrypt/i);
        expect(artifact.content).toMatch(/pgp_sym_encrypt/i);
        expect(artifact.content).toMatch(/encryption_version/i);
        expect(artifact.content).toMatch(
          /REVOKE ALL ON FUNCTION private_security\.rotate_straik_secrets_key\(TEXT\) FROM PUBLIC, anon, authenticated/i
        );
      });
    });
  }

  it('incluye supabase/verify_security.sql envuelto en BEGIN/ROLLBACK con pruebas RLS, cifrado y RPC', () => {
    expect(fs.existsSync(VERIFY_SECURITY_PATH)).toBe(true);
    expect(VERIFY_SECURITY_SQL).toMatch(/^\s*(?:--.*\n|\s)*BEGIN;/m);
    expect(VERIFY_SECURITY_SQL).toMatch(/ROLLBACK;\s*$/m);
    expect(VERIFY_SECURITY_SQL).toMatch(/SET LOCAL ROLE authenticated/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/request\.jwt\.claim\.sub/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/insufficient_privilege/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/save_straik_stage_secret/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/reveal_straik_stage/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/advance_straik_stage/i);
    expect(VERIFY_SECURITY_SQL).toMatch(
      /OK: Todas las comprobaciones de seguridad RLS, cifrado y RPC pasaron correctamente\./
    );
  });

  it('documenta en README.md cómo ejecutar supabase/verify_security.sql y configurar straik_secrets_encryption_key en Vault', () => {
    expect(README_MD).toContain('supabase/verify_security.sql');
    expect(README_MD).toContain('straik_secrets_encryption_key');
    expect(README_MD).toMatch(/Supabase Vault/i);
  });

  it('valida permisos explícitos de mínimo privilegio (incluyendo user_blocks), REPLICA IDENTITY FULL y resiliencia de delete_own_account', () => {
    const GRANTS_MIGRATION_PATH = path.join(
      ROOT_DIR,
      'supabase/migrations/20260503_explicit_table_grants_and_rls_audit.sql'
    );
    expect(fs.existsSync(GRANTS_MIGRATION_PATH)).toBe(true);
    const GRANTS_MIGRATION_SQL = fs.readFileSync(GRANTS_MIGRATION_PATH, 'utf8');

    for (const content of [SCHEMA_SQL, GRANTS_MIGRATION_SQL]) {
      expect(content).toMatch(
        /GRANT USAGE ON SCHEMA public TO anon, authenticated/i
      );
      expect(content).toMatch(
        /REVOKE ALL ON TABLE public\.user_blocks FROM anon/i
      );
      expect(content).toMatch(
        /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.user_blocks TO authenticated/i
      );
      expect(content).toMatch(
        /GRANT SELECT ON TABLE public\.cities_spain TO anon, authenticated/i
      );
      expect(content).toMatch(
        /GRANT SELECT, INSERT, UPDATE ON TABLE public\.swipes TO authenticated/i
      );
      expect(content).toMatch(
        /REVOKE INSERT, UPDATE ON TABLE public\.matches FROM authenticated/i
      );
      expect(content).toMatch(
        /GRANT SELECT, DELETE ON TABLE public\.matches TO authenticated/i
      );
      expect(content).toMatch(
        /ALTER TABLE public\.matches REPLICA IDENTITY FULL/i
      );
      expect(content).toMatch(
        /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.straik_plan_proposals TO authenticated/i
      );
      expect(content).toMatch(/EXCEPTION\s+WHEN OTHERS THEN\s+NULL;/i);
      expect(content).toMatch(/'round_summary'/);
      expect(content).toMatch(/'turn_summary'/);
    }

    expect(VERIFY_SECURITY_SQL).toMatch(
      /PERFORM COUNT\(\*\) FROM public\.user_blocks/i
    );
    expect(VERIFY_SECURITY_SQL).toMatch(
      /INSERT INTO public\.matches \(user1_id, user2_id\)/i
    );
  });

  it('implementa y usa public.upsert_own_profile para guardar perfiles sin debilitar los permisos de columna en public.profiles', () => {
    const UPSERT_MIGRATION_PATH = path.join(
      ROOT_DIR,
      'supabase/migrations/20260504_upsert_own_profile_rpc.sql'
    );
    const PROFILE_EDITOR_HOOK_PATH = path.join(
      ROOT_DIR,
      'src/hooks/useProfileEditor.ts'
    );
    expect(fs.existsSync(UPSERT_MIGRATION_PATH)).toBe(true);
    const UPSERT_MIGRATION_SQL = fs.readFileSync(UPSERT_MIGRATION_PATH, 'utf8');
    const PROFILE_EDITOR_HOOK_TS = fs.readFileSync(
      PROFILE_EDITOR_HOOK_PATH,
      'utf8'
    );

    for (const content of [SCHEMA_SQL, UPSERT_MIGRATION_SQL]) {
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.upsert_own_profile\s*\(/i
      );
      expect(content).toMatch(/SECURITY DEFINER/i);
      expect(content).toMatch(/v_uid UUID := auth\.uid\(\);/i);
      expect(content).toMatch(/ON CONFLICT \(id\) DO UPDATE SET/i);
      expect(content).toMatch(
        /REVOKE ALL ON FUNCTION public\.upsert_own_profile\([\s\S]*?\) FROM PUBLIC, anon/i
      );
      expect(content).toMatch(
        /GRANT EXECUTE ON FUNCTION public\.upsert_own_profile\([\s\S]*?\) TO authenticated/i
      );
      expect(content).toMatch(
        /REVOKE SELECT ON TABLE public\.profiles FROM anon, authenticated/i
      );
    }

    expect(UPSERT_MIGRATION_SQL).toMatch(/NOTIFY pgrst, 'reload schema'/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/PERFORM public\.upsert_own_profile\(/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/EXCLUDED\.external_contacts/i);

    expect(PROFILE_EDITOR_HOOK_TS).toContain("supabase.rpc('upsert_own_profile'");
    expect(PROFILE_EDITOR_HOOK_TS).not.toMatch(
      /supabase\.from\(['"]profiles['"]\)\.upsert\(/
    );
  });

  it('corrige la firma is_straik_stage_completed(jsonb, integer/smallint), repara complete_straik_stage e implementa abandono consensuado en 20260505', () => {
    const STAGE_FIX_MIGRATION_PATH = path.join(
      ROOT_DIR,
      'supabase/migrations/20260505_fix_stage_completion_and_mutual_forfeit.sql'
    );
    expect(fs.existsSync(STAGE_FIX_MIGRATION_PATH)).toBe(true);
    const STAGE_FIX_SQL = fs.readFileSync(STAGE_FIX_MIGRATION_PATH, 'utf8');

    for (const content of [SCHEMA_SQL, STAGE_FIX_SQL]) {
      // Ambas sobrecargas SMALLINT e INT definidas y concedidas a authenticated
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.is_straik_stage_completed\(\s*p_stage_results JSONB,\s*p_stage SMALLINT\s*\)/i
      );
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.is_straik_stage_completed\(\s*p_stage_results JSONB,\s*p_stage INT\s*\)/i
      );
      expect(content).toMatch(
        /GRANT EXECUTE ON FUNCTION public\.is_straik_stage_completed\(JSONB, SMALLINT\) TO authenticated/i
      );
      expect(content).toMatch(
        /GRANT EXECUTE ON FUNCTION public\.is_straik_stage_completed\(JSONB, INT\) TO authenticated/i
      );
      // Ninguna llamada interna a is_straik_stage_completed con literal entero sin ::smallint
      expect(content).not.toMatch(
        /is_straik_stage_completed\([^,]+,\s*[1-5]\s*\)/i
      );
      // Reconoce victoria, derrota real y abandono consensuado
      expect(content).toMatch(/IN \('won', 'lost', 'abandoned'\)/i);
      // complete_straik_stage restaurada con resolution_type y unlocked_rewards
      expect(content).toMatch(/IF p_outcome NOT IN \('won', 'lost'\)/i);
      expect(content).toMatch(/'resolution_type',\s*v_resolution_type/i);
      // Nueva RPC autoritativa de abandono consensuado entre 2 jugadores
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.request_straik_stage_forfeit\(\s*p_match_id UUID,\s*p_stage_number SMALLINT,\s*p_cancel BOOLEAN DEFAULT FALSE\s*\)/i
      );
      expect(content).toMatch(
        /GRANT EXECUTE ON FUNCTION public\.request_straik_stage_forfeit\(UUID, SMALLINT, BOOLEAN\) TO authenticated/i
      );
      expect(content).toMatch(/'forfeit_requested_by'/);
      expect(content).toMatch(/'abandoned_by'/);
    }

    expect(STAGE_FIX_SQL).toMatch(/NOTIFY pgrst, 'reload schema'/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/request_straik_stage_forfeit/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/get_straik_unlocked_profile_rewards/i);
    expect(VERIFY_SECURITY_SQL).toMatch(
      /is_straik_stage_completed\(v_exp\.stage_results,\s*1\)/i
    );
  });

  it('aplica compatibilidad bidireccional en get_discovery_feed, niveles/Todos de la nueva taxonomía y «Piezas y palabras» en 20260503', () => {
    const BIDIR_MIGRATION_PATH = path.join(
      ROOT_DIR,
      'supabase/migrations/20260503_bidirectional_discovery_and_categories.sql'
    );
    expect(fs.existsSync(BIDIR_MIGRATION_PATH)).toBe(true);
    const BIDIR_MIGRATION_SQL = fs.readFileSync(BIDIR_MIGRATION_PATH, 'utf8');

    for (const content of [SCHEMA_SQL, BIDIR_MIGRATION_SQL]) {
      // Compatibilidad de niveles con Avanzado/Profesional y Todos en Estilos musicales
      expect(content).toContain("'Avanzado/Profesional'");
      expect(content).toContain("'musica-estilo-todos'");
      expect(content).toContain("'musica-percusion'");
      expect(content).toContain("'musica-voz'");
      expect(content).toContain("'musica-saxofon'");
      expect(content).toContain("'musica-otros'");
      // Sin IDs musicales obsoletos en profile_matches_discipline_criterion
      expect(content).not.toContain('musica-acustica-jam');
      expect(content).not.toContain('musica-sintetizadores');
      expect(content).not.toContain('musica-dj-');
      // Ambas direcciones en get_discovery_feed
      expect(content).toMatch(
        /FROM jsonb_array_elements\(v_user_seeking\) AS user_seek_crit/i
      );
      expect(content).toMatch(
        /FROM jsonb_array_elements\(p\.seeking_disciplines\) AS cand_seek_crit/i
      );
      // Privacidad estricta: seeking_disciplines NO aparece en RETURNS TABLE
      const feedFnMatch = content.match(
        /CREATE OR REPLACE FUNCTION public\.get_discovery_feed\([\s\S]*?RETURNS TABLE\s*\(([\s\S]*?)\)\s*LANGUAGE plpgsql/i
      );
      expect(feedFnMatch).not.toBeNull();
      expect(feedFnMatch?.[1] ?? '').not.toMatch(/seeking_disciplines/i);
      // Nuevo nombre del primer juego en resolve_shared_choice_stage
      expect(content).toMatch(
        /WHEN 'private_word_tetris' THEN 'Piezas y palabras'/i
      );
      expect(content).not.toContain('Tetris de palabras privadas');
    }

    expect(BIDIR_MIGRATION_SQL).toMatch(/NOTIFY pgrst, 'reload schema'/i);
  });

  it('mantiene «Piezas y palabras» en 20260505 y añade public.get_own_blocked_users() seguro en 20260506 sin debilitar RLS de profiles', () => {
    const STAGE_FIX_MIGRATION_SQL = fs.readFileSync(
      path.join(
        ROOT_DIR,
        'supabase/migrations/20260505_fix_stage_completion_and_mutual_forfeit.sql'
      ),
      'utf8'
    );
    const AUDIT_MIGRATION_PATH = path.join(
      ROOT_DIR,
      'supabase/migrations/20260506_audit_fixes_and_blocked_users_rpc.sql'
    );
    expect(fs.existsSync(AUDIT_MIGRATION_PATH)).toBe(true);
    const AUDIT_MIGRATION_SQL = fs.readFileSync(AUDIT_MIGRATION_PATH, 'utf8');

    // 20260505 no debe revertir los cambios de nomenclatura introducidos en 20260503
    expect(STAGE_FIX_MIGRATION_SQL).toMatch(
      /WHEN 'private_word_tetris' THEN 'Piezas y palabras'/i
    );
    expect(STAGE_FIX_MIGRATION_SQL).not.toContain('Tetris de palabras privadas');
    expect(STAGE_FIX_MIGRATION_SQL).not.toContain('sorteo reproducible');
    expect(STAGE_FIX_MIGRATION_SQL).toContain('selección aleatoria');

    // 20260506 y supabase_schema.sql definen y aseguran public.get_own_blocked_users()
    for (const content of [SCHEMA_SQL, AUDIT_MIGRATION_SQL]) {
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.get_own_blocked_users\(\)/i
      );
      expect(content).toMatch(/WHERE ub\.blocker_id = v_uid/i);
      expect(content).toMatch(
        /REVOKE ALL ON FUNCTION public\.get_own_blocked_users\(\) FROM PUBLIC, anon/i
      );
      expect(content).toMatch(
        /GRANT EXECUTE ON FUNCTION public\.get_own_blocked_users\(\) TO authenticated/i
      );
    }

    expect(AUDIT_MIGRATION_SQL).toMatch(/NOTIFY pgrst, 'reload schema'/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/public\.get_own_blocked_users\(\)/i);
  });

  it('implementa idempotencia atómica en save_straik_stage_secret, resolución asíncrona Etapas 2/3, validación estricta de victoria y limpieza en 20260507', () => {
    const AUTH_MIGRATION_PATH = path.join(
      ROOT_DIR,
      'supabase/migrations/20260507_server_authority_and_async_resolution.sql'
    );
    expect(fs.existsSync(AUTH_MIGRATION_PATH)).toBe(true);
    const AUTH_MIGRATION_SQL = fs.readFileSync(AUTH_MIGRATION_PATH, 'utf8');

    for (const content of [SCHEMA_SQL, AUTH_MIGRATION_SQL]) {
      // 1. Idempotencia y sincronización atómica en save_straik_stage_secret
      expect(content).toMatch(/v_existing_decrypted\s*=\s*p_secret_payload/i);
      expect(content).toMatch(/jsonb_set\([^)]*'\{namedBy\}'/i);
      expect(content).toMatch(/jsonb_set\([^)]*'\{phase1SubmittedBy\}'/i);
      expect(content).toMatch(/jsonb_set\([^)]*'\{phase2SubmittedBy\}'/i);

      // 2. RPCs de resolución asíncrona Etapas 2 y 3 con permisos solo para authenticated
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.resolve_association_round\(\s*p_match_id UUID\s*\)/i
      );
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.resolve_impostor_turn\(\s*p_match_id UUID\s*\)/i
      );
      expect(content).toMatch(
        /REVOKE ALL ON FUNCTION public\.resolve_association_round\(UUID\) FROM PUBLIC, anon/i
      );
      expect(content).toMatch(
        /GRANT EXECUTE ON FUNCTION public\.resolve_association_round\(UUID\) TO authenticated/i
      );
      expect(content).toMatch(
        /REVOKE ALL ON FUNCTION public\.resolve_impostor_turn\(UUID\) FROM PUBLIC, anon/i
      );
      expect(content).toMatch(
        /GRANT EXECUTE ON FUNCTION public\.resolve_impostor_turn\(UUID\) TO authenticated/i
      );

      // 3. Validación estricta de victoria en complete_straik_stage (Etapas 1, 2 y 3)
      expect(content).toMatch(/v_existing_game\s*->\s*'board'\s*->\s*'targetCells'/i);
      expect(content).toMatch(/v_unique_covered_count\s*<>\s*v_target_cell_count/i);
      expect(content).toMatch(/IF v_real_hits_count < 3 THEN/i);
      expect(content).toMatch(/IF v_real_hits_count < 1 THEN/i);

      // 4. Alineación legacy y limpieza de RPCs redundantes + NOTIFY pgrst
      expect(content).not.toMatch(
        /ELSIF v_crit_id = 'musica-saxofon'\s+AND 'Otro'::public\.instrument_type = ANY\(p_profile_instruments\)/i
      );
      expect(content).not.toMatch(
        /CREATE OR REPLACE FUNCTION public\.get_own_external_contacts\(/i
      );
      expect(content).not.toMatch(
        /CREATE OR REPLACE FUNCTION public\.get_straik_unlocked_contacts\(/i
      );
      expect(content).toMatch(
        /DROP FUNCTION IF EXISTS public\.get_own_external_contacts\(\)/i
      );
      expect(content).toMatch(
        /DROP FUNCTION IF EXISTS public\.get_straik_unlocked_contacts\(UUID\)/i
      );
      expect(content).toMatch(/NOTIFY pgrst, 'reload schema';\s*$/i);
    }

    // 5. verify_security.sql cubre idempotencia, resolución asíncrona y rechazo de victoria falsa
    expect(VERIFY_SECURITY_SQL).toMatch(/resolve_association_round\(v_match_id\)/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/resolve_impostor_turn\(v_match_id\)/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/complete_straik_stage\(/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/get_own_external_contacts\(\)/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/get_straik_unlocked_contacts\(uuid\)/i);
  });

  it('implementa el modo de descubrimiento abierto p_browse_all en get_discovery_feed en 20260508 preservando privacidad y permisos', () => {
    const OPEN_DISCOVERY_MIGRATION_PATH = path.join(
      ROOT_DIR,
      'supabase/migrations/20260508_open_discovery_mode.sql'
    );
    expect(fs.existsSync(OPEN_DISCOVERY_MIGRATION_PATH)).toBe(true);
    const OPEN_DISCOVERY_SQL = fs.readFileSync(
      OPEN_DISCOVERY_MIGRATION_PATH,
      'utf8'
    );

    for (const content of [SCHEMA_SQL, OPEN_DISCOVERY_SQL]) {
      expect(content).toMatch(/p_browse_all\s+BOOLEAN\s+DEFAULT\s+FALSE/i);
      expect(content).toMatch(/v_browse_all\s+BOOLEAN\s*:=\s*COALESCE\(p_browse_all,\s*FALSE\)/i);
      expect(content).toMatch(
        /REVOKE ALL ON FUNCTION public\.get_discovery_feed\(\s*DOUBLE PRECISION,\s*INT,\s*public\.instrument_type\[\],\s*public\.genre_type\[\],\s*JSONB,\s*TEXT,\s*BOOLEAN,\s*BOOLEAN\s*\)\s*FROM PUBLIC, anon/i
      );
      expect(content).toMatch(
        /GRANT EXECUTE ON FUNCTION public\.get_discovery_feed\(\s*DOUBLE PRECISION,\s*INT,\s*public\.instrument_type\[\],\s*public\.genre_type\[\],\s*JSONB,\s*TEXT,\s*BOOLEAN,\s*BOOLEAN\s*\)\s*TO authenticated/i
      );
      // Privacidad: seeking_disciplines sigue ausente en RETURNS TABLE
      const feedFnMatch = content.match(
        /CREATE OR REPLACE FUNCTION public\.get_discovery_feed\([\s\S]*?RETURNS TABLE\s*\(([\s\S]*?)\)\s*LANGUAGE plpgsql/i
      );
      expect(feedFnMatch).not.toBeNull();
      expect(feedFnMatch?.[1] ?? '').not.toMatch(/seeking_disciplines/i);
    }

    expect(OPEN_DISCOVERY_SQL).toMatch(
      /DROP FUNCTION IF EXISTS public\.get_discovery_feed\(\s*DOUBLE PRECISION,\s*INT,\s*public\.instrument_type\[\],\s*public\.genre_type\[\],\s*JSONB,\s*TEXT,\s*BOOLEAN\s*\)/i
    );
    expect(OPEN_DISCOVERY_SQL).toMatch(/NOTIFY pgrst, 'reload schema';\s*$/i);
  });

  it('purga triggers residuales en public.profiles, crea public.unmatch_straik y limpia swipes mutuos en 20260509', () => {
    const UNMATCH_MIGRATION_PATH = path.join(
      ROOT_DIR,
      'supabase/migrations/20260509_unmatch_reset_and_profile_trigger_cleanup.sql'
    );
    expect(fs.existsSync(UNMATCH_MIGRATION_PATH)).toBe(true);
    const UNMATCH_SQL = fs.readFileSync(UNMATCH_MIGRATION_PATH, 'utf8');

    for (const content of [SCHEMA_SQL, UNMATCH_SQL]) {
      // Bloque de purga de triggers residuales en public.profiles
      expect(content).toMatch(
        /tgrelid\s*=\s*'public\.profiles'::regclass[\s\S]*?NOT tgisinternal/i
      );
      expect(content).toMatch(
        /DROP TRIGGER IF EXISTS %I ON public\.profiles;/i
      );
      // Ningún CREATE TRIGGER sobre public.profiles
      expect(content).not.toMatch(/CREATE\s+TRIGGER\s+\S+[\s\S]{0,120}ON\s+public\.profiles\b/i);

      // RPC public.unmatch_straik(UUID) segura con limpieza de matches y swipes mutuos
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.unmatch_straik\(\s*p_match_id UUID\s*\)\s*RETURNS VOID/i
      );
      expect(content).toMatch(/SET search_path = public, pg_catalog/i);
      expect(content).toMatch(/Straik no encontrado o no autorizado/i);
      expect(content).toMatch(
        /DELETE FROM public\.swipes\s*WHERE\s*\(swiper_id = v_user1 AND swiped_id = v_user2\)\s*OR\s*\(swiper_id = v_user2 AND swiped_id = v_user1\)/i
      );
      expect(content).toMatch(
        /REVOKE ALL ON FUNCTION public\.unmatch_straik\(UUID\) FROM PUBLIC, anon/i
      );
      expect(content).toMatch(
        /GRANT EXECUTE ON FUNCTION public\.unmatch_straik\(UUID\) TO authenticated/i
      );

      // handle_new_user_block limpia matches y también swipes mutuos
      expect(content).toMatch(
        /DELETE FROM public\.swipes\s*WHERE\s*\(swiper_id = NEW\.blocker_id AND swiped_id = NEW\.blocked_id\)\s*OR\s*\(swiper_id = NEW\.blocked_id AND swiped_id = NEW\.blocker_id\)/i
      );
      expect(content).toMatch(/NOTIFY pgrst, 'reload schema';\s*$/i);
    }

    // verify_security.sql verifica autorización de unmatch_straik y limpieza de matches/swipes
    expect(VERIFY_SECURITY_SQL).toMatch(/public\.unmatch_straik\(/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/tgrelid\s*=\s*'public\.profiles'::regclass/i);
  });

  it('corrige el error SELECT DISTINCT + ORDER BY (42P10) en public.resolve_shared_choice_stage en 20260510 y supabase_schema.sql', () => {
    const SHARED_CHOICE_FIX_PATH = path.join(
      ROOT_DIR,
      'supabase/migrations/20260510_fix_resolve_shared_choice_distinct_order_by.sql'
    );
    expect(fs.existsSync(SHARED_CHOICE_FIX_PATH)).toBe(true);
    const SHARED_CHOICE_FIX_SQL = fs.readFileSync(SHARED_CHOICE_FIX_PATH, 'utf8');

    for (const content of [SCHEMA_SQL, SHARED_CHOICE_FIX_SQL]) {
      const fnMatch = content.match(
        /CREATE OR REPLACE FUNCTION public\.resolve_shared_choice_stage\([\s\S]*?^\$\$;/m
      );
      expect(fnMatch).not.toBeNull();
      const fnBody = fnMatch?.[0] ?? '';
      const fnCodeOnly = fnBody.replace(/--.*$/gm, '');
      const contentCodeOnly = content.replace(/--.*$/gm, '');

      // Ningún SELECT DISTINCT en el código SQL de resolve_shared_choice_stage (evita error 42P10 con ORDER BY)
      expect(fnCodeOnly).not.toMatch(/SELECT\s+DISTINCT\b/i);

      // Usa unnest(v_valid_games) WITH ORDINALITY para deduplicar y ordenar canónicamente
      expect(fnCodeOnly).toMatch(
        /FROM\s+unnest\(v_valid_games\)\s+WITH\s+ORDINALITY\s+AS\s+vg\(game_id,\s*ord\)/i
      );
      expect(fnCodeOnly).toMatch(/ORDER BY vg\.ord/i);

      // Conserva las reglas de seguridad, cifrado y fases (pick_two, tiebreak_one, unique_overlap)
      expect(fnCodeOnly).toMatch(/SECURITY DEFINER/i);
      expect(fnCodeOnly).toMatch(/SET search_path = public, private_security/i);
      expect(fnCodeOnly).toMatch(/private_security\.decrypt_stage_secret/i);
      expect(fnCodeOnly).toMatch(/IF v_phase = 'pick_two' THEN/i);
      expect(fnCodeOnly).toMatch(/IF cardinality\(v_overlap\) = 2 THEN/i);
      expect(fnCodeOnly).toMatch(/'phase',\s*'tiebreak_one'/i);
      expect(fnCodeOnly).toMatch(/'tiedPair',\s*to_jsonb\(v_overlap\)/i);
      expect(fnCodeOnly).toMatch(/ELSIF v_phase = 'tiebreak_one' THEN/i);
      expect(fnCodeOnly).toMatch(/unique_overlap/);
      expect(fnCodeOnly).toMatch(/tiebreak_unanimous/);
      expect(fnCodeOnly).toMatch(/tiebreak_random/);

      // Ningún SELECT DISTINCT seguido de ORDER BY array_position en todo el archivo
      expect(contentCodeOnly).not.toMatch(
        /SELECT\s+DISTINCT\b[\s\S]{0,240}ORDER BY\s+array_position\(/i
      );
    }

    expect(SHARED_CHOICE_FIX_SQL).toMatch(
      /REVOKE ALL ON FUNCTION public\.resolve_shared_choice_stage\(UUID, SMALLINT\) FROM PUBLIC, anon/i
    );
    expect(SHARED_CHOICE_FIX_SQL).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.resolve_shared_choice_stage\(UUID, SMALLINT\) TO authenticated/i
    );
    expect(SHARED_CHOICE_FIX_SQL).toMatch(/NOTIFY pgrst, 'reload schema';\s*$/i);

    // verify_security.sql ejercita resolve_shared_choice_stage con empate exacto 2/2 y coincidencia única
    expect(VERIFY_SECURITY_SQL).toMatch(/resolve_shared_choice_stage\(v_match_id,\s*4::smallint\)/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/resolve_shared_choice_stage\(v_match_id,\s*5::smallint\)/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/tiebreak_one/);
    expect(VERIFY_SECURITY_SQL).toMatch(/tiebreak_unanimous/);
    expect(VERIFY_SECURITY_SQL).toMatch(/unique_overlap/);
  });

  it('separa votación y partida jugable en Etapas 4 y 5 (playing_winner) en 20260511 y supabase_schema.sql sin liberar recompensas prematuramente', () => {
    const PLAYABLE_MIGRATION_PATH = path.join(
      ROOT_DIR,
      'supabase/migrations/20260511_playable_shared_choice_stages.sql'
    );
    expect(fs.existsSync(PLAYABLE_MIGRATION_PATH)).toBe(true);
    const PLAYABLE_MIGRATION_SQL = fs.readFileSync(
      PLAYABLE_MIGRATION_PATH,
      'utf8'
    );

    for (const content of [SCHEMA_SQL, PLAYABLE_MIGRATION_SQL]) {
      const resolveChoiceMatch = content.match(
        /CREATE OR REPLACE FUNCTION public\.resolve_shared_choice_stage\([\s\S]*?^\$\$;/m
      );
      expect(resolveChoiceMatch).not.toBeNull();
      const resolveChoiceCode = (resolveChoiceMatch?.[0] ?? '').replace(/--.*$/gm, '');

      // La votación abre playing_winner sin marcar outcome = 'won' ni revelar la etapa ni completar la experiencia
      expect(resolveChoiceCode).toMatch(/'phase',\s*'playing_winner'/i);
      expect(resolveChoiceCode).toMatch(/SET is_locked = FALSE/i);
      expect(resolveChoiceCode).not.toMatch(/UPDATE public\.straik_plan_proposals/i);
      expect(resolveChoiceCode).not.toMatch(/status\s*=\s*'completed'/i);
      expect(resolveChoiceCode).not.toMatch(/SELECT\s+DISTINCT\b/i);

      // Las RPCs de partida aceptan Etapas 4 y 5 en fase playing_winner
      expect(content).toMatch(/p_stage_number NOT IN \(1, 2, 3, 4, 5\)/i);
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.resolve_association_round\(\s*p_match_id UUID\s*\)/i
      );
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.resolve_impostor_turn\(\s*p_match_id UUID\s*\)/i
      );
      expect(content).toMatch(/'phase',\s*'resolved'/i);
      // Ninguna llamada interna sin ::smallint
      expect(content).not.toMatch(
        /is_straik_stage_completed\([^,]+,\s*[1-5]\s*\)/i
      );
    }

    expect(PLAYABLE_MIGRATION_SQL).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.complete_straik_stage\(UUID, SMALLINT, TEXT, INT, TEXT, JSONB\) TO authenticated/i
    );
    expect(PLAYABLE_MIGRATION_SQL).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.request_straik_stage_forfeit\(UUID, SMALLINT, BOOLEAN\) TO authenticated/i
    );
    expect(PLAYABLE_MIGRATION_SQL).toMatch(/NOTIFY pgrst, 'reload schema';\s*$/i);

    // verify_security.sql valida playing_winner, bloqueo de recompensas/avance y cierre tras jugar o abandonar
    expect(VERIFY_SECURITY_SQL).toMatch(/playing_winner/);
    expect(VERIFY_SECURITY_SQL).toMatch(
      /request_straik_stage_forfeit\(v_match_id,\s*5::smallint,\s*FALSE\)/i
    );
  });

  it('implementa optimización PostgreSQL de Etapa 4 (índices GIN/geo/FK, RLS InitPlan, last_active_at y RPCs paginadas) en 20260512 sin triggers en profiles ni fuga de columnas privadas', () => {
    const SCALE_MIGRATION_PATH = path.join(
      ROOT_DIR,
      'supabase/migrations/20260512_postgres_scalability_indexes_rls_and_pagination.sql'
    );
    expect(fs.existsSync(SCALE_MIGRATION_PATH)).toBe(true);
    const SCALE_SQL = fs.readFileSync(SCALE_MIGRATION_PATH, 'utf8');

    for (const content of [SCHEMA_SQL, SCALE_SQL]) {
      // Cero triggers sobre public.profiles (las columnas tokenizadas son GENERATED ALWAYS ... STORED)
      expect(content).not.toMatch(
        /CREATE\s+TRIGGER\s+\S+[\s\S]{0,120}ON\s+public\.profiles\b/i
      );
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.extract_discipline_index_tokens\(/i
      );
      expect(content).toMatch(/discipline_tokens\s+TEXT\[\]/i);
      expect(content).toMatch(/seeking_tokens\s+TEXT\[\]/i);
      expect(content).toMatch(/GENERATED ALWAYS AS/i);

      // Permisos de columna en public.profiles: incluye last_active_at y bloquea columnas privadas e internas
      const grantMatches = Array.from(
        content.matchAll(
          /GRANT SELECT\s*\(([^)]+)\)\s*ON (?:TABLE )?public\.profiles TO authenticated/gi
        )
      );
      expect(grantMatches.length).toBeGreaterThan(0);
      const lastGrantedCols = grantMatches[grantMatches.length - 1]?.[1] ?? '';
      expect(lastGrantedCols).toMatch(/\blast_active_at\b/i);
      expect(lastGrantedCols).not.toMatch(/discipline_tokens/i);
      expect(lastGrantedCols).not.toMatch(/seeking_tokens/i);
      expect(lastGrantedCols).not.toMatch(/seeking_disciplines/i);
      expect(lastGrantedCols).not.toMatch(/external_contacts/i);
      expect(lastGrantedCols).not.toMatch(/favorite_photo_url/i);
      expect(lastGrantedCols).not.toMatch(/proud_photo_url/i);

      // Índices críticos de escalabilidad (geo, trgm, GIN, swipes parcial, matches keyset, user_blocks y FK cascade)
      for (const indexName of [
        'idx_cities_spain_lat_lon',
        'idx_cities_spain_name_trgm',
        'idx_profiles_discipline_tokens_gin',
        'idx_profiles_seeking_tokens_gin',
        'idx_profiles_instruments_gin',
        'idx_profiles_genres_gin',
        'idx_profiles_city_active',
        'idx_swipes_mutual_like',
        'idx_matches_user1_created',
        'idx_matches_user2_created',
        'idx_user_blocks_blocker_created',
        'idx_user_blocks_blocked_blocker',
        'idx_straik_stage_secrets_user_id',
        'idx_straik_plan_proposals_author',
      ]) {
        expect(content).toContain(indexName);
      }

      // get_discovery_feed optimizada con caja delimitadora geográfica y prefiltro GIN preservando privacidad
      expect(content).toMatch(/WITH nearby_cities AS/i);
      expect(content).toMatch(/p\.discipline_tokens && v_user_seek_tokens/i);
      expect(content).toMatch(/p\.seeking_tokens && v_user_offer_tokens/i);

      // Nuevas RPCs de presencia escalable y paginación aseguradas solo para authenticated
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.touch_own_last_active\(\)/i
      );
      expect(content).toMatch(
        /REVOKE ALL ON FUNCTION public\.touch_own_last_active\(\) FROM PUBLIC, anon/i
      );
      expect(content).toMatch(
        /GRANT EXECUTE ON FUNCTION public\.touch_own_last_active\(\) TO authenticated/i
      );
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.get_match_partners_activity\(/i
      );
      expect(content).toMatch(
        /GRANT EXECUTE ON FUNCTION public\.get_match_partners_activity\(UUID\[\]\) TO authenticated/i
      );
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.get_own_matches_paginated\(/i
      );
      expect(content).toMatch(
        /GRANT EXECUTE ON FUNCTION public\.get_own_matches_paginated\(INT, TIMESTAMPTZ, UUID\) TO authenticated/i
      );
      expect(content).toMatch(
        /CREATE OR REPLACE FUNCTION public\.get_own_blocked_users_paginated\(/i
      );
      expect(content).toMatch(
        /GRANT EXECUTE ON FUNCTION public\.get_own_blocked_users_paginated\(INT, INT\) TO authenticated/i
      );

      // Realtime + REPLICA IDENTITY FULL en matches y user_blocks
      expect(content).toMatch(/ALTER TABLE public\.user_blocks REPLICA IDENTITY FULL/i);
      expect(content).toMatch(/ALTER PUBLICATION supabase_realtime ADD TABLE public\.user_blocks/i);
    }

    // Todas las políticas CREATE POLICY de 20260512 envuelven auth.uid() en (SELECT auth.uid()) (InitPlan)
    const policyBlocks = Array.from(
      SCALE_SQL.matchAll(/CREATE POLICY[\s\S]*?;/gi)
    ).map((m) => m[0]);
    expect(policyBlocks.length).toBeGreaterThanOrEqual(15);
    for (const policySql of policyBlocks) {
      if (/auth\.uid\(\)/i.test(policySql)) {
        const withoutInitPlan = policySql.replace(
          /\(\s*SELECT\s+auth\.uid\(\)\s*\)/gi,
          ''
        );
        expect(withoutInitPlan).not.toMatch(/auth\.uid\(\)/i);
      }
    }

    expect(SCALE_SQL).toMatch(/NOTIFY pgrst, 'reload schema';\s*$/i);

    // verify_security.sql cubre seeking_tokens, touch_own_last_active, get_match_partners_activity y paginación
    expect(VERIFY_SECURITY_SQL).toMatch(/seeking_tokens/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/touch_own_last_active\(\)/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/get_match_partners_activity\(/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/get_own_matches_paginated\(/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/get_own_blocked_users_paginated\(/i);
  });

  it('Etapa 5: garantiza que supabase_schema.sql es autosuficiente desde cero en un Supabase vacío, revoca anon en todas las RPCs privadas y verify_security.sql está alineado', () => {
    // 1. Extensiones instaladas en esquema `extensions` + search_path explícito
    expect(SCHEMA_SQL).toMatch(/CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA extensions/i);
    expect(SCHEMA_SQL).toMatch(/CREATE EXTENSION IF NOT EXISTS "unaccent" WITH SCHEMA extensions/i);
    expect(SCHEMA_SQL).toMatch(/CREATE EXTENSION IF NOT EXISTS "pg_trgm" WITH SCHEMA extensions/i);
    expect(SCHEMA_SQL).toMatch(/SET search_path = public, extensions;/i);

    // 2. Todas las 24 RPCs usadas por frontend + Worker existen con CREATE OR REPLACE FUNCTION y GRANT EXECUTE
    const requiredAuthenticatedRpcs = [
      'upsert_spain_municipality',
      'get_own_private_profile_data',
      'upsert_own_profile',
      'get_straik_unlocked_profile_rewards',
      'init_straik_experience',
      'save_straik_stage_secret',
      'get_own_straik_stage_secrets',
      'mark_straik_plan_ready',
      'patch_straik_stage_result',
      'resolve_association_round',
      'resolve_impostor_turn',
      'complete_straik_stage',
      'request_straik_stage_forfeit',
      'resolve_shared_choice_stage',
      'advance_straik_stage',
      'get_discovery_feed',
      'delete_own_account',
      'reveal_straik_stage',
      'reveal_straik_plan_proposals',
      'touch_own_last_active',
      'get_match_partners_activity',
      'get_own_matches_paginated',
      'get_own_blocked_users_paginated',
      'get_own_blocked_users',
      'unmatch_straik',
    ];

    for (const rpcName of requiredAuthenticatedRpcs) {
      expect(SCHEMA_SQL).toMatch(
        new RegExp(`CREATE OR REPLACE FUNCTION public\\.${rpcName}\\s*\\(`, 'i')
      );
      expect(SCHEMA_SQL).toMatch(
        new RegExp(`REVOKE ALL ON FUNCTION public\\.${rpcName}\\([\\s\\S]*?\\) FROM PUBLIC, anon`, 'i')
      );
      expect(SCHEMA_SQL).toMatch(
        new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${rpcName}\\([\\s\\S]*?\\) TO authenticated`, 'i')
      );
    }

    // search_cities_spain se mantiene accesible para anon y authenticated
    expect(SCHEMA_SQL).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.search_cities_spain\(TEXT, INT\) TO anon, authenticated/i
    );

    // 3. Todas las políticas RLS de supabase_schema.sql aplican InitPlan (SELECT auth.uid())
    const allSchemaPolicies = Array.from(
      SCHEMA_SQL.matchAll(/CREATE POLICY[\s\S]*?;/gi)
    ).map((m) => m[0]);
    expect(allSchemaPolicies.length).toBeGreaterThanOrEqual(20);
    for (const policySql of allSchemaPolicies) {
      if (/auth\.uid\(\)/i.test(policySql)) {
        const stripped = policySql.replace(/\(\s*SELECT\s+auth\.uid\(\)\s*\)/gi, '');
        expect(stripped).not.toMatch(/auth\.uid\(\)/i);
      }
    }

    // 4. Bucket `profile-media` (estrictamente solo vídeo/audio, sin image/*) y las 3 tablas Realtime en supabase_schema.sql
    const bucketMatch = SCHEMA_SQL.match(
      /INSERT INTO storage\.buckets[\s\S]*?'profile-media'[\s\S]*?;/i
    );
    expect(bucketMatch).not.toBeNull();
    expect(bucketMatch?.[0] ?? '').not.toMatch(/image\//i);
    expect(SCHEMA_SQL).toMatch(/ALTER PUBLICATION supabase_realtime ADD TABLE public\.matches/i);
    expect(SCHEMA_SQL).toMatch(/ALTER PUBLICATION supabase_realtime ADD TABLE public\.user_blocks/i);
    expect(SCHEMA_SQL).toMatch(/ALTER PUBLICATION supabase_realtime ADD TABLE public\.straik_experiences/i);

    // 5. verify_security.sql alineado con resolve_impostor_turn (`clueGiverId`, `turn_summary`), bloqueo `anon`, restricción sin image/* en profile-media y precondiciones de Etapa 1 (`pieceNames` + `phase = playing`)
    expect(VERIFY_SECURITY_SQL).not.toMatch(/'giverId'/);
    expect(VERIFY_SECURITY_SQL).not.toMatch(/'turn_result'/);
    expect(VERIFY_SECURITY_SQL).not.toMatch(/"kind":"stage1","words":/);
    expect(VERIFY_SECURITY_SQL).toMatch(/"kind":"stage1","pieceNames":\{"p1":"ALMA"/);
    expect(VERIFY_SECURITY_SQL).toMatch(/"kind":"stage1","pieceNames":\{"p1":"SOL"/);
    expect(VERIFY_SECURITY_SQL).toMatch(/SQLERRM ILIKE '%bloquear sus palabras privadas%'/);
    expect(VERIFY_SECURITY_SQL).toMatch(/SQLERRM ILIKE '%targetCells%'/);
    expect(VERIFY_SECURITY_SQL).toMatch(/SQLERRM ILIKE '%3 aciertos reales%'/);
    expect(VERIFY_SECURITY_SQL).toMatch(/SQLERRM ILIKE '%1 acierto real%'/);
    expect(VERIFY_SECURITY_SQL).toMatch(/SET LOCAL ROLE anon/i);
    expect(VERIFY_SECURITY_SQL).toMatch(/mime ILIKE 'image\/%'/i);
  });
});

