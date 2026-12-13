# StraikFail

Plataforma web progresiva (PWA) con interfaz oscura de alto contraste para conectar con personas afines cerca de tu municipio en **música, deporte, arte, juegos y rol, idiomas, aire libre, cocina, creación técnica o planes de «Solo quedar»**, sustituyendo la mensajería clásica por una **experiencia compartida de 5 etapas** tras cada Straik.

## Funcionalidades principales

- **Taxonomía jerárquica multi-nivel y doble modo (`CategorySelector`)**: configura tus disciplinas con nivel individual en **«Mi perfil»** (o elige **«Solo quedar»** sin nivel) y define tus preferencias en **«Qué busco»** (incluyendo comodines «Cualquiera en...»), con retrocompatibilidad completa para `instruments`, `genres` y `level`.
- **Descubrimiento por cercanía y afinidad (`get_discovery_feed`)**: filtrado por radio en km o «Toda España», disciplinas, nivel, instrumentos y géneros musicales, priorizando perfiles afines a tu «Qué busco» y respetando bloqueos bidireccionales.
- **Experiencia posterior al Straik en 5 etapas**:
  1. *Tetris de palabras privadas* (poliominós 3–7) → desbloquea **Foto favorita**.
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
- `npm run lint`: valida el tipado estricto de TypeScript (`tsc --noEmit`).
- `npm run clean`: elimina artefactos generados (`dist/` y `dev-dist/`).
