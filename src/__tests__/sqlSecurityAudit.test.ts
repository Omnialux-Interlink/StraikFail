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
