---
type: feat
area: servicios
roles: OVEM, MEDICO, AUXILIAR_ENFERMERIA
migration: 165
---
Cuando a un OVEM, médico o auxiliar le asignan, le quitan o le cancelan un servicio, la app le avisa con sonido, vibración y un cartel arriba; si activa las notificaciones en su celular, el aviso le llega aunque tenga la app cerrada (en iPhone, con la app agregada a la pantalla de inicio).
La tabla de avisos es general (`avisos_usuario`): otros módulos, como farmacia, usan la misma vía para avisar con sonido y push.
