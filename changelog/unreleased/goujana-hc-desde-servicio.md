---
type: feat
area: servicios
roles: ADMIN, COORDINACION, MEDICO, AUXILIAR_ENFERMERIA
migration: 167, 168
despliegue: aplicar las migraciones 167 y 168 ANTES de desplegar el código (en producción, a mano). Regenerar GOUJANA_API_TOKEN en Goujana y ponerlo en Vercel; sin token funciona la búsqueda por documento.
---
En Servicios puedes abrir la historia clínica del paciente en Goujana con «Gestionar HC en Goujana» (sin conexión configurada con Goujana, se abre la búsqueda por documento).
