import type { Metadata } from "next";
import PetCatalogManager from "@/components/pets/PetCatalogManager";

export const metadata: Metadata = { title: "Linh thú | TriceHSK Admin" };

export default function PetSpeciesPage() {
  return <PetCatalogManager mode="species" />;
}
