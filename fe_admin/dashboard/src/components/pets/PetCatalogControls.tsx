"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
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
  const trimmed = path.trim();
  if (!trimmed || /[\s\\]/.test(trimmed)) return null;
  if (/^https?:\/\//i.test(trimmed) || /^\/(?:api\/v1\/)?files\//.test(trimmed))
    return resolveFileUrl(trimmed, API_BASE_URL);
  return /^\/(?!\/)/.test(trimmed) ? trimmed : null;
}

export function PetPreview({
  path,
  egg,
  previewUrl,
  label = "",
}: {
  path: string;
  egg: boolean;
  previewUrl?: string | null;
  label?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = previewUrl ?? mediaSrc(path);
  const hasImage = src && failed !== src;
  return (
    <div
      className={
        "relative flex shrink-0 items-center justify-center " +
        (label ? "h-17 w-17" : "h-24 w-28")
      }
      aria-hidden={!label}
    >
      {hasImage ? (
        <Image
          src={src}
          onError={() => setFailed(src)}
          alt={label}
          fill
          sizes={label ? "68px" : "112px"}
          unoptimized
          className="object-contain"
        />
      ) : src && label ? (
        <span className="text-center text-xs text-gray-500 dark:text-gray-400">
          Lỗi ảnh
        </span>
      ) : egg ? (
        <BoxIconLine
          className={(label ? "h-7 w-7 " : "h-11 w-11 ") + "opacity-70"}
        />
      ) : (
        <BoltIcon
          className={(label ? "h-7 w-7 " : "h-11 w-11 ") + "opacity-70"}
        />
      )}
    </div>
  );
}

export function PetAssetInput({
  label,
  value,
  onChange,
  onUploading,
  egg = false,
  animated = false,
}: {
  label: string;
  value: string;
  onChange: (path: string) => void;
  onUploading: (delta: number) => void;
  egg?: boolean;
  animated?: boolean;
}) {
  const [uploading, setUploading] = useState(false);
  const [fileName, setFileName] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const displayName = animated ? "Chọn WebP động" : "Chọn ảnh";
  const uploadLabel = "Tải " + label.toLowerCase();

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function upload(file: File) {
    setError("");
    if (!file.size || !/\.(webp|png|jpe?g|gif)$/i.test(file.name)) {
      setError("Chọn một tệp WebP, PNG, JPG hoặc GIF hợp lệ.");
      return;
    }

    setUploading(true);
    setPreviewUrl(URL.createObjectURL(file));
    onUploading(1);
    try {
      const data = new FormData();
      data.append("file", file);
      const response = await apiFetch("files/upload", {
        method: "POST",
        body: data,
      });
      if (!response.ok) {
        throw new Error(
          response.status === 413
            ? "Tệp vượt dung lượng tải lên cho phép."
            : await readApiError(response),
        );
      }
      const result = (await response.json()) as { file?: { path?: string } };
      const path = result.file?.path?.trim().replace(/\\/g, "/");
      if (!path) throw new Error("API chưa trả về đường dẫn tệp.");
      const localPath = /^http:\/\//i.test(path)
        ? new URL(path).pathname
        : path;
      onChange(
        /^https:\/\/|^\/(?!\/)/i.test(localPath)
          ? localPath
          : "/api/v1/files/" + localPath.replace(/^\/?files\//i, ""),
      );
      setFileName(file.name);
    } catch (cause) {
      setError(errorMessage(cause, "Không tải được tệp hình ảnh."));
    } finally {
      setPreviewUrl(null);
      setUploading(false);
      onUploading(-1);
    }
  }

  function updatePath(path: string) {
    setFileName("");
    setError("");
    onChange(path);
  }

  return (
    <div className="min-w-0 space-y-2">
      <div className={petLabel}>{label}</div>
      <div className="flex items-start gap-3 rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-white/3">
        <div className="rounded-lg bg-white text-brand-500 dark:bg-gray-800 dark:text-brand-300">
          <PetPreview
            path={value}
            egg={egg}
            previewUrl={previewUrl}
            label={"Xem trước " + label.toLowerCase()}
          />
        </div>
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <label
              className={
                "inline-flex cursor-pointer items-center rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-brand-600 hover:bg-brand-50 focus-within:ring-2 focus-within:ring-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-brand-300 dark:hover:bg-gray-800" +
                (uploading ? " opacity-55" : "")
              }
            >
              <input
                type="file"
                className="sr-only"
                accept=".webp,.png,.jpg,.jpeg,.gif,image/webp"
                aria-label={uploadLabel}
                disabled={uploading}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void upload(file);
                }}
              />
              {uploading ? "Đang tải…" : displayName}
            </label>
            {value && (
              <button
                type="button"
                disabled={uploading}
                onClick={() => updatePath("")}
                className="rounded px-1.5 py-1 text-xs font-medium text-gray-500 underline-offset-2 hover:underline disabled:opacity-50 dark:text-gray-400"
              >
                Gỡ
              </button>
            )}
          </div>
          <p
            aria-live="polite"
            className="wrap-break-word text-xs text-gray-500 dark:text-gray-400"
          >
            {fileName ||
              (value
                ? "Đã có tệp"
                : animated
                  ? "WebP động hoặc GIF"
                  : "WebP, PNG, JPG hoặc GIF")}
          </p>
        </div>
      </div>
      <details>
        <summary className="cursor-pointer text-xs font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400">
          Dùng đường dẫn có sẵn
        </summary>
        <input
          className={petControl + " mt-1.5"}
          value={value}
          onChange={(event) => updatePath(event.target.value)}
          aria-label={"Đường dẫn " + label.toLowerCase()}
          placeholder="/api/v1/files/ten-anh.webp"
          maxLength={500}
          disabled={uploading}
        />
      </details>
      {error && (
        <p role="alert" className="text-xs text-error-600 dark:text-error-400">
          {error}
        </p>
      )}
    </div>
  );
}
