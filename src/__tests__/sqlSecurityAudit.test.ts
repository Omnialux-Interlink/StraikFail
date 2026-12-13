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
});



