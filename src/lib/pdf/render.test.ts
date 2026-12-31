import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import type { ReactElement } from "react";
import { Document, Page, Text } from "@react-pdf/renderer";
import { renderToBuffer } from "./render";

// Elemento como lo arma el React 19 interno de Next.
const e19 = (type: unknown, props: Record<string, unknown>, key: string | null = null) =>
  ({ $$typeof: Symbol.for("react.transitional.element"), type, key, props }) as unknown as ReactElement;

describe("PDF con los elementos de React 19 de Next", () => {
  it("genera el PDF con componentes, listas y número de página", async () => {
    const Linea = (p: { t: string }) => e19(Text, { children: ["Dato: ", p.t] });
    const Plantilla = () =>
      e19(Document, {
        children: e19(Page, {
          children: [
            ["a", "b"].map((t) => e19(Linea, { t }, t)),
            false,
            e19(Text, { render: ({ pageNumber }: { pageNumber: number }) => `${pageNumber}` }, "pie"),
          ],
        }),
      });
    const pdf = await renderToBuffer(e19(Plantilla, {}));
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  });

  it("nadie en el servidor llama directo al renderToBuffer de @react-pdf", () => {
    const malos = (readdirSync("src/app/api", { recursive: true }) as string[])
      .filter((f) => /\.tsx?$/.test(f))
      .filter((f) => /import \{[^}]*renderToBuffer[^}]*\} from "@react-pdf\/renderer"/.test(readFileSync(`src/app/api/${f}`, "utf8")));
    assert.deepEqual(malos, []);
  });
});
