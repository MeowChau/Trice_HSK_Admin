import type { Metadata } from "next";
import PetCatalogManager from "@/components/pets/PetCatalogManager";

export const metadata: Metadata = { title: "Trứng linh thú | TriceHSK Admin" };

export default function PetEggsPage() {
  return <PetCatalogManager mode="eggs" />;
}
