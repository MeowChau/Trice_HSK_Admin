"use client";

import Image from "next/image";
import { useState } from "react";
import Button from "@/components/ui/button/Button";
import { BoltIcon, BoxIconLine } from "@/icons";
import { API_BASE_URL, apiFetch, readApiError } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { resolveFileUrl } from "@/lib/media-url";

export const petControl =
  "h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/10 disabled:opacity-60 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90";
export const petLabel = "text-sm font-medium text-gray-700 dark:text-gray-200";
export const petPanel =
  "rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900";

export function PetCatalogNotice({
  message,
  error = false,
}: {
  message: string;
  error?: boolean;
}) {
  if (!message) return null;
  return (
    <p
      role={error ? "alert" : "status"}
      className={
        error
          ? "rounded-lg bg-error-50 px-4 py-3 text-sm text-error-700 dark:bg-error-500/10 dark:text-error-400"
          : "rounded-lg bg-success-50 px-4 py-3 text-sm text-success-700 dark:bg-success-500/10 dark:text-success-400"
      }
    >
      {message}
    </p>
  );
}

export function PetCatalogUnavailable({
  loading,
  error,
  onRetry,
}: {
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  return (
    <div
      className={
        petPanel +
        " flex min-h-40 flex-col items-start justify-center gap-4 p-6"
      }
    >
      {loading ? (
        <p className="text-sm text-gray-500 dark:text-gray-400" role="status">
          Đang tải danh mục linh thú…
        </p>
      ) : (
        <>
          <PetCatalogNotice error message={error} />
          <Button size="sm" variant="outline" onClick={onRetry}>
            Tải lại
          </Button>
        </>
      )}
    </div>
  );
}

function mediaSrc(path: string): string | null {
  if (!path.trim() || /[\s\\]/.test(path.trim())) return null;
  if (/^https?:\/\//i.test(path) || /^\/(?:api\/v1\/)?files\//.test(path))
    return resolveFileUrl(path, API_BASE_URL);
  return /^\/(?!\/)/.test(path) ? path : null;
}

export function PetPreview({ path, egg }: { path: string; egg: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = mediaSrc(path);
  const hasImage = src && failed !== src;
  return (
    <div
      className="relative flex h-24 w-28 items-center justify-center"
      aria-hidden="true"
    >
      {hasImage ? (
        <Image
          src={src}
          onError={() => setFailed(src)}
          alt=""
          fill
          sizes="112px"
          unoptimized
          className="object-contain"
        />
      ) : egg ? (
        <BoxIconLine className="h-11 w-11 opacity-70" />
      ) : (
        <BoltIcon className="h-11 w-11 opacity-70" />
      )}
    </div>
  );
}

export function PetAssetInput({
  label,
  value,
  onChange,
  onUploading,
}: {
  label: string;
  value: string;
  onChange: (path: string) => void;
  onUploading: (delta: number) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  async function upload(file: File) {
    setError("");
    setUploading(true);
    onUploading(1);
    try {
      const data = new FormData();
      data.append("file", file);
      const response = await apiFetch("files/upload", {
        method: "POST",
        body: data,
      });
      if (!response.ok) throw new Error(await readApiError(response));
      const result = (await response.json()) as { file?: { path?: string } };
      const path = result.file?.path?.trim();
      if (!path) throw new Error("API chưa trả về đường dẫn tệp.");
      const localPath = /^http:\/\//i.test(path)
        ? new URL(path).pathname
        : path;
      onChange(
        /^https:\/\/|^\//i.test(localPath)
          ? localPath
          : "/api/v1/files/" + localPath,
      );
    } catch (cause) {
      setError(errorMessage(cause, "Không tải được tệp hình ảnh."));
    } finally {
      setUploading(false);
      onUploading(-1);
    }
  }

  return (
    <div className="space-y-1.5">
      <label className="block">
        <span className={petLabel}>{label}</span>
        <input
          className={petControl + " mt-1.5"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Đường dẫn nội bộ hoặc HTTPS"
          maxLength={500}
          disabled={uploading}
        />
      </label>
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50 focus-within:ring-2 focus-within:ring-brand-500 dark:text-brand-300 dark:hover:bg-white/5">
        <input
          type="file"
          className="sr-only"
          accept=".webp,.png,.jpg,.jpeg,.gif"
          aria-label={"Tải tệp " + label.toLowerCase()}
          disabled={uploading}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void upload(file);
          }}
        />
        {uploading ? "Đang tải tệp…" : "Tải ảnh lên"}
      </label>
      {error && (
        <p role="alert" className="text-xs text-error-600 dark:text-error-400">
          {error}
        </p>
      )}
    </div>
  );
}
