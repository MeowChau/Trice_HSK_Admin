"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Button from "@/components/ui/button/Button";
import {
  gachaGroupLabel,
  gachaGroups,
  percentToBasisPoints,
  priceFromInput,
} from "@/lib/pet-catalog";
import type { GachaGroup, PetCatalog } from "@/lib/pet-catalog";
import { errorMessage } from "@/lib/error-message";
import {
  PetCatalogNotice,
  PetCatalogUnavailable,
  petControl,
  petLabel,
  petPanel,
} from "./PetCatalogControls";
import { usePetCatalog } from "./usePetCatalog";

const priceSections = {
  eggs: "Trứng",
  foods: "Thức ăn",
  skins: "Trang phục",
} as const;
type Section = keyof typeof priceSections;
const formatter = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });

function extractForm(catalog: PetCatalog) {
  return {
    spin: String(catalog.spinPrice),
    rates: Object.fromEntries(
      gachaGroups.map((group) => [group, String(catalog.rates[group] / 100)]),
    ) as Record<GachaGroup, string>,
    prices: {
      eggs: Object.fromEntries(
        catalog.eggs.map((entry) => [
          entry.code,
          entry.price === null ? "" : String(entry.price),
        ]),
      ),
      foods: Object.fromEntries(
        catalog.foods.map((entry) => [entry.code, String(entry.price)]),
      ),
      skins: Object.fromEntries(
        catalog.skins.map((entry) => [entry.code, String(entry.price)]),
      ),
    },
  };
}

function requirePrice(input: string, name: string, min = 0) {
  const value = priceFromInput(input, min);
  if (value === null)
    throw new Error(
      "Giá của " +
        name +
        " phải là số nguyên từ " +
        formatter.format(min) +
        " đến 1.000.000 LT.",
    );
  return value;
}

function buildCatalog(
  catalog: PetCatalog,
  form: ReturnType<typeof extractForm>,
): PetCatalog {
  const rates = { ...catalog.rates };
  for (const group of gachaGroups) {
    const value = percentToBasisPoints(form.rates[group]);
    if (value === null)
      throw new Error(
        gachaGroupLabel[group] +
          " cần tỉ lệ từ 0% đến 100%, tối đa hai chữ số thập phân.",
      );
    rates[group] = value;
  }
  if (Object.values(rates).reduce((sum, value) => sum + value, 0) !== 10000)
    throw new Error("Tổng tỉ lệ Gacha phải bằng 100%.");
  return {
    ...catalog,
    spinPrice: requirePrice(form.spin, "lượt quay Gacha", 1),
    rates,
    eggs: catalog.eggs.map((egg) => ({
      ...egg,
      price:
        egg.tier === "shiny" || form.prices.eggs[egg.code].trim() === ""
          ? null
          : requirePrice(form.prices.eggs[egg.code], egg.name),
    })),
    foods: catalog.foods.map((food) => ({
      ...food,
      price: requirePrice(form.prices.foods[food.code], food.name),
    })),
    skins: catalog.skins.map((skin) => ({
      ...skin,
      price: requirePrice(form.prices.skins[skin.code], skin.name),
    })),
  };
}

function EconomyForm({
  catalog,
  saving,
  onSave,
}: {
  catalog: PetCatalog;
  saving: boolean;
  onSave: (value: PetCatalog) => Promise<void>;
}) {
  const [form, setForm] = useState(() => extractForm(catalog));
  const [section, setSection] = useState<Section>("eggs");
  const [error, setError] = useState("");
  const total = gachaGroups.map((group) =>
    percentToBasisPoints(form.rates[group]),
  );
  const points = total.some((value) => value === null)
    ? null
    : total.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const changed = JSON.stringify(form) !== JSON.stringify(extractForm(catalog));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !changed) return;
    setError("");
    try {
      await onSave(buildCatalog(catalog, form));
    } catch (cause) {
      setError(errorMessage(cause, "Không lưu được giá và tỉ lệ Gacha."));
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <PetCatalogNotice error message={error} />
      <fieldset
        disabled={saving}
        className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(17rem,0.75fr)_minmax(0,1fr)]"
      >
        <section
          className={petPanel + " space-y-5 p-5"}
          aria-labelledby="gacha-title"
        >
          <h2
            id="gacha-title"
            className="text-lg font-semibold text-gray-900 dark:text-white"
          >
            Quay Gacha
          </h2>
          <label className="block">
            <span className={petLabel}>Giá mỗi lượt quay (LT)</span>
            <input
              className={petControl + " mt-1.5 tabular-nums"}
              inputMode="numeric"
              maxLength={7}
              value={form.spin}
              onChange={(event) =>
                setForm({ ...form, spin: event.target.value })
              }
            />
          </label>
          <div className="grid grid-cols-2 gap-4">
            {gachaGroups.map((group) => (
              <label key={group} className="min-w-0">
                <span className={petLabel}>{gachaGroupLabel[group]}</span>
                <div className="relative mt-1.5">
                  <input
                    className={petControl + " pr-8 tabular-nums"}
                    inputMode="decimal"
                    maxLength={6}
                    value={form.rates[group]}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        rates: { ...form.rates, [group]: event.target.value },
                      })
                    }
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-gray-500 dark:text-gray-400">
                    %
                  </span>
                </div>
              </label>
            ))}
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-gray-100 pt-3 dark:border-gray-800">
            <span className={petLabel}>Tổng tỉ lệ</span>
            <span
              aria-live="polite"
              className={
                "text-sm font-semibold tabular-nums " +
                (points === 10000
                  ? "text-success-600 dark:text-success-400"
                  : "text-error-600 dark:text-error-400")
              }
            >
              {points === null
                ? "Tỉ lệ chưa hợp lệ"
                : formatter.format(points / 100) + "% / 100%"}
            </span>
          </div>
        </section>
        <section
          className={petPanel + " min-w-0 p-5"}
          aria-labelledby="prices-title"
        >
          <h2
            id="prices-title"
            className="text-lg font-semibold text-gray-900 dark:text-white"
          >
            Giá vật phẩm
          </h2>
          <div
            className="mt-4 flex flex-wrap gap-1 rounded-lg bg-gray-100 p-1 dark:bg-white/5"
            role="group"
            aria-label="Nhóm vật phẩm"
          >
            {(Object.keys(priceSections) as Section[]).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={section === key}
                onClick={() => setSection(key)}
                className={
                  "rounded-md px-3 py-2 text-sm font-medium " +
                  (section === key
                    ? "bg-white text-brand-600 shadow-xs dark:bg-gray-800 dark:text-brand-300"
                    : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100")
                }
              >
                {priceSections[key]}
              </button>
            ))}
          </div>
          <ul className="mt-3 divide-y divide-gray-100 dark:divide-gray-800">
            {catalog[section].map((entry) => {
              const unavailable = "tier" in entry && entry.tier === "shiny";
              const sellableEgg = "tier" in entry && entry.tier !== "shiny";
              return (
                <li
                  key={entry.code}
                  className="grid grid-cols-[minmax(0,1fr)_6.5rem] items-center gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_9rem]"
                >
                  <div className="min-w-0">
                    <p className="wrap-break-word text-sm font-medium text-gray-800 dark:text-gray-200">
                      {entry.name}
                    </p>
                    <p className="mt-0.5 wrap-break-word text-xs text-gray-500 dark:text-gray-400">
                      {entry.code}
                      {entry.enabled ? "" : " · Đã tắt"}
                    </p>
                  </div>
                  {unavailable ? (
                    <span className="text-right text-xs text-gray-500 dark:text-gray-400">
                      Chỉ qua Gacha
                    </span>
                  ) : (
                    <label className="relative block">
                      <span className="sr-only">Giá {entry.name} (LT)</span>
                      <input
                        className={
                          petControl + " h-9 pr-8 text-right tabular-nums"
                        }
                        inputMode="numeric"
                        maxLength={7}
                        placeholder={sellableEgg ? "Không bán" : undefined}
                        value={form.prices[section][entry.code]}
                        onChange={(event) =>
                          setForm({
                            ...form,
                            prices: {
                              ...form.prices,
                              [section]: {
                                ...form.prices[section],
                                [entry.code]: event.target.value,
                              },
                            },
                          })
                        }
                      />
                      <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-gray-500 dark:text-gray-400">
                        LT
                      </span>
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
          {catalog[section].length === 0 && (
            <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">
              Chưa có vật phẩm.
            </p>
          )}
        </section>
      </fieldset>
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={!changed || saving}
          onClick={() => {
            setForm(extractForm(catalog));
            setError("");
          }}
        >
          Đặt lại
        </Button>
        <Button size="sm" type="submit" disabled={!changed || saving}>
          {saving ? "Đang lưu…" : "Lưu giá và tỉ lệ"}
        </Button>
      </div>
    </form>
  );
}

export default function PetEconomyManager() {
  const { snapshot, loading, loadError, saving, notice, reload, save } =
    usePetCatalog();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">
          Giá vật phẩm &amp; tỉ lệ
        </h1>
        {snapshot && (
          <Button
            size="sm"
            variant="outline"
            disabled={loading || saving}
            onClick={() => void reload()}
          >
            Tải lại cấu hình
          </Button>
        )}
      </div>
      <PetCatalogNotice message={notice} />
      {!snapshot || loading ? (
        <PetCatalogUnavailable
          loading={loading}
          error={loadError}
          onRetry={() => void reload()}
        />
      ) : (
        <EconomyForm
          key={snapshot.version}
          catalog={snapshot.catalog}
          saving={saving}
          onSave={save}
        />
      )}
    </div>
  );
}
