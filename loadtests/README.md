# Pruebas de carga progresiva de StraikFail (k6)

Esta suite valida de forma progresiva la capacidad real de **StraikFail** contra tu proyecto **Supabase nuevo** y tu **Cloudflare Worker (`straikfail`) + bucket R2 (`red-social-fotografias`)** desplegados en `https://straikfail.com`.

> **Importante**: Ejecuta estas pruebas **siempre de menor a mayor carga** (`smoke` → `small` → `medium` → `stress`) y **nunca** antes de haber desactivado la confirmación por correo en Supabase Auth y aplicado `supabase_schema.sql` + `cloudflare/r2-cors.json`.

## 1. Requisitos previos

1. Instalar [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/):
   - macOS: `brew install k6`
   - Linux (Debian/Ubuntu): sigue el repositorio oficial de Grafana k6
   - Windows: `winget install k6 --source winget`
2. Tener listo el nuevo proyecto Supabase con:
   - `supabase_schema.sql` ejecutado desde cero.
   - `supabase/verify_security.sql` ejecutado sin errores.
   - **Confirm email desactivado** en `Authentication → Providers → Email`.
3. Tener desplegado el Worker `straikfail` en `https://straikfail.com` con sus variables/secretos configurados y la política CORS `cloudflare/r2-cors.json` aplicada al bucket `red-social-fotografias`.

## 2. Exportar variables en tu terminal (sin guardar secretos en Git)

```bash
export BASE_URL="https://straikfail.com"
export SUPABASE_URL="https://<tu-nuevo-proyecto>.supabase.co"
export SUPABASE_ANON_KEY="<tu-anon-key-publica-del-nuevo-proyecto>"
export TEST_PASSWORD="StraikLoadTest#2026!"
```

## 3. Ejecución progresiva recomendada

### Paso A — `smoke` (5 VUs, ~55s): verificación funcional end-to-end

```bash
LOAD_PROFILE=smoke k6 run loadtests/01-auth-and-profile.k6.js
LOAD_PROFILE=smoke k6 run loadtests/02-discovery-swipes-matches.k6.js
LOAD_PROFILE=smoke k6 run loadtests/03-realtime-ws.k6.js
LOAD_PROFILE=smoke k6 run loadtests/04-worker-and-r2-photos.k6.js
LOAD_PROFILE=smoke k6 run loadtests/05-full-mixed-workload.k6.js
```

### Paso B — `small` (25 → 50 VUs): validación en plan inicial

```bash
LOAD_PROFILE=small k6 run loadtests/02-discovery-swipes-matches.k6.js
LOAD_PROFILE=small k6 run loadtests/04-worker-and-r2-photos.k6.js
LOAD_PROFILE=small k6 run loadtests/03-realtime-ws.k6.js
LOAD_PROFILE=small k6 run loadtests/05-full-mixed-workload.k6.js
```

### Paso C — `medium` (100 → 250 VUs) y `stress` (500 → 1000 VUs)

> **Atención**: Antes de lanzar `medium` o `stress`, asegúrate de monitorizar el **Dashboard de Supabase** (`Reports → Database / API / Realtime`) y **Cloudflare Workers Analytics**. En plan Free de Supabase, el límite de conexiones concurrentes de Realtime (200) y de pool de PostgreSQL aparecerá en `medium`.

```bash
LOAD_PROFILE=medium k6 run loadtests/05-full-mixed-workload.k6.js
LOAD_PROFILE=stress k6 run loadtests/05-full-mixed-workload.k6.js
```

## 4. Métricas que reporta cada script

Cada ejecución imprime automáticamente:
- **Latencias**: `med` (**p50**), `p(90)`, **`p(95)`**, **`p(99)`**, `avg` y `max` por flujo (`straik_discovery_feed_ms`, `straik_swipe_ms`, `straik_worker_presign_ms`, `straik_r2_direct_put_ms`, `straik_worker_gallery_hit_ms`, `straik_realtime_join_ms`).
- **Throughput**: `http_reqs` (peticiones por segundo reales, **RPS**).
- **Tasa de error**: `http_req_failed` y tasas específicas por flujo (`straik_*_errors`).
- **Conexiones simultáneas**: `vus_max` y `straik_realtime_heartbeats_ok`.

> **Nota sobre rate limiting en `/api/photos/presign`**: el Worker aplica por diseño un límite de **20 presigns cada 5 minutos por usuario** y **60 presigns por minuto por IP**. Al ejecutar `04-worker-and-r2-photos.k6.js` o `05-full-mixed-workload.k6.js` desde una única máquina/IP con `small`/`medium`/`stress`, las respuestas `429 Too Many Requests` en `/api/photos/presign` indican que la protección anti-abuso está actuando correctamente; para medir capacidad de subida sin chocar con el límite por usuario, incrementa `SEED_USERS_COUNT` o distribuye la carga desde varias IPs.

## 5. Limpieza automática y verificación residual

Todos los scripts llaman a `delete_own_account` (y `DELETE /api/photos/account` en el caso de R2) en `teardown` o al final de cada iteración. Si interrumpes una prueba manualmente con `Ctrl+C`, puedes limpiar usuarios sintéticos residuales desde el SQL Editor de Supabase:

```sql
DELETE FROM auth.users
WHERE email LIKE '%@loadtest.straikfail.invalid';
```
