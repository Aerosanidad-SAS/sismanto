import { renderToBuffer as renderOriginal, type DocumentProps } from "@react-pdf/renderer";
import { isValidElement, type ReactElement } from "react";

// En el servidor, Next 15 arma los elementos con su React 19 interno, y @react-pdf usa el React 18 de node_modules, que los
// rechaza (error 31) y deja todos los PDF sin generar. Aquí se resuelven los componentes y se entregan como elementos de React 18.
// shortcut: solo sirve para plantillas de funciones sin hooks (las de src/lib/pdf); quitarlo al subir `react` a la 19.
const ELEMENTO_18 = Symbol.for("react.element");
const ELEMENTO_19 = Symbol.for("react.transitional.element");

type Elemento = { $$typeof: symbol; type: unknown; key: string | null; props: Record<string, unknown> };

const esElemento = (x: unknown): x is Elemento =>
  isValidElement(x) || (typeof x === "object" && x !== null && [ELEMENTO_18, ELEMENTO_19].includes((x as Elemento).$$typeof));

export function aReact18(nodo: unknown): unknown {
  if (Array.isArray(nodo)) return nodo.map(aReact18);
  if (!esElemento(nodo)) return nodo;
  if (typeof nodo.type === "function") {
    const r = aReact18((nodo.type as (p: unknown) => unknown)(nodo.props));
    return esElemento(r) && nodo.key !== null ? { ...r, key: nodo.key } : r;
  }
  const props = { ...nodo.props };
  if ("children" in props) props.children = aReact18(props.children);
  if (typeof props.render === "function") {
    const render = props.render as (...a: unknown[]) => unknown; // número de página
    props.render = (...a: unknown[]) => aReact18(render(...a));
  }
  return { $$typeof: ELEMENTO_18, type: nodo.type, key: nodo.key, ref: null, props, _owner: null, _store: {} };
}

/** renderToBuffer para las plantillas de src/lib/pdf. Usar siempre este y no el de @react-pdf/renderer. */
export function renderToBuffer(documento: ReactElement): Promise<Buffer> {
  return renderOriginal(aReact18(documento) as ReactElement<DocumentProps>);
}
