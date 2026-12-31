// Service worker de la app: solo avisos al usuario (avisos_usuario, migración 165). No cachea nada.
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
        return self.registration.showNotification("SISMANTO", { body: "Tienes un aviso nuevo. Abre la app.", tag: "aviso", icon: "/icons/icon-192.png" });
      }
      await Promise.all(
        avisos.slice(0, 3).map((a) =>
          self.registration.showNotification(a.titulo, {
            // Solo el título (sin datos del paciente): la notificación se ve en la pantalla bloqueada. El detalle está en la app.
            body: "Abre la app para ver el detalle.",
            tag: `aviso-${a.id}`,
            icon: "/icons/icon-192.png",
            renotify: true,
            requireInteraction: a.urgente,
            vibrate: [300, 100, 300],
            data: { url: a.enlace ?? "/" },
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
