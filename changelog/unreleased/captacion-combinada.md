---
type: feat
area: captacion
roles: ADMIN, ANALISTA, COORDINACION, REGULACION, MEDICO, AUXILIAR_ENFERMERIA, OVEM, MEDICO_AEROPUERTO, AUXILIAR_AEROPUERTO, OVEM_AEROPUERTO
migration: 184, 185
---
La captación sigue el orden de SISRES (paciente, atención y cierre SISPRO), permite registrar solo un procedimiento o una emergencia, guarda captaciones pendientes de cierre, y el médico, el auxiliar y el OVEM de aeropuerto tienen su propio cargo con el aeropuerto de su sede.
- Al completar una captación pendiente, si se llena solo una parte del cierre SISPRO, la app avisa qué falta en vez de guardar sin esos datos.
- La base rechaza cualquier dato del cierre SISPRO escrito por un cargo que no lo puede llenar.
- Municipios: nombres corregidos y sin el código repetido de Rionegro.
