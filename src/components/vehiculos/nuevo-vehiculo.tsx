"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { VehicleForm } from "@/components/forms/vehicle-form";
import type { OperationalCenter } from "@/types";

/** Alta de vehículo desde /vehiculos: mismo formulario y mismos roles que Configuración → Vehículos (crearVehiculo). */
export function NuevoVehiculo({ centros }: { centros: OperationalCenter[] }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="mr-2 h-4 w-4" aria-hidden />
          Nuevo vehículo
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Registrar vehículo</DialogTitle>
        </DialogHeader>
        <VehicleForm
          centros={centros}
          onSuccess={() => {
            setAbierto(false);
            router.refresh();
          }}
          onCancel={() => setAbierto(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
