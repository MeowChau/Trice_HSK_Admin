import type { Metadata } from "next";
import PetEconomyManager from "@/components/pets/PetEconomyManager";

export const metadata: Metadata = {
  title: "Giá vật phẩm & tỉ lệ | TriceHSK Admin",
};

export default function PetEconomyPage() {
  return <PetEconomyManager />;
}
