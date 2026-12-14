# StraikFail

Plataforma web progresiva (PWA) con interfaz oscura de alto contraste para conectar con personas mutuamente compatibles cerca de tu municipio en **Música, Deportes y Cultura y expresión**, sustituyendo la mensajería clásica por una **experiencia compartida de 5 etapas** tras cada Straik.

## Funcionalidades principales

- **Taxonomía en 3 categorías con niveles diferenciados (`CategorySelector`)**: configura tus disciplinas en **«Mi perfil»** y tus preferencias en **«Qué busco»** dentro de **Música** (Estilos musicales sin nivel e Instrumentos con nivel hasta `Avanzado/Profesional`), **Deportes** (`Principiante`, `Intermedio`, `Avanzado`) y **Cultura y expresión** (sin nivel).
- **Descubrimiento bidireccional por cercanía y afinidad (`get_discovery_feed`)**: filtrado por radio en km o «Toda España», disciplinas y nivel, mostrando solo perfiles que encajan con tu «Qué busco» y que también buscan lo que ofreces en «Mi perfil», respetando bloqueos bidireccionales.
- **Experiencia posterior al Straik en 5 etapas**:
  1. *Piezas y palabras* (poliominós 3–7) → desbloquea **Foto favorita**.
  2. *Asociación de imágenes y palabras* (catálogo histórico + palabras en español) → desbloquea **Foto de logro personal**.
  3. *El impostor* (10 figuras reconocibles + 2 de 7 palabras) → desbloquea **Obra cultural favorita**.
  4. *Primera elección compartida* (2 de 3 juegos + desempate) → desbloquea **Propuesta de plan del Straik**.
  5. *Segunda elección compartida* → desbloquea **Contactos externos** para continuar fuera de la app.

## Stack técnico

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, `motion`, `lucide-react`
- **Backend y Tiempo Real**: Supabase (Auth, PostgreSQL con RPC `get_discovery_feed` y RLS por `match_id`, Realtime Postgres Changes y Presence, Storage)
- **PWA**: `vite-plugin-pwa` con caché offline de activos y soporte de instalación en escritorio y móvil

## Requisitos previos

- Node.js 20+
- Un proyecto nuevo o activo en [Supabase](https://supabase.com) con `supabase_schema.sql` ejecutado (crea tablas, semilla de `cities_spain`, funciones RPC, triggers, políticas RLS, bucket `profile-media` y publicación `supabase_realtime`)

## Configuración local

1. Instala las dependencias:

   ```bash
   npm install
   ```

2. Crea un archivo `.env` a partir de `.env.example` y configura las credenciales públicas de tu proyecto de Supabase:

   ```env
   VITE_SUPABASE_URL="https://tu-proyecto.supabase.co"
   VITE_SUPABASE_ANON_KEY="tu-anon-key-publica"
   ```

3. Ejecuta íntegramente `supabase_schema.sql` en el SQL Editor del nuevo proyecto de Supabase y habilita los proveedores de Auth que necesites (Email/Password y, opcionalmente, Google OAuth con tu URL de redirección).

4. Inicia el servidor de desarrollo:

   ```bash
   npm run dev
   ```

## Scripts disponibles

- `npm run dev`: inicia Vite en modo desarrollo en el puerto `3000`.
- `npm run build`: genera el paquete de producción y el service worker PWA en `dist/`.
- `npm run preview`: previsualiza el build de producción localmente.
- `npm run typecheck`: valida el tipado estricto de TypeScript (`tsc --noEmit`).
- `npm run lint`: ejecuta ESLint sobre el proyecto (`eslint .`).
- `npm run test`: ejecuta la suite de pruebas unitarias y de auditoría SQL (`vitest run`).
- `npm run clean`: elimina artefactos generados (`dist/` y `dev-dist/`).

## Seguridad en Supabase (Vault, rotación y verificación SQL)

- **Clave AES-256 opcional en Supabase Vault**: `private_security.get_straik_secrets_key()` resuelve la clave en orden de prioridad:
  1. Secreto `straik_secrets_encryption_key` en **Supabase Vault** (`vault.decrypted_secrets`), si la extensión está habilitada.
  2. Parámetro de base de datos `app.settings.straik_secrets_key`.
  3. Fallback interno en `private_security.encryption_keys`.

  Para crear el secreto opcional en Supabase Vault desde el SQL Editor (o desde **Project Settings → Vault**):

  ```sql
  SELECT vault.create_secret('<clave-aleatoria-de-al-menos-32-caracteres>', 'straik_secrets_encryption_key');
  ```

  Si necesitas rotar la clave en producción, ejecuta `SELECT private_security.rotate_straik_secrets_key('<nueva-clave-32+-caracteres>');` como rol administrativo (`postgres` / `service_role`) y actualiza también `straik_secrets_encryption_key` en Supabase Vault si lo utilizas.

- **Verificación en vivo de RLS, cifrado y RPCs**: ejecuta `supabase/verify_security.sql` en el **SQL Editor** de Supabase o mediante `psql`:

  ```bash
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/verify_security.sql
  ```

  El script se ejecuta íntegramente dentro de `BEGIN; ... ROLLBACK;` (sin dejar datos residuales) y valida permisos de columna en `profiles`, bloqueo de escrituras directas en `straik_experiences`, aislamiento y cifrado en reposo de `straik_stage_secrets`, no filtración previa en `reveal_straik_stage` y bloqueo de salto de etapas en `advance_straik_stage`.

