# Contexto del proyecto (obsoleto)

Este documento quedó desactualizado y se retiró el 2026-12-09: describía Next.js 14, otro repositorio y aplicar migraciones a mano en el SQL Editor, lo que hoy está prohibido.

Fuentes vigentes:

- `CLAUDE.md`: comandos, flujo de ramas, roles, reglas de migraciones y convenciones.
- `ENTORNOS.md` y `STAGING_SETUP.md`: entornos, despliegue y base de datos.
- `UI_GUIDELINES.md`: interfaz.
- `e2e/README.md`: pruebas.

Las migraciones las aplica solo el workflow `db-migrate.yml` al mergear un PR en `dev` o `staging`. Nunca se corren a mano.
