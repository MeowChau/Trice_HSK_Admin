"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLatestRequest } from "@/hooks/useLatestRequest";
import { apiFetch, readApiError } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { gachaError } from "@/lib/pet-catalog";
import type { PetCatalog, PetCatalogSnapshot } from "@/lib/pet-catalog";

const endpoint = "pets/admin/catalog";

async function readCatalog(response: Response): Promise<PetCatalogSnapshot> {
  if (!response.ok) {
    if (response.status === 403)
      throw new Error("Chỉ quản trị viên được chỉnh sửa danh mục linh thú.");
    if (response.status === 409)
      throw new Error(
        "Danh mục vừa được cập nhật. Hãy tải lại cấu hình trước khi lưu.",
      );
    throw new Error(await readApiError(response));
  }
  const result: PetCatalogSnapshot = await response.json();
  if (
    !Number.isInteger(result?.version) ||
    !Array.isArray(result?.catalog?.species) ||
    !Array.isArray(result.catalog.eggs) ||
    !Array.isArray(result.catalog.foods) ||
    !Array.isArray(result.catalog.skins) ||
    !result.catalog.rates ||
    !result.catalog.prizes
  )
    throw new Error("Dữ liệu danh mục linh thú chưa đúng định dạng.");
  return result;
}

export function usePetCatalog() {
  const requests = useLatestRequest();
  const [snapshot, setSnapshot] = useState<PetCatalogSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const writeInFlight = useRef(false);

  const reload = useCallback(async () => {
    if (writeInFlight.current) return;
    const request = requests.start();
    setLoading(true);
    setLoadError("");
    setNotice("");
    try {
      const data = await readCatalog(
        await apiFetch(endpoint, {
          signal: request.signal,
          cache: "no-store",
        }),
      );
      if (request.isCurrent()) setSnapshot(data);
    } catch (cause) {
      if (request.isCurrent()) {
        setSnapshot(null);
        setLoadError(errorMessage(cause, "Không tải được danh mục linh thú."));
      }
    } finally {
      if (request.isCurrent()) setLoading(false);
    }
  }, [requests]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function save(catalog: PetCatalog) {
    const validation = gachaError(catalog);
    if (validation) throw new Error(validation);
    if (!snapshot || writeInFlight.current)
      throw new Error("Hãy đợi thao tác đang chạy hoàn tất.");
    writeInFlight.current = true;
    setSaving(true);
    setNotice("");
    try {
      const data = await readCatalog(
        await apiFetch(endpoint, {
          method: "PUT",
          body: JSON.stringify({ version: snapshot.version, catalog }),
        }),
      );
      setSnapshot(data);
      setNotice("Đã lưu cấu hình linh thú.");
    } finally {
      writeInFlight.current = false;
      setSaving(false);
    }
  }

  return { snapshot, loading, loadError, saving, notice, reload, save };
}
