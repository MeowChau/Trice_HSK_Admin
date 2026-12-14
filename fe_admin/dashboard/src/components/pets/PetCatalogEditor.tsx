"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Button from "@/components/ui/button/Button";
import { Modal } from "@/components/ui/modal";
import {
  petFormLabel,
  petForms,
  petSkillLabel,
  petTiers,
  saveEggDraft,
  saveSpeciesDraft,
} from "@/lib/pet-catalog";
import type {
  PetCatalog,
  PetEgg,
  PetForm,
  PetItem,
  PetSkill,
  PetSpecies,
  PetTier,
} from "@/lib/pet-catalog";
import { errorMessage } from "@/lib/error-message";
import {
  PetAssetInput,
  PetCatalogNotice,
  petControl,
  petLabel,
} from "./PetCatalogControls";

export type CatalogSelection =
  | { kind: "egg"; item: PetEgg | null }
  | { kind: "species"; item: PetSpecies | null };

const initialFields: PetItem = {
  code: "",
  name: "",
  description: "",
  image: "",
  enabled: true,
};

export default function PetCatalogEditor({
  selection,
  catalog,
  saving,
  onClose,
  onSave,
}: {
  selection: CatalogSelection;
  catalog: PetCatalog;
  saving: boolean;
  onClose: () => void;
  onSave: (value: PetCatalog) => Promise<void>;
}) {
  const original = selection.item;
  const isEgg = selection.kind === "egg";
  const egg = selection.kind === "egg" ? selection.item : null;
  const species = selection.kind === "species" ? selection.item : null;
  const [fields, setFields] = useState<PetItem>(() =>
    original
      ? {
          code: original.code,
          name: original.name,
          description: original.description,
          image: original.image,
          enabled: original.enabled,
        }
      : initialFields,
  );
  const [speciesCode, setSpeciesCode] = useState(
    egg?.species ?? catalog.species.find((entry) => entry.enabled)?.code ?? "",
  );
  const [tier, setTier] = useState<PetTier>(egg?.tier ?? "common");
  const [hours, setHours] = useState(String(egg?.hours ?? 2));
  const [eggAnimation, setEggAnimation] = useState(egg?.animation ?? "");
  const [inGacha, setInGacha] = useState(
    Boolean(
      egg &&
      catalog.prizes[egg.tier].some(
        (prize) => prize.code === egg.code && prize.enabled,
      ),
    ),
  );
  const [starter, setStarter] = useState(
    Boolean(egg && catalog.starterEgg === egg.code),
  );
  const [skill, setSkill] = useState<PetSkill>(species?.skill ?? "resource");
  const [artworkForm, setArtworkForm] = useState<PetForm>("baby");
  const [images, setImages] = useState<Partial<Record<PetForm, string>>>(
    species?.images ?? {},
  );
  const [animations, setAnimations] = useState<
    Partial<Record<PetForm, string>>
  >(species?.animations ?? {});
  const [uploads, setUploads] = useState(0);
  const [error, setError] = useState("");
  const blocked = saving || uploads > 0;
  const canDistribute =
    fields.enabled &&
    catalog.species.some(
      (entry) => entry.code === speciesCode && entry.enabled,
    );
  const changeField = (key: keyof PetItem, value: string | boolean) =>
    setFields((current) => ({ ...current, [key]: value }));
  const changeUploads = (delta: number) =>
    setUploads((current) => current + delta);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (blocked) return;
    const normalized = {
      ...fields,
      code: fields.code.trim(),
      name: fields.name.trim(),
      image: fields.image.trim(),
    };
    if (!normalized.name) {
      setError("Vui lòng nhập tên.");
      return;
    }
    const knownItems = isEgg ? catalog.eggs : catalog.species;
    if (
      !original &&
      knownItems.some((entry) => entry.code === normalized.code)
    ) {
      setError("Mã này đã có trong danh mục.");
      return;
    }
    try {
      if (isEgg) {
        const nextHours = Number(hours);
        if (!Number.isInteger(nextHours) || nextHours < 1 || nextHours > 168)
          throw new Error("Thời gian ấp phải từ 1 đến 168 giờ.");
        const price =
          tier === "shiny"
            ? null
            : egg && egg.tier !== "shiny"
              ? egg.price
              : tier === "common"
                ? 180
                : 520;
        await onSave(
          saveEggDraft(
            catalog,
            {
              ...normalized,
              species: speciesCode,
              tier,
              hours: nextHours,
              price,
              animation: eggAnimation.trim(),
            },
            inGacha && canDistribute,
            starter && canDistribute,
          ),
        );
      } else {
        await onSave(
          saveSpeciesDraft(catalog, {
            ...normalized,
            skill,
            images,
            animations,
          }),
        );
      }
      onClose();
    } catch (cause) {
      setError(errorMessage(cause, "Không lưu được danh mục."));
    }
  }

  const title =
    (original ? "Chỉnh sửa " : "Thêm ") + (isEgg ? "trứng" : "linh thú");
  return (
    <Modal
      isOpen
      onClose={() => {
        if (!blocked) onClose();
      }}
      showCloseButton={false}
      className="mx-4 my-4 max-h-[calc(100dvh-2rem)] max-w-[680px] overflow-y-auto p-5 sm:p-7"
    >
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pet-editor-title"
        className="space-y-5"
      >
        <h2
          id="pet-editor-title"
          className="text-xl font-semibold text-gray-900 dark:text-white"
        >
          {title}
        </h2>
        <PetCatalogNotice error message={error} />
        <fieldset disabled={saving} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label>
              <span className={petLabel}>
                Tên {isEgg ? "trứng" : "linh thú"}
              </span>
              <input
                className={petControl + " mt-1.5"}
                required
                maxLength={100}
                value={fields.name}
                onChange={(event) => changeField("name", event.target.value)}
              />
            </label>
            <label>
              <span className={petLabel}>Mã danh mục</span>
              <input
                className={petControl + " mt-1.5"}
                required
                maxLength={64}
                pattern="[a-z0-9][a-z0-9\-]*"
                readOnly={Boolean(original)}
                value={fields.code}
                onChange={(event) => changeField("code", event.target.value)}
                placeholder={isEgg ? "trung-thanh-long" : "thanh-long"}
              />
            </label>
          </div>
          <label className="block">
            <span className={petLabel}>Mô tả</span>
            <textarea
              className={petControl + " mt-1.5 h-auto min-h-16 py-2"}
              rows={2}
              maxLength={1000}
              value={fields.description}
              onChange={(event) =>
                changeField("description", event.target.value)
              }
            />
          </label>
          <PetAssetInput
            label={isEgg ? "Ảnh đại diện" : "Ảnh đại diện mặc định"}
            value={fields.image}
            egg={isEgg}
            onChange={(path) => changeField("image", path)}
            onUploading={changeUploads}
          />
          {isEgg ? (
            <>
              <PetAssetInput
                label="Hoạt ảnh của trứng"
                value={eggAnimation}
                egg
                animated
                onChange={setEggAnimation}
                onUploading={changeUploads}
              />
              <div className="grid gap-4 sm:grid-cols-3">
                <label>
                  <span className={petLabel}>Loài linh thú</span>
                  <select
                    className={petControl + " mt-1.5"}
                    required
                    value={speciesCode}
                    onChange={(event) => setSpeciesCode(event.target.value)}
                  >
                    <option value="">Chọn loài</option>
                    {catalog.species.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.name}
                        {item.enabled ? "" : " (Đã tắt)"}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className={petLabel}>Phẩm chất</span>
                  <select
                    className={petControl + " mt-1.5"}
                    value={tier}
                    onChange={(event) => setTier(event.target.value as PetTier)}
                  >
                    {petTiers.map((value) => (
                      <option key={value} value={value}>
                        {petFormLabel[value]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className={petLabel}>Thời gian ấp (giờ)</span>
                  <input
                    className={petControl + " mt-1.5"}
                    type="number"
                    required
                    min={1}
                    max={168}
                    value={hours}
                    onChange={(event) => setHours(event.target.value)}
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-3">
                <label className={petLabel + " inline-flex items-center gap-2"}>
                  <input
                    type="checkbox"
                    checked={inGacha && canDistribute}
                    disabled={!canDistribute}
                    onChange={(event) => setInGacha(event.target.checked)}
                    className="rounded border-gray-300 text-brand-500"
                  />
                  Đưa vào kho Gacha
                </label>
                <label className={petLabel + " inline-flex items-center gap-2"}>
                  <input
                    type="checkbox"
                    checked={starter && tier === "common" && canDistribute}
                    disabled={tier !== "common" || !canDistribute}
                    onChange={(event) => setStarter(event.target.checked)}
                    className="rounded border-gray-300 text-brand-500"
                  />
                  Tặng sau buổi học đầu tiên
                </label>
              </div>
            </>
          ) : (
            <>
              <label className="block">
                <span className={petLabel}>Kỹ năng</span>
                <select
                  className={petControl + " mt-1.5"}
                  value={skill}
                  onChange={(event) => setSkill(event.target.value as PetSkill)}
                >
                  {Object.entries(petSkillLabel).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <section className="rounded-lg border border-gray-200 p-4 dark:border-gray-700">
                <h3 className={petLabel}>Hình ảnh theo giai đoạn</h3>
                <div
                  role="group"
                  aria-label="Giai đoạn linh thú"
                  className="mt-3 flex flex-wrap gap-1 rounded-lg bg-gray-100 p-1 dark:bg-white/5"
                >
                  {petForms.map((form) => (
                    <button
                      type="button"
                      key={form}
                      disabled={blocked}
                      aria-pressed={form === artworkForm}
                      onClick={() => setArtworkForm(form)}
                      className={
                        "rounded-md px-3 py-2 text-sm font-medium disabled:opacity-60 " +
                        (form === artworkForm
                          ? "bg-white text-brand-600 shadow-xs dark:bg-gray-800 dark:text-brand-300"
                          : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100")
                      }
                    >
                      {petFormLabel[form]}
                    </button>
                  ))}
                </div>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <PetAssetInput
                    key={artworkForm + "-image"}
                    label={
                      "Ảnh đại diện " + petFormLabel[artworkForm].toLowerCase()
                    }
                    value={images[artworkForm] ?? ""}
                    onChange={(path) =>
                      setImages((current) => ({
                        ...current,
                        [artworkForm]: path,
                      }))
                    }
                    onUploading={changeUploads}
                  />
                  <PetAssetInput
                    key={artworkForm + "-animation"}
                    label={
                      "Hoạt ảnh " + petFormLabel[artworkForm].toLowerCase()
                    }
                    animated
                    value={animations[artworkForm] ?? ""}
                    onChange={(path) =>
                      setAnimations((current) => ({
                        ...current,
                        [artworkForm]: path,
                      }))
                    }
                    onUploading={changeUploads}
                  />
                </div>
                <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
                  Ảnh mặc định được dùng cho giai đoạn chưa có ảnh riêng.
                </p>
              </section>
            </>
          )}
          <label className={petLabel + " inline-flex items-center gap-2"}>
            <input
              type="checkbox"
              checked={fields.enabled}
              onChange={(event) => changeField("enabled", event.target.checked)}
              className="rounded border-gray-300 text-brand-500"
            />
            Đang hoạt động
          </label>
          {original?.enabled && !fields.enabled && (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {isEgg
                ? "Tắt trứng sẽ gỡ trứng khỏi kho Gacha và quà khởi đầu."
                : "Tắt loài sẽ gỡ trứng của loài khỏi kho Gacha và quà khởi đầu."}
            </p>
          )}
        </fieldset>
        <div className="flex flex-wrap justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-800">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={blocked}
          >
            Hủy
          </Button>
          <Button type="submit" size="sm" disabled={blocked}>
            {saving ? "Đang lưu…" : "Lưu thay đổi"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
