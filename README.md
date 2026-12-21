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

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, `motion`, `lucide-react`
- **Edge API y Almacenamiento de fotografías**: Cloudflare Workers (`straikfail`, `worker/index.ts`) + bucket **privado** de Cloudflare R2 (`red-social-fotografias`, binding `PHOTOS_BUCKET`) con URLs firmadas temporales SigV4, compresión WebP en cliente y caché Edge para galería
- **Base de datos, Auth y Tiempo Real**: Supabase (PostgreSQL optimizado con índices GIN/geo, RLS InitPlan, RPCs autoritativas, Realtime filtrado por usuario y bucket `profile-media` reservado para vídeo/audio)
- **PWA**: `vite-plugin-pwa` con caché offline de activos y soporte de instalación en escritorio y móvil

## Requisitos previos

- Node.js 20+
- Un proyecto **nuevo y vacío** en [Supabase](https://supabase.com) donde ejecutar `supabase_schema.sql` desde cero (crea tablas, semilla de 150+ municipios en `cities_spain`, índices, funciones RPC, triggers, políticas RLS, bucket `profile-media` para vídeo/audio y publicación `supabase_realtime`)
- Worker de Cloudflare (`straikfail`) conectado al repositorio GitHub y bucket privado R2 (`red-social-fotografias`) con la política CORS de `cloudflare/r2-cors.json`

## Instalación desde cero (Supabase nuevo + Cloudflare Workers + R2)

1. **Crear proyecto Supabase nuevo y vacío** y anotar `SUPABASE_URL` y `SUPABASE_ANON_KEY`.
2. **Desactivar confirmación por correo en Supabase Auth**: en `Authentication → Providers → Email`, desactivar **Confirm email** (StraikFail no usa servicios de correo electrónico ni Resend). Configurar **Site URL** a `https://straikfail.com` en `Authentication → URL Configuration`.
3. **Ejecutar el esquema SQL definitivo**: abrir el **SQL Editor** del proyecto nuevo y ejecutar íntegramente `supabase_schema.sql`.
4. **Verificar seguridad SQL en vivo**: ejecutar íntegramente `supabase/verify_security.sql` en el SQL Editor (corre dentro de `BEGIN; ... ROLLBACK;`, sin dejar residuos).
5. **Configurar Cloudflare R2 (bucket privado `red-social-fotografias`)**:
   - Mantener desactivado el acceso público (`r2.dev`).
   - Aplicar la política CORS de `cloudflare/r2-cors.json` (`https://straikfail.com` y `https://www.straikfail.com`).
   - Generar credenciales S3 de R2 con permisos solo para el bucket `red-social-fotografias` (`R2_ACCESS_KEY_ID` y `R2_SECRET_ACCESS_KEY`).
6. **Configurar el Cloudflare Worker (`straikfail`, `wrangler.jsonc`)**:
   - Confirmar el binding R2 `PHOTOS_BUCKET` → `red-social-fotografias` y dominio `https://straikfail.com`.
   - Configurar en **Settings → Variables and Secrets** del Worker (exclusivamente en servidor, nunca con prefijo `VITE_`):
     - `SUPABASE_URL`
     - `SUPABASE_ANON_KEY`
     - `SUPABASE_JWT_SECRET` *(opcional; dejar vacío si el proyecto usa JWKS ES256/RS256)*
     - `R2_ACCOUNT_ID`
     - `R2_BUCKET_NAME` (`red-social-fotografias`)
     - `R2_ACCESS_KEY_ID` *(secreto)*
     - `R2_SECRET_ACCESS_KEY` *(secreto)*
     - `ALLOWED_ORIGINS` (`https://straikfail.com,https://www.straikfail.com`)
7. **Configurar variables públicas de compilación del frontend** (`.env` en local o variables de build en Cloudflare):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
8. **Desplegar y verificar en vivo**:
   - Confirmar `GET https://straikfail.com/api/photos/health` (`r2Binding: true`, `presignReady: true`, `supabaseAuthReady: true`, `privateUnlockAuthReady: true`).
   - Probar registro sin email, perfil, subida de foto galería + privada, swipe, match, experiencia y borrado de cuenta.
   - Ejecutar `loadtests/` progresivamente (`smoke` → `small` → `medium` → `stress`).

## Desarrollo local

1. Instala las dependencias:

   ```bash
   npm install
   ```

2. Crea `.env` a partir de `.env.example` (variables públicas `VITE_*`) y `.dev.vars` a partir de `.dev.vars.example` (variables/secretos de servidor para `wrangler dev`). **Nunca** guardes credenciales privadas de R2 ni de servidor en `.env` ni en Git.

3. Inicia el servidor de desarrollo:

   ```bash
   npm run dev
   ```

## Scripts disponibles

- `npm run dev`: inicia Vite en modo desarrollo en el puerto `3000`.
- `npm run build`: genera el paquete de producción y el service worker PWA en `dist/`.
- `npm run preview`: previsualiza el build de producción localmente.
- `npm run typecheck`: valida el tipado estricto del frontend (`tsc --noEmit`).
- `npm run typecheck:worker`: valida el tipado estricto del Cloudflare Worker (`tsc -p tsconfig.worker.json --noEmit`).
- `npm run lint`: ejecuta ESLint sobre el proyecto (`eslint .`).
- `npm run test`: ejecuta la suite de pruebas unitarias, Worker R2 y auditoría SQL (`vitest run`).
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

  El script se ejecuta íntegramente dentro de `BEGIN; ... ROLLBACK;` (sin dejar datos residuales) y valida permisos de columna en `profiles`, bloqueo de escrituras directas en `straik_experiences`, aislamiento y cifrado en reposo de `straik_stage_secrets`, no filtración previa en `reveal_straik_stage`, bloqueo de salto de etapas en `advance_straik_stage` y revocación del rol `anon`.

## Pruebas de carga progresiva (k6)

La carpeta `loadtests/` incluye scripts `k6` progresivos (`smoke` → `small` → `medium` → `stress`) para medir p50/p95/p99, RPS y tasa de error contra tu nuevo Supabase y tu Worker desplegado en `https://straikfail.com`. Consulta `loadtests/README.md` para ver las instrucciones exactas.


