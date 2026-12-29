import { test, expect, type Page } from "@playwright/test";
import { VEHICULO_PRUEBA } from "../../fixtures/datos";
import { centroDe, type RolClave } from "../../fixtures/roles";
import { usarRol } from "../../fixtures/usar-rol";

// #383: Regulación ya no repite la tripulación de ayer ni mueve servicios en silencio; confirma los servicios programados.
// Estos casos son de SOLO LECTURA: no guardan tripulación ni confirman servicios (eso cambiaría la tripulación real del
// móvil de prueba y soltaría a personas de otros vehículos; ver «R-383-04 / R-383-05» en e2e/COBERTURA.md).
// Los IDs R-383-nn son provisionales: el plan PLAN_PRUEBAS_REGULACION_OVEM.md no está en el repositorio.

const REGULADORES: RolClave[] = ["REGULACION_MDE", "REGULACION_BOG"];

/** El botón «Tripulación» de la tarjeta del móvil de prueba en la sala de control (la tarjeta más chica que lo contiene). */
const botonTripulacion = (page: Page, placa: string) =>
  page
    .locator("div", { has: page.getByText(placa, { exact: true }) })
    .filter({ has: page.getByRole("button", { name: "Tripulación" }) })
    .last()
    .getByRole("button", { name: "Tripulación" });

for (const clave of REGULADORES) {
  const placa = VEHICULO_PRUEBA[centroDe(clave)!];

  test.describe(`${clave}`, () => {
    usarRol(clave);

    test("R-383-01: la sala de control no ofrece «Repetir tripulación de ayer»", async ({ page }) => {
      await page.goto("/regulacion");
      // La pantalla cargó de verdad (si no, la ausencia del botón no probaría nada).
      await expect(page.getByRole("heading", { name: "Sala de control" })).toBeVisible();
      await expect(botonTripulacion(page, placa)).toBeVisible();

      await expect(page.getByRole("button", { name: /repetir tripulaci[oó]n/i })).toHaveCount(0);
      await expect(page.getByText(/repetir tripulaci[oó]n/i)).toHaveCount(0);
    });

    test("R-383-02: el diálogo de tripulación no repite la de ayer y cancelar no abre la confirmación", async ({ page }) => {
      await page.goto("/regulacion");
      await botonTripulacion(page, placa).click();

      const dialogo = page.getByRole("dialog");
      await expect(dialogo.getByRole("heading", { name: `Tripulación — ${placa}` })).toBeVisible();
      await expect(dialogo.getByRole("button", { name: /repetir/i })).toHaveCount(0);
      // Sin elegir a nadie no hay nada que guardar.
      await expect(dialogo.getByRole("button", { name: "Guardar tripulación" })).toBeDisabled();

      await dialogo.getByRole("button", { name: "Cancelar", exact: true }).click();
      await expect(dialogo).toBeHidden();
      // Solo se pide confirmar después de GUARDAR una tripulación.
      await expect(page.getByRole("heading", { name: /Confirmar servicios programados/ })).toHaveCount(0);
    });

    test("R-383-03: «Por confirmar» solo marca servicios PROGRAMADO con vehículo (sala de control y lista)", async ({ page }) => {
      // Sala de control: «Servicios del día».
      await page.goto("/regulacion");
      await expect(page.getByText("Servicios del día")).toBeVisible();
      for (const texto of await page.locator("tr", { hasText: "Por confirmar" }).allInnerTexts()) {
        expect(texto, `«Por confirmar» en un servicio sin vehículo: ${texto.replace(/\s+/g, " ")}`).not.toContain("Sin vehículo");
      }

      // Lista de servicios (vista de escritorio): la marca solo va con PROGRAMADO y con vehículo.
      await page.goto("/servicios");
      await expect(page.locator("main tbody tr").first()).toBeVisible();
      for (const texto of await page.locator("main tr", { hasText: "Por confirmar" }).allInnerTexts()) {
        const fila = texto.replace(/\s+/g, " ");
        expect(fila, `«Por confirmar» fuera de PROGRAMADO: ${fila}`).toContain("PROGRAMADO");
        expect(fila, `«Por confirmar» en un servicio sin vehículo: ${fila}`).not.toContain("Sin vehículo");
      }
    });
  });
}
