"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { CatalogosCaptacion } from "@/app/api/actions/captacion";
import { FormularioCaptacion } from "@/components/captacion/formulario-captacion";
import { FormularioProcedimientos } from "@/components/captacion/formulario-procedimientos";

interface Props {
  catalogos: CatalogosCaptacion;
  obligatorios: string[];
  medicoPorDefecto: string;
  sede: string | null;
  puedeCompleta: boolean;
  puedeCierre: boolean;
}

const MODOS = [
  { valor: "completa", nombre: "Captación completa", detalle: "Paciente, atención y cierre SISPRO." },
  { valor: "procedimiento", nombre: "Solo procedimiento", detalle: "Paciente y los procedimientos realizados." },
  { valor: "emergencia", nombre: "Solo emergencia", detalle: "Paciente y el tipo de emergencia." },
] as const;

type Modo = (typeof MODOS)[number]["valor"];

/** «¿Qué va a registrar?»: los tres modos del formulario combinado de SISRES. */
export function NuevaCaptacion({ catalogos, obligatorios, medicoPorDefecto, sede, puedeCompleta, puedeCierre }: Props) {
  const [modo, setModo] = useState<Modo>(puedeCompleta ? "completa" : "procedimiento");
  const modos = MODOS.filter((m) => puedeCompleta || m.valor !== "completa");

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle id="que-registra">¿Qué vas a registrar?</CardTitle>
        </CardHeader>
        <CardContent role="radiogroup" aria-labelledby="que-registra" className="grid gap-3 sm:grid-cols-3">
          {modos.map((m) => (
            <label key={m.valor} className={`flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm ${modo === m.valor ? "border-primary bg-muted" : ""}`}>
              <input type="radio" name="modo-captacion" className="mt-1" checked={modo === m.valor} onChange={() => setModo(m.valor)} />
              <span>
                <span className="block font-medium">{m.nombre}</span>
                <span className="text-muted-foreground">{m.detalle}</span>
              </span>
            </label>
          ))}
        </CardContent>
      </Card>

      {modo === "completa" ? (
        <FormularioCaptacion catalogos={catalogos} obligatorios={obligatorios} medicoPorDefecto={medicoPorDefecto} sede={sede} puede={{ editar: true, cierre: puedeCierre }} />
      ) : (
        <FormularioProcedimientos key={modo} aeropuertos={catalogos.aeropuertosAtencion} sede={sede} modo={modo} />
      )}
    </div>
  );
}
