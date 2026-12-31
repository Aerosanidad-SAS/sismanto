---
type: feat
area: captacion
roles: ADMIN, ANALISTA, COORDINACION, REGULACION, MEDICO, AUXILIAR_ENFERMERIA, OVEM, MEDICO_AEROPUERTO, AUXILIAR_AEROPUERTO, OVEM_AEROPUERTO
migration: 184, 185
---
La captación sigue el orden de SISRES (paciente, atención y cierre SISPRO), permite registrar solo un procedimiento o una emergencia, guarda captaciones pendientes de cierre, y el médico, el auxiliar y el OVEM de aeropuerto tienen su propio cargo con el aeropuerto de su sede. Si se llena solo una parte del cierre SISPRO, avisa qué falta en vez de guardar sin esos datos.
