import AccountProfile from "@/components/user-profile/AccountProfile";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Trang cá nhân | TriceHSK",
  description: "Thông tin tài khoản đang đăng nhập hệ thống quản trị TriceHSK.",
};

export default function Profile() {
  return (
    <section lang="vi" className="mx-auto max-w-4xl">
      <h1 className="mb-5 text-xl font-semibold text-gray-800 dark:text-white/90">
        Trang cá nhân
      </h1>
      <AccountProfile />
    </section>
  );
}
