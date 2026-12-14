import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { studyDate } from '../utils/study-date';
import type { LearningSource } from '../learning-scores/score-types';

export const TIERS = ['common', 'rare', 'shiny'] as const;
export const SKILLS = ['resource', 'exam', 'streak', 'discount'] as const;
export const GROUPS = [...TIERS, 'food'] as const;
export type Tier = (typeof TIERS)[number];
export type Skill = (typeof SKILLS)[number];
type Group = (typeof GROUPS)[number];
type PetForm = Tier | 'baby';

interface CatalogItem {
  code: string;
  name: string;
  description: string;
  image: string;
  enabled: boolean;
}

export interface Species extends CatalogItem {
  skill: Skill;
  images?: Partial<Record<PetForm, string>>;
  animations: Partial<Record<PetForm, string>>;
}

export interface EggProduct extends CatalogItem {
  species: string;
  tier: Tier;
  hours: number;
  price: number | null;
  animation?: string;
}

export interface Food extends CatalogItem {
  price: number;
  exp: number;
}

export interface Skin extends CatalogItem {
  species: string;
  price: number;
}

export interface Prize {
  code: string;
  weight: number;
  quantity: number;
  enabled: boolean;
}

export interface PetCatalog {
  species: Species[];
  eggs: EggProduct[];
  foods: Food[];
  skins: Skin[];
  rates: Record<Group, number>;
  prizes: Record<Group, Prize[]>;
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

const item = (code: string, name: string): CatalogItem => ({
  code,
  name,
  description: '',
  image: '',
  enabled: true,
});

const species: Species[] = [
  { ...item('thanh-long', 'Thanh Long'), skill: 'resource', animations: {} },
  { ...item('bach-ho', 'Bạch Hổ'), skill: 'exam', animations: {} },
  { ...item('chu-tuoc', 'Chu Tước'), skill: 'streak', animations: {} },
  { ...item('cuu-vi-ho', 'Cửu Vĩ Hồ'), skill: 'discount', animations: {} },
];
const tierNames = ['Thường', 'Hiếm', 'Lấp lánh'];
const eggs = species.flatMap((pet) =>
  TIERS.map((tier, index) => ({
    ...item(pet.code + '-' + tier, pet.name + ' · ' + tierNames[index]),
    species: pet.code,
    tier,
    hours: [2, 6, 12][index],
    price: [180, 520, null][index],
  })),
);
const prize = (code: string, quantity = 1): Prize => ({
  code,
  weight: 1,
  quantity,
  enabled: true,
});

export const defaultCatalog: PetCatalog = {
  species,
  eggs,
  foods: [
    { ...item('regular', 'Thức ăn thường'), price: 12, exp: 20 },
    { ...item('nutritious', 'Thức ăn bổ dưỡng'), price: 24, exp: 30 },
    { ...item('premium', 'Thức ăn cao cấp'), price: 42, exp: 40 },
  ],
  skins: species.flatMap((pet) =>
    ['Đơn giản', 'Cổ trang', 'Chiến thần'].map((name, index) => ({
      ...item(pet.code + '-skin-' + (index + 1), pet.name + ' · ' + name),
      species: pet.code,
      price: [240, 480, 840][index],
    })),
  ),
  rates: { common: 5000, rare: 2500, shiny: 500, food: 2000 },
  prizes: {
    common: eggs
      .filter((egg) => egg.tier === 'common')
      .map((egg) => prize(egg.code)),
    rare: eggs
      .filter((egg) => egg.tier === 'rare')
      .map((egg) => prize(egg.code)),
    shiny: eggs
      .filter((egg) => egg.tier === 'shiny')
      .map((egg) => prize(egg.code)),
    food: [prize('regular', 5), prize('nutritious', 5), prize('premium', 4)],
  },
  rules: {
    resource: [5, 10, 15],
    exam: [20, 10, 5],
    streak: [1, 2, 3],
    discount: [10, 15, 30],
    bonusLimit: 10,
    discountLimit: 200,
    discountDays: 5,
  },
  spinPrice: 360,
  starterEgg: 'thanh-long-common',
  dailyFood: 'regular',
};

export const LEVEL_EXP = [
  0, 20, 40, 70, 100, 130, 170, 210, 250, 300, 350, 410, 480, 560, 640,
];

export function petLevel(exp: number): number {
  return LEVEL_EXP.filter((threshold) => exp >= threshold).length;
}

export function petTier(tier: Tier, exp: number): Tier | 'baby' {
  const level = petLevel(exp);
  if (level < 5) return 'baby';
  return TIERS[Math.min(2, TIERS.indexOf(tier) + Math.floor(level / 5) - 1)];
}

export function pkAward(level: number, won: boolean | null): number {
  const base = won === null ? 8 : won ? 10 : 6;
  const multiplier = level >= 7 ? 1.4 : level >= 4 ? 1.2 : 1;
  return Math.round(base * multiplier);
}

export function dateOffset(day: string, offset: number): string {
  return new Date(Date.parse(day + 'T00:00:00Z') + offset * 86400000)
    .toISOString()
    .slice(0, 10);
}

export function weekStart(now: Date): string {
  const day = studyDate(now);
  const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
  return dateOffset(day, -((weekday + 6) % 7));
}

export function streakAward(days: number): number {
  if (days <= 0 || days % 5) return 0;
  return days <= 30 ? 15 + 2 * days : 50;
}

export function examAward(earned: number, max: number, hsk: number): number {
  return (
    15 +
    Math.floor((25 * Math.max(0, Math.min(max, earned))) / max) +
    (hsk >= 7 ? 6 : hsk >= 4 ? 3 : 0)
  );
}

export function examFingerprint(items: LearningSource['items']): string {
  const questionIds = items.map(({ id }) => id).sort((a, b) => a - b);
  return createHash('sha256').update(JSON.stringify(questionIds)).digest('hex');
}

function invalid(message: string): never {
  throw new BadRequestException(message);
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return invalid('Cấu hình phải là một đối tượng.');
  return value as Record<string, unknown>;
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.length > 250)
    return invalid('Danh mục phải là một danh sách tối đa 250 mục.');
  return value;
}

function integer(value: unknown, min: number, max: number): number {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  )
    return invalid('Giá trị số trong cấu hình không hợp lệ.');
  return value;
}

function label(value: unknown, max: number, empty = false): string {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    (!empty && !value.trim())
  )
    return invalid('Tên hoặc mô tả trong cấu hình không hợp lệ.');
  return value.trim();
}

function asset(value: unknown): string {
  const url = label(value, 500, true);
  if (url && !/^(https:\/\/[^/\s]+(?:[/?#]|$)|\/(?!\/))/i.test(url))
    return invalid('Ảnh và hoạt ảnh phải dùng đường dẫn nội bộ hoặc HTTPS.');
  return url;
}

function code(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(value))
    return invalid('Mã danh mục không hợp lệ.');
  return value;
}

function enabled(value: unknown): boolean {
  if (typeof value !== 'boolean') return invalid('Trạng thái không hợp lệ.');
  return value;
}

function selection<T extends string>(value: unknown, options: readonly T[]): T {
  const selected = options.find((option) => option === value);
  if (!selected) return invalid('Loại linh thú hoặc vật phẩm không hợp lệ.');
  return selected;
}

function catalogItem(raw: Record<string, unknown>): CatalogItem {
  return {
    code: code(raw.code),
    name: label(raw.name, 100),
    description: label(raw.description ?? '', 1000, true),
    image: asset(raw.image ?? ''),
    enabled: enabled(raw.enabled),
  };
}

function formArtwork(input: unknown): Partial<Record<PetForm, string>> {
  const paths = object(input ?? {});
  return Object.fromEntries(
    (['baby', ...TIERS] as const)
      .filter((form) => paths[form] !== undefined)
      .map((form) => [form, asset(paths[form])]),
  );
}

function unique<T extends { code: string }>(items: T[]): T[] {
  if (new Set(items.map((entry) => entry.code)).size !== items.length)
    return invalid('Mã danh mục bị trùng.');
  return items;
}

export function validateCatalog(input: unknown): PetCatalog {
  const given = object(input);
  const species = unique(
    list(given.species).map((entry): Species => {
      const raw = object(entry);
      const images = formArtwork(raw.images);
      return {
        ...catalogItem(raw),
        skill: selection(raw.skill, SKILLS),
        ...(Object.keys(images).length ? { images } : {}),
        animations: formArtwork(raw.animations),
      };
    }),
  );
  const knownSpecies = (value: unknown) => {
    const id = code(value);
    if (!species.some((pet) => pet.code === id))
      return invalid('Loài linh thú chưa có trong danh mục.');
    return id;
  };
  const eggs = unique(
    list(given.eggs).map((entry): EggProduct => {
      const raw = object(entry);
      const tier = selection(raw.tier, TIERS);
      const price = raw.price === null ? null : integer(raw.price, 0, 1000000);
      const animation = asset(raw.animation ?? '');
      if (tier === 'shiny' && price !== null)
        return invalid('Trứng lấp lánh chỉ qua Gacha.');
      return {
        ...catalogItem(raw),
        tier,
        price,
        species: knownSpecies(raw.species),
        hours: integer(raw.hours, 1, 168),
        ...(animation ? { animation } : {}),
      };
    }),
  );
  const foods = unique(
    list(given.foods).map((entry): Food => {
      const raw = object(entry);
      return {
        ...catalogItem(raw),
        price: integer(raw.price, 0, 1000000),
        exp: integer(raw.exp, 1, 640),
      };
    }),
  );
  const skins = unique(
    list(given.skins).map((entry): Skin => {
      const raw = object(entry);
      return {
        ...catalogItem(raw),
        species: knownSpecies(raw.species),
        price: integer(raw.price, 0, 1000000),
      };
    }),
  );
  const rawRates = object(given.rates);
  const rates = Object.fromEntries(
    GROUPS.map((group) => [group, integer(rawRates[group], 0, 10000)]),
  ) as PetCatalog['rates'];
  if (Object.values(rates).reduce((sum, rate) => sum + rate, 0) !== 10000)
    return invalid('Tổng tỷ lệ Gacha phải bằng 10.000 điểm cơ bản (100%).');
  const rawPrizes = object(given.prizes);
  const prizes = Object.fromEntries(
    GROUPS.map((group) => {
      const entries = unique(
        list(rawPrizes[group]).map((entry): Prize => {
          const raw = object(entry);
          const id = code(raw.code);
          const available =
            group === 'food'
              ? foods.some((food) => food.code === id && food.enabled)
              : eggs.some(
                  (egg) =>
                    egg.code === id &&
                    egg.tier === group &&
                    egg.enabled &&
                    species.some(
                      (pet) => pet.code === egg.species && pet.enabled,
                    ),
                );
          const active = enabled(raw.enabled);
          if (active && !available)
            return invalid('Vật phẩm Gacha đang bật chưa khả dụng.');
          return {
            code: id,
            weight: integer(raw.weight, 1, 100000),
            quantity: integer(raw.quantity, 1, group === 'food' ? 100 : 1),
            enabled: active,
          };
        }),
      );
      if (
        (rates[group] > 0 || group === 'shiny') &&
        !entries.some((entry) => entry.enabled)
      )
        return invalid(
          'Nhóm Gacha có tỷ lệ hoặc bảo đảm phải có phần thưởng khả dụng.',
        );
      return [group, entries];
    }),
  ) as PetCatalog['prizes'];
  const rawRules = object(given.rules);
  const effects = (
    key: Skill,
    low: number,
    high: number,
  ): [number, number, number] => {
    const values = list(rawRules[key]);
    if (values.length !== TIERS.length)
      return invalid('Phải cấu hình đủ ba phẩm chất.');
    return [
      integer(values[0], low, high),
      integer(values[1], low, high),
      integer(values[2], low, high),
    ];
  };
  const dailyFood = code(given.dailyFood);
  if (!foods.some((food) => food.code === dailyFood && food.enabled))
    return invalid('Thức ăn miễn phí phải đang hoạt động.');
  const starterEgg = given.starterEgg === null ? null : code(given.starterEgg);
  if (
    starterEgg !== null &&
    !eggs.some(
      (egg) =>
        egg.code === starterEgg &&
        egg.enabled &&
        egg.tier === 'common' &&
        species.some((pet) => pet.code === egg.species && pet.enabled),
    )
  )
    return invalid('Trứng tặng phải là trứng thường đang hoạt động.');
  return {
    species,
    eggs,
    foods,
    skins,
    rates,
    prizes,
    dailyFood,
    starterEgg,
    rules: {
      resource: effects('resource', 0, 100),
      exam: effects('exam', 1, 365),
      streak: effects('streak', 0, 31),
      discount: effects('discount', 0, 100),
      bonusLimit: integer(rawRules.bonusLimit, 0, 1000),
      discountLimit: integer(rawRules.discountLimit, 0, 1000000),
      discountDays: integer(rawRules.discountDays, 1, 365),
    },
    spinPrice: integer(given.spinPrice, 1, 1000000),
  };
}

export function drawWeighted<T>(
  choices: T[],
  weight: (value: T) => number,
  draw: (max: number) => number,
): T {
  const total = choices.reduce((sum, value) => sum + weight(value), 0);
  if (total <= 0) return invalid('Kho phần thưởng chưa hợp lệ.');
  let ticket = draw(total);
  for (const entry of choices) {
    ticket -= weight(entry);
    if (ticket < 0) return entry;
  }
  throw new Error('Invalid random index');
}
