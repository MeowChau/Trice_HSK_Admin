export const petTiers = ["common", "rare", "shiny"] as const;
export const gachaGroups = [...petTiers, "food"] as const;
export const petForms = ["baby", ...petTiers] as const;
export type PetTier = (typeof petTiers)[number];
export type GachaGroup = (typeof gachaGroups)[number];
export type PetForm = (typeof petForms)[number];
export type PetSkill = "resource" | "exam" | "streak" | "discount";

export const petFormLabel: Record<PetForm, string> = {
  baby: "Sơ sinh",
  common: "Thường",
  rare: "Hiếm",
  shiny: "Lấp lánh",
};
export const gachaGroupLabel: Record<GachaGroup, string> = {
  common: "Trứng thường",
  rare: "Trứng hiếm",
  shiny: "Trứng lấp lánh",
  food: "Thức ăn",
};
export const petSkillLabel: Record<PetSkill, string> = {
  resource: "Gia tăng Linh Thạch",
  exam: "Mở đề thi",
  streak: "Bảo vệ chuỗi ngày học",
  discount: "Giảm giá cửa hàng",
};

export interface PetItem {
  code: string;
  name: string;
  description: string;
  image: string;
  enabled: boolean;
}
export interface PetSpecies extends PetItem {
  skill: PetSkill;
  images?: Partial<Record<PetForm, string>>;
  animations: Partial<Record<PetForm, string>>;
}
export interface PetEgg extends PetItem {
  species: string;
  tier: PetTier;
  hours: number;
  price: number | null;
  animation?: string;
}
interface PetFood extends PetItem {
  price: number;
  exp: number;
}
interface PetSkin extends PetItem {
  species: string;
  price: number;
}
export interface GachaPrize {
  code: string;
  weight: number;
  quantity: number;
  enabled: boolean;
}
export interface PetCatalog {
  species: PetSpecies[];
  eggs: PetEgg[];
  foods: PetFood[];
  skins: PetSkin[];
  rates: Record<GachaGroup, number>;
  prizes: Record<GachaGroup, GachaPrize[]>;
  rules: {
    resource: [number, number, number];
    exam: [number, number, number];
    streak: [number, number, number];
    discount: [number, number, number];
    bonusLimit: number;
    discountLimit: number;
    discountDays: number;
  };
  spinPrice: number;
  starterEgg: string | null;
  dailyFood: string;
}
export interface PetCatalogSnapshot {
  version: number;
  catalog: PetCatalog;
}

export function percentToBasisPoints(text: string): number | null {
  const input = text.trim().replace(",", ".");
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(input)) return null;
  const [whole, fraction = ""] = input.split(".");
  const points = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return points <= 10000 ? points : null;
}

export function priceFromInput(text: string, minimum = 0): number | null {
  const input = text.trim();
  if (!/^\d{1,7}$/.test(input)) return null;
  const price = Number(input);
  return price >= minimum && price <= 1000000 ? price : null;
}

function upsert<T extends PetItem>(items: T[], value: T): T[] {
  return items.some((item) => item.code === value.code)
    ? items.map((item) => (item.code === value.code ? value : item))
    : [...items, value];
}

export function saveEggDraft(
  catalog: PetCatalog,
  egg: PetEgg,
  inGacha: boolean,
  starter: boolean,
): PetCatalog {
  const prizes = { ...catalog.prizes };
  const existing = petTiers
    .flatMap((tier) => prizes[tier])
    .find((item) => item.code === egg.code);
  for (const tier of petTiers)
    prizes[tier] = prizes[tier].filter((item) => item.code !== egg.code);
  if (inGacha || existing) {
    prizes[egg.tier] = [
      ...prizes[egg.tier],
      {
        code: egg.code,
        weight: existing?.weight ?? 1,
        quantity: 1,
        enabled: inGacha && egg.enabled,
      },
    ];
  }
  const starterEgg =
    starter && egg.enabled && egg.tier === "common"
      ? egg.code
      : catalog.starterEgg === egg.code
        ? null
        : catalog.starterEgg;
  return { ...catalog, eggs: upsert(catalog.eggs, egg), prizes, starterEgg };
}

export function saveSpeciesDraft(
  catalog: PetCatalog,
  species: PetSpecies,
): PetCatalog {
  const updated = { ...catalog, species: upsert(catalog.species, species) };
  if (species.enabled) return updated;
  const affected = new Set(
    catalog.eggs
      .filter((egg) => egg.species === species.code)
      .map((egg) => egg.code),
  );
  const prizes = { ...catalog.prizes };
  for (const tier of petTiers)
    prizes[tier] = prizes[tier].map((item) =>
      affected.has(item.code) ? { ...item, enabled: false } : item,
    );
  return {
    ...updated,
    prizes,
    starterEgg:
      catalog.starterEgg && affected.has(catalog.starterEgg)
        ? null
        : catalog.starterEgg,
  };
}

export function gachaError(catalog: PetCatalog): string {
  const empty = gachaGroups.find(
    (group) =>
      (catalog.rates[group] > 0 || group === "shiny") &&
      !catalog.prizes[group].some((prize) => prize.enabled),
  );
  return empty
    ? gachaGroupLabel[empty] + " cần ít nhất một phần thưởng đang bật."
    : "";
}
