// Service worker de la app: solo avisos a la tripulación (migración 165). No cachea nada.
// El servidor manda un push SIN contenido; aquí se piden los avisos con la sesión y se muestran.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let avisos = [];
      try {
        const res = await fetch("/api/avisos", { credentials: "same-origin", cache: "no-store" });
        if (res.ok) avisos = (await res.json()).avisos ?? [];
      } catch {
        // sin red o sin sesión: se muestra el aviso genérico
      }
      // Safari exige mostrar una notificación por cada push.
      if (avisos.length === 0) {
        return self.registration.showNotification("SISRES", { body: "Tienes un aviso de servicio. Abre la app.", tag: "aviso" });
      }
      await Promise.all(
        avisos.slice(0, 3).map((a) =>
          self.registration.showNotification(a.tipo === "ASIGNADO" ? "Servicio asignado" : a.tipo === "CANCELADO" ? "Servicio cancelado" : "Cambio de servicio", {
            // Sin el nombre del paciente: la notificación se ve en la pantalla bloqueada. El detalle está en la app.
            body: "Abre la app para ver el detalle.",
            tag: `aviso-${a.id}`,
            renotify: true,
            requireInteraction: a.tipo === "ASIGNADO",
            vibrate: [300, 100, 300],
            data: { url: "/" },
          })
        )
      );
    })()
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const ventanas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (ventanas.length > 0) return ventanas[0].focus();
      return self.clients.openWindow(event.notification.data?.url ?? "/");
    })()
  );
});
