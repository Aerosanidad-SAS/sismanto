# Entornos: dev → staging → production

Decisión de Daniel (2026-07-21): dejar de trabajar todo sobre `integration/sisres` sin gate y pasar a tres niveles.

## Las tres ramas

| Rama | Quién pushea | Para qué | Base de datos |
|---|---|---|---|
| `dev` | Nadie directo: entra por PR desde `feat/<nombre>-<tema>` (Daniel, León y David en paralelo — reglas en `CLAUDE.md` → "Team workflow") | Trabajo activo del día a día. Se prueba acá primero. | Propia de `dev`, en el servidor, con datos anónimos |
| `staging` | Solo por promoción desde `dev` (merge), nunca commits directos | Gate de QA antes de producción — cuando algo en `dev` ya se probó y se dio por bueno | Propia de `staging`, en el servidor, con datos anónimos |
| `main` | Solo por promoción desde `staging`, cuando hay un lote de cambios sustanciales validados | Producción real, usuarios reales | Supabase de producción |

`integration/sisres` queda congelada — todo lo que tenía ya está en `dev` y `staging` (las tres ramas arrancan iguales, del mismo punto). De acá en adelante el trabajo nuevo va a `dev`, no a `integration/sisres`.

## Cómo se promueve

```
dev → (QA da bien) → merge a staging → (QA da bien en staging) → merge a main
```

Promoción = Pull Request de una rama a la siguiente (`dev→staging`, `staging→main`), no un push directo. Así queda registro de qué se promovió y cuándo, y `Aegis` (el agente revisor) puede revisar el PR antes de aprobar.

## Despliegues

`dev` y `staging` se publican solos en el servidor propio (VPS). Cada 2 minutos el servidor revisa este repo y, si la rama tiene un commit nuevo, lo compila y lo publica. GitHub no guarda ninguna llave del servidor.

| Rama | URL | Base de datos |
|---|---|---|
| `dev` | `dev-sismanto.aerosanidadeinterassist.com` (pendiente el registro DNS) | propia, datos anónimos |
| `staging` | `staging-sismanto.aerosanidadeinterassist.com` | propia, datos anónimos |
| `main` | sin publicación automática hasta el go-live | producción |

Al publicar, el servidor:

1. Compila la rama. Si falla, no toca nada.
2. Si hay migraciones pendientes, copia la base, corre `npm run db:apply` y después `npm run check:aislamiento`. Si algo de esto falla, no se publica: sigue la versión anterior.
3. Arranca la versión nueva. Si no responde, vuelve sola la anterior. **La base no se devuelve**: una migración ya aplicada se queda, así que debe funcionar también con el código anterior.

Un commit que falla no se reintenta solo: se corrige con otro commit. El resultado se ve en el servidor, no en GitHub: si un cambio no aparece en unos 10 minutos, pídele a David que revise el registro.

**Vercel y la Supabase de la nube** ya no se actualizan al fusionar. `deploy.yml` y `db-migrate.yml` quedan solo manuales, como respaldo (en diciembre de 2026 la cuenta de Vercel está bloqueada, así que hoy ese respaldo no sirve); GitHub muestra el botón «Run workflow» cuando el archivo llega a la rama por defecto (`main`). La base de la nube puede quedar atrás en migraciones: al pasar a producción hay que aplicar las pendientes sobre la copia final. `check:aislamiento` sobre la nube corre solo con ese botón.

## Registro del paso al servidor propio

Aquí se anota lo que se hace en el servidor y no queda en ningún PR. Lo que cambia la app va, como siempre, en `changelog/unreleased/` (un archivo por PR). El repo es público: nada de claves, puertos internos, datos de personas ni fallos de seguridad sin corregir.

**Diciembre de 2026**

- **15 dic:** última publicación correcta en Vercel.
- **16 dic:** Vercel empieza a rechazar todas las publicaciones con «Account is blocked». El motivo solo se ve en el panel de Vercel y está sin confirmar.
- **19 dic:** se empieza a montar SISMANTO en el servidor propio.
- **Al 28 dic:**
  - `staging` funciona en su dominio, con base propia y datos anónimos.
  - `dev` está montado igual, pero no se puede abrir hasta crear su registro DNS.
  - `dev` y `staging` se publican solos. Se probó con una versión dañada y volvió sola la anterior.
  - Hay un panel de base de datos para `dev` y `staging` (Supabase Studio), sin acceso desde internet; lo administra David.
  - Producción está preparada, sin abrir al público. Se publica a mano desde `main`, con respaldo previo y confirmación escrita. Se ensayó en una réplica; en producción no se ha usado.
- **30 dic, solo en `dev`:** en captación quedan obligatorios «Tipo de atención», «Patología por sistema» y «Notificación obligatoria», como en SISRES. «Tipo de vuelo» ya lo era. Se deshace en Captación → Configurar campos.
- **30 dic, base de `main` del servidor (sin publicar):** se activan las cuentas de quienes siguen vigentes en SISRES, para empezar las pruebas. Las de quienes ya no lo están siguen bloqueadas.
- **30 dic, base de `main` del servidor (sin publicar):** se carga lo último de SISRES (pacientes, servicios, captaciones, también las pendientes de cierre, y tickets), se aplican las migraciones 182 a 185 y las cuentas de aeropuerto pasan a su cargo con su sede. 1.150 servicios que en SISRES ya estaban cerrados y aquí seguían abiertos quedan con su estado de SISRES. La copia completa de SISRES queda en un esquema aparte, sin acceso desde la app.
- **30 dic, app de `main` (privada):** corre el código del PR 508 para las pruebas. Se probó con una cuenta temporal por cargo; las cuentas y los datos de prueba ya se borraron.
- **31 dic, `dev` y `staging`:** publican los PR 508 y 509 con las migraciones 184 a 187. En `staging` se probó la captación completa (crear, dejar pendiente, cerrar, PDF y Excel) con tres cuentas temporales, ya borradas junto con sus datos.
- **31 dic, base de `main` del servidor (sin publicar):** 2.145 servicios traídos de SISRES después de la migración 163 toman el centro de su vehículo, con la misma regla (1.494 CRA Bogotá y 651 CRA Medellín). Antes se guardó la lista para deshacerlo, y el paso queda en los guiones del corte. Siguen sin centro 2.719: 915 del vehículo del issue #347 y 1.804 sin vehículo registrado.

**Falta para producción:** promover `dev` → `staging` → `main`, cargar los usuarios, acordar la fecha del corte, copiar de nuevo la base con sus migraciones pendientes y cambiar el dominio.

## Setup de Vercel y Supabase en la nube (respaldo)

1. **Supabase**: proyecto `SISMANTO_Staging` en `aerosanidad's Org`. La integración Supabase↔Vercel sincroniza `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` a Production y Preview. Hoy Production también apunta a staging porque aún no existe la base de producción.
2. **Secretos del repo**: `VERCEL_TOKEN` (token creado en el team `tecnicoaerosanidad`), `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, y `DATABASE_URL_STAGING`: URI de *Session pooler* de `SISMANTO_Staging` (Supabase → Connect). El host directo es solo IPv6 y los runners de GitHub no lo alcanzan.
3. **Deployment Protection**: *Vercel Authentication* desactivada. Hobby solo admite un miembro en el team, así que con la protección activa León y David no podrían abrir las previews. Se vuelve a activar en el go-live. Mientras tanto no compartas esas URLs fuera del equipo.
4. **Variables pendientes en Vercel**: `AZURE_*`, `ONEDRIVE_*`, `ANTHROPIC_API_KEY` (facturas y chat de IA), `NOTIFICATIONS_MAIL_FROM` más, para enviar correo, o bien `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS` (HostGator u otro SMTP, lo que usaba SISRES) o bien `AZURE_*` (Microsoft Graph); y `CRON_SECRET`. Sin ellas esas funciones no operan; el resto de la app sí.
5. **Supabase Free**: pausa los proyectos tras 7 días sin actividad; `.github/workflows/supabase-keepalive.yml` los mantiene activos (variable del repo `SUPABASE_KEEPALIVE_TARGETS`: una línea `<url> <anon key>` por proyecto).

## Selector de roles ("Ver como…")

Solo para probar: un ADMIN elige un rol en el pie del menú lateral y el sistema se ve exactamente como lo ve ese rol (menú, redirecciones y datos, porque el RLS lee el rol del usuario real de la sesión). Por debajo cambia la sesión a un usuario de prueba `test.<rol>@sismanto.test` (sin contraseña ni buzón) y un banner amarillo permite volver a ADMIN. Cada cambio queda en la bitácora con el administrador real.

- **Se activa** con `ROLE_SWITCHER_ENABLED=true`: en `.env.local` (local) y en las variables de `dev` o `staging` en el servidor (hoy sin definir). En Vercel, en el entorno **Preview**. Sin la variable, o con `VERCEL_ENV=production`, no existe ni responde. **Nunca definirla en Production.** `VERCEL_ENV` no existe fuera de Vercel: en el servidor propio la única barrera es no definir `ROLE_SWITCHER_ENABLED` en producción.
- **Usuarios de prueba:** `npm run db:seed-role-users` (idempotente; solo corre contra `SISMANTO_Staging`, en la nube). Todavía no admite las bases de `dev` y `staging` del servidor.
- **Límite:** OVEM, MEDICO y AUXILIAR_ENFERMERIA ven "Mis servicios" vacío hasta que se les asigne un vehículo o servicio.
- Los usuarios `[TEST]` aparecen en Administración → Usuarios.

## Subdominio de pruebas (`sismanto.aerosanidadeinterassist.com`)

> Plan anterior, con Vercel. Las pruebas ahora están en `staging-sismanto…` (ver «Despliegues») y este dominio queda para producción.

Pasos manuales **pendientes**: ninguno está hecho ni se hace desde el repo. `deploy.yml` hoy solo publica en `sismanto-dev.vercel.app` y `sismanto-staging.vercel.app`. Qué rama (`dev` o `staging`) quedará detrás del subdominio está **sin decidir**: el alias se fija por rama.

| # | Paso | Dónde | Verificado en el código |
|---|---|---|---|
| 1 | Agregar el dominio al proyecto `sismanto` de Vercel y crear el registro DNS que Vercel indique | Vercel y el proveedor del DNS | NO VERIFICADO: depende de paneles externos. Sin el dominio en el proyecto, `vercel alias set` falla. |
| 2 | Cambiar el alias de `.github/workflows/deploy.yml` (variable `ALIAS`, hoy `sismanto-staging.vercel.app` para `staging` y `sismanto-dev.vercel.app` para el resto) | Repo, PR aparte | Sí: es una expresión por rama. Un alias que falla solo avisa (`::warning::`), no rompe el despliegue. Este PR no toca el workflow. |
| 3 | Fijar `NEXT_PUBLIC_APP_URL` con la URL pública (sin `/` final) en el entorno **Preview** de Vercel y volver a desplegar | Vercel | Sí: la leen `src/lib/tickets-correo.ts` (sin ella los correos de tickets salen sin enlace) y `src/lib/formatos-ti/servidor.ts` (si falta, usa el host de la petición). Como empieza con `NEXT_PUBLIC_`, entra en el build: cambiarla exige un despliegue nuevo. `dev` y `staging` comparten Preview: el mismo valor sirve a los dos salvo que se limite por rama (NO VERIFICADO). |
| 4 | Que exista `SUPABASE_SERVICE_ROLE_KEY` en Preview: sin ella el login por cédula no funciona | Vercel | Sí: `resolverEmailLogin` (`src/app/api/actions/auth.ts`) devuelve `null` si falta y la cédula se rechaza como «Usuario o contraseña incorrectos». El login con correo sigue sirviendo. Si la integración Supabase↔Vercel ya la sincroniza: NO VERIFICADO; se comprueba en Administración → Estado del entorno (muestra si tiene valor, nunca el valor). |
| 5 | Elegir un proveedor de correo y cargar sus variables en Preview (o en Administración → Configuración general, que pisa a las variables) | Vercel o la app | Sí, `src/lib/notifications/proveedor-correo.ts`: SMTP necesita `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` y `NOTIFICATIONS_MAIL_FROM` (`SMTP_PORT` por defecto 465); Graph necesita `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` y `NOTIFICATIONS_MAIL_FROM`. Con los dos gana SMTP. Sin ninguno, `enviarCorreo` devuelve OK **sin enviar nada**. Que el buzón o la app de Azure acepten el envío: NO VERIFICADO. |
| 6 | `ROLE_SWITCHER_ENABLED=true` solo en **Preview** | Vercel | Sí, `src/lib/role-switcher.ts`: además exige `VERCEL_ENV` distinto de `production`. El despliegue de `deploy.yml` no usa `--prod`, así que cae en Preview. Nunca en Production. |

Con el selector activo, los usuarios de prueba ya sembrados en la base compartida sirven para el subdominio; no hay que volver a correr `npm run db:seed-role-users`. El guion de pruebas por rol está en `docs/GUION_PRUEBAS.md`.

## Checklist de go-live

Antes de recibir usuarios reales:

- **Vercel Pro**: uso comercial, más miembros y protección de despliegues activa de nuevo.
- **Supabase Pro para producción**: el plan Free no tiene backups ni PITR y el sistema guarda datos de pacientes.
- **GitHub Team**: branch protection sobre `dev`/`staging`/`main` (PR + CI + aprobación) y environment `production` con aprobación de Daniel; recién entonces se agrega `DATABASE_URL_PRODUCTION` y su workflow.
- Apuntar Azure/Microsoft Graph (redirect URIs y webhook de OneDrive) a la URL final.
- Apagar las cuentas personales: proyecto Vercel `aeromanto` de `daniel891025`, org `innovizar@…` de Supabase y el remote `aeromanto-legacy`.

## Prioridad #1 ahora mismo

Objetivo: que el rol **REGULACIÓN** sea el primero en poder operar el sistema en su día a día (no un módulo nuevo — el flujo core de Aeromanto que ya existía). Antes de sumar más features nuevas, hay que auditar y cerrar cualquier hueco que le impida a Regulación trabajar en `dev` sin fricción.
