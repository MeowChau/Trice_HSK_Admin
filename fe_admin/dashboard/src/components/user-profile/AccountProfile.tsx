"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import Button from "@/components/ui/button/Button";
import { useLatestRequest } from "@/hooks/useLatestRequest";
import { API_BASE_URL, apiFetch } from "@/lib/api";
import { resolveFileUrl } from "@/lib/media-url";

type Account = {
  id: number | string;
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  username?: string | null;
  email?: string | null;
  emailVerifiedAt?: string | null;
  photo?: { path?: string | null } | null;
  role?: { id: number | string } | null;
  status?: { id: number | string } | null;
  position?: string | null;
};

type ProfileState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; account: Account };

const roleLabels: Record<string, string> = {
  1: "Quản trị viên",
  2: "Học viên",
  3: "Giáo viên",
};

const statusLabels: Record<string, string> = {
  1: "Đang hoạt động",
  2: "Đã hủy",
  3: "Chờ duyệt",
};

const card =
  "rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03] sm:p-6";

export default function AccountProfile() {
  const requests = useLatestRequest();
  const [profile, setProfile] = useState<ProfileState>({ status: "loading" });
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);

  const load = useCallback(async () => {
    const request = requests.start();
    setProfile({ status: "loading" });
    setFailedPhoto(null);
    try {
      const response = await apiFetch("auth/me", {
        cache: "no-store",
        signal: request.signal,
      });
      if (!response.ok) throw new Error("Account request failed");
      const account: Account | null = await response.json();
      if (account?.id == null) throw new Error("Account is missing");
      if (request.isCurrent()) setProfile({ status: "ready", account });
    } catch {
      if (request.isCurrent()) setProfile({ status: "error" });
    }
  }, [requests]);

  useEffect(() => {
    void load();
  }, [load]);

  if (profile.status === "loading") {
    return <p role="status" className={card}>Đang tải thông tin tài khoản…</p>;
  }

  if (profile.status === "error") {
    return (
      <div className={card}>
        <p role="alert" className="mb-4 text-sm text-gray-700 dark:text-gray-300">
          Không tải được thông tin tài khoản. Vui lòng thử lại.
        </p>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          Thử lại
        </Button>
      </div>
    );
  }

  const { account } = profile;
  const fullName = account.fullName?.trim() ||
    [account.lastName?.trim(), account.firstName?.trim()].filter(Boolean).join(" ");
  const username = account.username?.trim();
  const email = account.email?.trim();
  const name = fullName || username || email || "Tài khoản";
  const role = roleLabels[String(account.role?.id)] || "Chưa xác định";
  const photo = resolveFileUrl(account.photo?.path, API_BASE_URL);
  const fields = [
    { label: "Họ và tên", value: fullName },
    { label: "Tên người dùng", value: username },
    { label: "Email", value: email },
    { label: "Vai trò", value: role },
    { label: "Trạng thái tài khoản", value: statusLabels[String(account.status?.id)] || "Chưa xác định" },
    ...(email ? [
      { label: "Xác minh email", value: account.emailVerifiedAt ? "Đã xác minh" : "Chưa xác minh" },
    ] : []),
    ...(account.position?.trim() ? [{ label: "Chức vụ", value: account.position.trim() }] : []),
  ];

  return (
    <div className="space-y-5">
      <div className={`${card} flex items-center gap-4`}>
        {photo && photo !== failedPhoto ? (
          <Image
            src={photo}
            alt="Ảnh đại diện"
            width={64}
            height={64}
            unoptimized
            onError={() => setFailedPhoto(photo)}
            className="size-16 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span aria-hidden="true" className="flex size-16 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xl font-semibold text-brand-600 dark:bg-brand-500/15 dark:text-brand-400">
            {Array.from(name)[0]?.toLocaleUpperCase("vi-VN")}
          </span>
        )}
        <div className="min-w-0">
          <h2 className="break-words text-lg font-semibold text-gray-900 dark:text-white/90">{name}</h2>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{role}</p>
        </div>
      </div>

      <div className={card}>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white/90">
          Thông tin tài khoản
        </h2>
        <dl className="mt-4 grid gap-x-8 gap-y-5 border-t border-gray-100 pt-5 dark:border-gray-800 sm:grid-cols-2">
          {fields.map(({ label, value }) => (
            <div key={label} className="min-w-0">
              <dt className="text-sm text-gray-500 dark:text-gray-400">{label}</dt>
              <dd className="mt-1 break-words text-sm font-medium text-gray-900 dark:text-white/90">
                {value || "Chưa cập nhật"}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
