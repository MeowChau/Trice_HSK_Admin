"use client";

import { useState } from "react";
import Badge from "@/components/ui/badge/Badge";
import Button from "@/components/ui/button/Button";
import { PencilIcon, PlusIcon, TimeIcon } from "@/icons";
import {
  petFormLabel,
  petForms,
  petSkillLabel,
  petTiers,
} from "@/lib/pet-catalog";
import type { PetEgg, PetSpecies } from "@/lib/pet-catalog";
import {
  PetCatalogNotice,
  PetCatalogUnavailable,
  PetPreview,
  petControl,
  petPanel,
} from "./PetCatalogControls";
import PetCatalogEditor from "./PetCatalogEditor";
import type { CatalogSelection } from "./PetCatalogEditor";
import { usePetCatalog } from "./usePetCatalog";

const money = new Intl.NumberFormat("vi-VN");
const tierTone = {
  common:
    "bg-emerald-50 text-emerald-600 dark:bg-emerald-900/25 dark:text-emerald-300",
  rare: "bg-blue-50 text-blue-600 dark:bg-blue-900/25 dark:text-blue-300",
  shiny: "bg-amber-50 text-amber-600 dark:bg-amber-900/25 dark:text-amber-300",
};

export default function PetCatalogManager({
  mode,
}: {
  mode: "eggs" | "species";
}) {
  const { snapshot, loading, loadError, saving, notice, reload, save } =
    usePetCatalog();
  const [search, setSearch] = useState("");
  const [tier, setTier] = useState("");
  const [selection, setSelection] = useState<CatalogSelection | null>(null);
  const isEgg = mode === "eggs";
  const catalog = snapshot?.catalog;
  const term = search.trim().toLocaleLowerCase("vi");
  const list = (
    isEgg ? (catalog?.eggs ?? []) : (catalog?.species ?? [])
  ).filter(
    (item) =>
      (!("tier" in item) || !tier || tier === item.tier) &&
      (item.name.toLocaleLowerCase("vi").includes(term) ||
        item.code.toLowerCase().includes(term)),
  );

  function edit(item: PetEgg | PetSpecies) {
    setSelection(
      "tier" in item ? { kind: "egg", item } : { kind: "species", item },
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">
          {isEgg ? "Quản lý trứng" : "Quản lý linh thú"}
        </h1>
        {catalog && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={loading || saving}
              onClick={() => void reload()}
            >
              Tải lại
            </Button>
            <Button
              size="sm"
              disabled={loading || saving}
              startIcon={<PlusIcon className="h-4 w-4" />}
              onClick={() =>
                setSelection(
                  isEgg
                    ? { kind: "egg", item: null }
                    : { kind: "species", item: null },
                )
              }
            >
              {isEgg ? "Thêm trứng" : "Thêm linh thú"}
            </Button>
          </div>
        )}
      </div>
      <PetCatalogNotice message={notice} />
      {!catalog || loading ? (
        <PetCatalogUnavailable
          loading={loading}
          error={loadError}
          onRetry={() => void reload()}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              aria-label="Tìm theo tên hoặc mã"
              placeholder="Tìm theo tên hoặc mã…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className={petControl + " sm:max-w-72"}
            />
            {isEgg && (
              <select
                aria-label="Lọc phẩm chất"
                value={tier}
                onChange={(event) => setTier(event.target.value)}
                className={petControl + " sm:w-42"}
              >
                <option value="">Tất cả phẩm chất</option>
                {petTiers.map((value) => (
                  <option key={value} value={value}>
                    {petFormLabel[value]}
                  </option>
                ))}
              </select>
            )}
            <span
              className="text-sm text-gray-500 dark:text-gray-400"
              aria-live="polite"
            >
              {list.length} {isEgg ? "trứng" : "loài"}
            </span>
          </div>
          {list.length ? (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] gap-4">
              {list.map((item) => {
                const egg = "tier" in item ? item : null;
                const speciesName = egg
                  ? catalog.species.find((entry) => entry.code === egg.species)
                      ?.name
                  : undefined;
                const tone = egg
                  ? tierTone[egg.tier]
                  : "bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300";
                const illustration =
                  "animations" in item
                    ? item.image ||
                      Object.values(item.images ?? {}).find(Boolean) ||
                      Object.values(item.animations).find(Boolean) ||
                      ""
                    : item.image || item.animation || "";
                return (
                  <article
                    key={item.code}
                    className={
                      petPanel + " flex min-w-0 flex-col overflow-hidden"
                    }
                  >
                    <div
                      className={
                        "relative flex h-34 items-center justify-center " + tone
                      }
                    >
                      <PetPreview path={illustration} egg={Boolean(egg)} />
                      <div className="absolute right-3 top-3">
                        <Badge
                          color={item.enabled ? "success" : "light"}
                          size="sm"
                        >
                          {item.enabled ? "Đang hoạt động" : "Đã tắt"}
                        </Badge>
                      </div>
                    </div>
                    <div className="flex flex-1 flex-col gap-3 p-4">
                      <div className="min-w-0">
                        <h2 className="wrap-break-word font-semibold text-gray-900 dark:text-white">
                          {item.name}
                        </h2>
                        <p className="mt-0.5 wrap-break-word text-xs text-gray-500 dark:text-gray-400">
                          {item.code}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {egg ? (
                          <>
                            <Badge
                              size="sm"
                              color={
                                egg.tier === "shiny"
                                  ? "warning"
                                  : egg.tier === "rare"
                                    ? "info"
                                    : "light"
                              }
                            >
                              {petFormLabel[egg.tier]}
                            </Badge>
                            <span className="inline-flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                              <TimeIcon className="h-4 w-4" />
                              {egg.hours} giờ ấp
                            </span>
                          </>
                        ) : "skill" in item ? (
                          <Badge color="primary" size="sm">
                            {petSkillLabel[item.skill]}
                          </Badge>
                        ) : null}
                      </div>
                      {item.description && (
                        <p className="line-clamp-2 text-sm text-gray-600 dark:text-gray-400">
                          {item.description}
                        </p>
                      )}
                      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 dark:border-gray-800">
                        <span className="min-w-0 text-sm text-gray-600 dark:text-gray-300">
                          {egg ? (
                            <>
                              {speciesName && (
                                <span className="block text-xs">
                                  {speciesName}
                                </span>
                              )}
                              {egg.price === null
                                ? "Không bán trực tiếp"
                                : money.format(egg.price) + " LT"}
                            </>
                          ) : "animations" in item ? (
                            petForms.filter(
                              (form) =>
                                item.images?.[form] || item.animations[form],
                            ).length + "/4 giai đoạn có ảnh hoặc hoạt ảnh"
                          ) : (
                            ""
                          )}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => edit(item)}
                          startIcon={<PencilIcon className="h-4 w-4" />}
                        >
                          Chỉnh sửa
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <p
              className={
                petPanel + " p-6 text-sm text-gray-500 dark:text-gray-400"
              }
            >
              {search || tier
                ? "Không tìm thấy mục phù hợp."
                : isEgg
                  ? "Chưa có trứng trong danh mục."
                  : "Chưa có linh thú trong danh mục."}
            </p>
          )}
        </>
      )}
      {catalog && selection && (
        <PetCatalogEditor
          selection={selection}
          catalog={catalog}
          saving={saving}
          onClose={() => setSelection(null)}
          onSave={save}
        />
      )}
    </div>
  );
}
