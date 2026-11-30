"use client";
import { useLatestRequest } from "@/hooks/useLatestRequest";
import { HSK_COLORS } from "@/constants/hsk";
import { errorMessage } from "@/lib/error-message";

import React, { useEffect, useState, useRef, useCallback } from "react";
import Link from "next/link";
import { apiFetch, API_BASE_URL, readApiError } from "@/lib/api";
import { resolveFileUrl } from "@/lib/media-url";
import { preparationIssues } from "@/lib/question-editor";
import QuestionPreview from "./QuestionPreview";
import Badge from "../ui/badge/Badge";
import Button from "../ui/button/Button";
import { Modal } from "../ui/modal";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from "../ui/table";
import Pagination from "../tables/Pagination";
import {
  PlusIcon,
  PencilIcon,
  EyeIcon,
  TrashBinIcon,
  ShootingStarIcon,
  AudioIcon,
  FileIcon,
  DocsIcon,
} from "@/icons";

export interface QuestionItem {
  id: number;
  type: string;
  skill: string;
  difficulty: number;
  hskLevel: number;
  payload: {
    text?: string;
    pinyin?: string;
    translation?: string;
    options?: string[];
    optionImages?: string[];
    audioTimestamp?: { start?: number; end?: number } | null;
    source?: { lessonTitle?: string; pdfPage?: number; item?: number | string };
    audioUrl?: string;
    imageUrl?: string;
    [key: string]: unknown;
  };
  correctAnswer: {
    answer?: string;
    explanation?: string;
    rubric?: string;
    [key: string]: unknown;
  } | null;
  isGameQuestion: boolean;
  createdAt: string;
  updatedAt?: string;
}

interface QuestionSummary {
  totalQuestions: number;
  skillsCount: Record<string, number>;
  hskLevelsCount: Record<string, number>;
  gameQuestionsCount: number;
}

const SKILL_MAP: Record<
  string,
  {
    label: string;
    icon: string;
    color: "primary" | "success" | "warning" | "info";
  }
> = {
  LISTENING: { label: "Nghe hiểu", icon: "🎧", color: "info" },
  READING: { label: "Đọc hiểu", icon: "📖", color: "primary" },
  WRITING: { label: "Viết", icon: "✍️", color: "warning" },
  SPEAKING: { label: "Nói / Phát âm", icon: "🎙️", color: "success" },
};

const TYPE_MAP: Record<string, string> = {
  MULTIPLE_CHOICE: "Trắc nghiệm",
  TRUE_FALSE: "Đúng / Sai",
  MATCHING: "Nối từ / Ghép câu",
  FILL_IN_BLANK: "Điền từ khuyết",
  SHORT_ANSWER: "Trả lời ngắn",
  ESSAY: "Tự luận",
};

export default function QuestionList() {
  const requests = useLatestRequest();
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [summary, setSummary] = useState<QuestionSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filters & Pagination
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const limit = 10;

  const [searchTerm, setSearchTerm] = useState("");
  const [appliedSearchTerm, setAppliedSearchTerm] = useState("");
  const [selectedHsk, setSelectedHsk] = useState<string>("ALL");
  const [selectedSkill, setSelectedSkill] = useState<string>("ALL");
  const [selectedType, setSelectedType] = useState<string>("ALL");
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>("ALL");
  const [selectedGameFilter, setSelectedGameFilter] = useState<string>("ALL");
  const [selectedSourceLesson, setSelectedSourceLesson] = useState("ALL");
  const [selectedPreparation, setSelectedPreparation] = useState("ALL");

  // Preview Modal
  const [previewQuestion, setPreviewQuestion] = useState<QuestionItem | null>(
    null,
  );

  // Delete Modal
  const [deleteTargetId, setDeleteTargetId] = useState<number | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Audio Playback
  const [activeAudioUrl, setActiveAudioUrl] = useState<string | null>(null);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const fetchSummary = async () => {
    try {
      const res = await apiFetch("questions/summary");
      if (res.ok) {
        const data = await res.json();
        setSummary(data);
      }
    } catch {
      // Summary error is non-blocking
    }
  };

  const fetchQuestions = useCallback(
    async (currentPage = 1) => {
      const request = requests.start();
      try {
        setErrorMsg(null);
        let url = `questions?page=${currentPage}&limit=${limit}`;

        if (appliedSearchTerm.trim()) {
          url += `&search=${encodeURIComponent(appliedSearchTerm.trim())}`;
        }
        if (selectedHsk !== "ALL") {
          url += `&hskLevel=${selectedHsk}`;
        }
        if (selectedSkill !== "ALL") {
          url += `&skill=${selectedSkill}`;
        }
        if (selectedType !== "ALL") {
          url += `&type=${selectedType}`;
        }
        if (selectedDifficulty !== "ALL") {
          url += `&difficulty=${selectedDifficulty}`;
        }
        if (selectedSourceLesson !== "ALL")
          url += `&sourceLesson=${selectedSourceLesson}`;
        if (selectedPreparation !== "ALL")
          url += `&preparation=${selectedPreparation}`;
        if (selectedGameFilter === "true") {
          url += `&isGameQuestion=true`;
        } else if (selectedGameFilter === "false") {
          url += `&isGameQuestion=false`;
        }

        const res = await apiFetch(url, { signal: request.signal });
        if (!res.ok) {
          throw new Error(await readApiError(res));
        }

        const result = await res.json();
        if (!request.isCurrent()) return;
        setPage(currentPage);
        setQuestions(result.data || []);
        setTotalPages(result.totalPages || 1);
        setTotalItems(result.total || 0);
      } catch (err) {
        if (!request.isCurrent()) return;
        setErrorMsg(
          errorMessage(err, "") || "Không thể tải danh sách câu hỏi.",
        );
        setQuestions([]);
      } finally {
        if (request.isCurrent()) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [
      requests,
      limit,
      appliedSearchTerm,
      selectedHsk,
      selectedSkill,
      selectedType,
      selectedDifficulty,
      selectedGameFilter,
      selectedSourceLesson,
      selectedPreparation,
    ],
  );

  useEffect(() => {
    fetchSummary();
  }, []);

  useEffect(() => {
    fetchQuestions(1);
    setPage(1);
  }, [fetchQuestions]);

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    fetchQuestions(newPage);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    if (appliedSearchTerm === searchTerm.trim()) void fetchQuestions(1);
    else setAppliedSearchTerm(searchTerm.trim());
  };

  const handleResetFilters = () => {
    if (
      !appliedSearchTerm &&
      [
        selectedHsk,
        selectedSkill,
        selectedType,
        selectedDifficulty,
        selectedGameFilter,
        selectedSourceLesson,
        selectedPreparation,
      ].every((value) => value === "ALL")
    )
      void fetchQuestions(1);
    setSearchTerm("");
    setAppliedSearchTerm("");
    setSelectedHsk("ALL");
    setSelectedSkill("ALL");
    setSelectedType("ALL");
    setSelectedDifficulty("ALL");
    setSelectedGameFilter("ALL");
    setSelectedSourceLesson("ALL");
    setSelectedPreparation("ALL");
    setPage(1);
  };

  // One player, keyed by question: several items may share one audio file.
  const toggleAudio = (question: QuestionItem) => {
    const url = resolveFileUrl(question.payload.audioUrl, API_BASE_URL);
    if (!url) return;
    const key = String(question.id);
    if (activeAudioUrl === key && isPlayingAudio) {
      audioRef.current?.pause();
      setIsPlayingAudio(false);
      return;
    }
    audioRef.current?.pause();
    const audio = new Audio(url);
    const timestamp = question.payload.audioTimestamp;
    audioRef.current = audio;
    audio.onloadedmetadata = () => {
      if (timestamp?.start) audio.currentTime = timestamp.start;
    };
    audio.ontimeupdate = () => {
      if (timestamp?.end !== undefined && audio.currentTime >= timestamp.end) {
        audio.pause();
        setIsPlayingAudio(false);
      }
    };
    audio.onended = () => setIsPlayingAudio(false);
    audio.onerror = () => setIsPlayingAudio(false);
    setActiveAudioUrl(key);
    void audio
      .play()
      .then(() => setIsPlayingAudio(true))
      .catch(() => setIsPlayingAudio(false));
  };
  useEffect(
    () => () => {
      audioRef.current?.pause();
    },
    [],
  );

  // Delete Handler
  const confirmDelete = async () => {
    if (!deleteTargetId) return;
    setIsDeleting(true);
    try {
      const res = await apiFetch(`questions/${deleteTargetId}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 204) {
        throw new Error(await readApiError(res));
      }
      setDeleteTargetId(null);
      fetchQuestions(page);
      fetchSummary();
    } catch (err) {
      alert("Xóa câu hỏi thất bại: " + errorMessage(err));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="min-w-0 space-y-6">
      {/* Top Header & Action */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-96">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            Ngân hàng câu hỏi HSK
          </h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Quản trị kho đề trắc nghiệm, bài nghe, đọc hiểu, tự luận từ HSK 1
            đến HSK 9
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setIsRefreshing(true);
              fetchQuestions(page);
              fetchSummary();
            }}
            disabled={isRefreshing}
          >
            {isRefreshing ? "Đang đồng bộ..." : "Làm mới"}
          </Button>
          <Link
            href="/questions/create"
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-brand-500 px-4 text-sm font-medium text-white shadow-theme-xs transition hover:bg-brand-600"
          >
            <PlusIcon aria-hidden="true" className="block size-5 shrink-0" />
            Thêm câu hỏi mới
          </Link>
        </div>
      </div>

      {/* KPI Stats Bar */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Total Questions */}
        <div className="p-5 bg-white border border-gray-200 rounded-2xl shadow-theme-xs dark:bg-gray-900 dark:border-gray-800">
          <div className="flex min-h-10 items-center justify-between gap-3">
            <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
              Tổng câu hỏi
            </span>
            <div className="inline-flex size-10 shrink-0 items-center justify-center [&>svg]:block rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/10">
              <DocsIcon className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 flex h-8 items-center justify-between gap-2">
            <span className="text-2xl font-bold text-gray-900 dark:text-white">
              {summary
                ? summary.totalQuestions.toLocaleString("vi-VN")
                : totalItems.toLocaleString("vi-VN")}
            </span>
            <Badge variant="light" color="primary" size="sm">
              HSK 1 - 9
            </Badge>
          </div>
        </div>

        {/* Listening Skills */}
        <div className="p-5 bg-white border border-gray-200 rounded-2xl shadow-theme-xs dark:bg-gray-900 dark:border-gray-800">
          <div className="flex min-h-10 items-center justify-between gap-3">
            <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
              Kỹ năng nghe hiểu
            </span>
            <div className="inline-flex size-10 shrink-0 items-center justify-center [&>svg]:block rounded-xl bg-sky-50 text-sky-500 dark:bg-sky-500/10">
              <AudioIcon className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 flex h-8 items-center justify-between gap-2">
            <span className="text-2xl font-bold text-gray-900 dark:text-white">
              {summary?.skillsCount?.LISTENING
                ? summary.skillsCount.LISTENING.toLocaleString("vi-VN")
                : "0"}
            </span>
            <span className="text-xs text-sky-600 dark:text-sky-400 font-medium">
              Kèm âm thanh
            </span>
          </div>
        </div>

        {/* Reading Skills */}
        <div className="p-5 bg-white border border-gray-200 rounded-2xl shadow-theme-xs dark:bg-gray-900 dark:border-gray-800">
          <div className="flex min-h-10 items-center justify-between gap-3">
            <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
              Kỹ năng đọc hiểu
            </span>
            <div className="inline-flex size-10 shrink-0 items-center justify-center [&>svg]:block rounded-xl bg-emerald-50 text-emerald-500 dark:bg-emerald-500/10">
              <FileIcon className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 flex h-8 items-center justify-between gap-2">
            <span className="text-2xl font-bold text-gray-900 dark:text-white">
              {summary?.skillsCount?.READING
                ? summary.skillsCount.READING.toLocaleString("vi-VN")
                : "0"}
            </span>
            <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
              Chữ Hán và pinyin
            </span>
          </div>
        </div>

        {/* Game PK Questions */}
        <div className="p-5 bg-white border border-gray-200 rounded-2xl shadow-theme-xs dark:bg-gray-900 dark:border-gray-800">
          <div className="flex min-h-10 items-center justify-between gap-3">
            <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
              Câu hỏi game PK 1v1
            </span>
            <div className="inline-flex size-10 shrink-0 items-center justify-center [&>svg]:block rounded-xl bg-amber-50 text-amber-500 dark:bg-amber-500/10">
              <ShootingStarIcon className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 flex h-8 items-center justify-between gap-2">
            <span className="text-2xl font-bold text-gray-900 dark:text-white">
              {summary?.gameQuestionsCount
                ? summary.gameQuestionsCount.toLocaleString("vi-VN")
                : "0"}
            </span>
            <Badge variant="light" color="warning" size="sm">
              Đấu trường
            </Badge>
          </div>
        </div>
      </div>

      {/* Filter and Search Container */}
      <div className="p-5 bg-white border border-gray-200 rounded-2xl shadow-theme-xs dark:bg-gray-900 dark:border-gray-800">
        <form onSubmit={handleSearchSubmit} className="space-y-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            {/* Search Input */}
            <div className="relative flex-1">
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                aria-label="Tìm kiếm câu hỏi"
                placeholder="Chữ Hán, pinyin, nghĩa tiếng Việt"
                className="h-10 w-full rounded-lg border border-gray-200 bg-gray-50 pl-11 pr-4 text-sm text-gray-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-gray-700 dark:bg-gray-800/60 dark:text-white dark:placeholder-gray-400"
              />
              <svg
                className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-gray-400"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </div>

            <div className="flex items-center gap-2">
              <Button type="submit" size="sm">
                Tìm kiếm
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResetFilters}
              >
                Đặt lại
              </Button>
            </div>
          </div>

          {/* Filter Dropdowns Grid */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3 pt-2 border-t border-gray-100 dark:border-gray-800">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-500 dark:text-gray-400">
                Bài trong sách HSK 1
              </label>
              <select
                aria-label="Bài trong sách"
                value={selectedSourceLesson}
                onChange={(event) =>
                  setSelectedSourceLesson(event.target.value)
                }
                className="w-full min-w-0 h-10 pl-3 pr-8 text-sm border border-gray-200 rounded-lg bg-white dark:bg-gray-800 dark:border-gray-700"
              >
                <option value="ALL">Tất cả bài</option>
                <option value="0">Đề mô phỏng</option>
                {Array.from({ length: 15 }, (_, index) => (
                  <option key={index + 1} value={index + 1}>
                    Bài {index + 1}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-500 dark:text-gray-400">
                Trạng thái biên soạn
              </label>
              <select
                aria-label="Trạng thái biên soạn"
                value={selectedPreparation}
                onChange={(event) => setSelectedPreparation(event.target.value)}
                className="w-full min-w-0 h-10 pl-3 pr-8 text-sm border border-gray-200 rounded-lg bg-white dark:bg-gray-800 dark:border-gray-700"
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="ready">Sẵn sàng</option>
                <option value="needs_audio">Chờ tải audio</option>
                <option value="needs_answer">Chờ đáp án / tiêu chí</option>
                <option value="needs_review">Cần đối chiếu</option>
              </select>
            </div>
            {/* HSK Level Filter */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-500 dark:text-gray-400">
                Cấp độ HSK
              </label>
              <select
                aria-label="Cấp độ HSK"
                value={selectedHsk}
                onChange={(e) => setSelectedHsk(e.target.value)}
                className="w-full min-w-0 h-10 pl-3 pr-8 text-sm text-gray-700 bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-300"
              >
                <option value="ALL">Tất cả HSK</option>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((lvl) => (
                  <option key={lvl} value={lvl}>
                    HSK {lvl}
                  </option>
                ))}
              </select>
            </div>

            {/* Skill Filter */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-500 dark:text-gray-400">
                Kỹ năng
              </label>
              <select
                aria-label="Kỹ năng"
                value={selectedSkill}
                onChange={(e) => setSelectedSkill(e.target.value)}
                className="w-full min-w-0 h-10 pl-3 pr-8 text-sm text-gray-700 bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-300"
              >
                <option value="ALL">Tất cả kỹ năng</option>
                <option value="LISTENING">Nghe hiểu</option>
                <option value="READING">Đọc hiểu</option>
                <option value="WRITING">Viết</option>
                <option value="SPEAKING">Nói</option>
              </select>
            </div>

            {/* Type Filter */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-500 dark:text-gray-400">
                Dạng câu hỏi
              </label>
              <select
                aria-label="Dạng câu hỏi"
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
                className="w-full min-w-0 h-10 pl-3 pr-8 text-sm text-gray-700 bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-300"
              >
                <option value="ALL">Tất cả dạng bài</option>
                <option value="MULTIPLE_CHOICE">Trắc nghiệm</option>
                <option value="TRUE_FALSE">Đúng / Sai</option>
                <option value="MATCHING">Nối từ / Ghép câu</option>
                <option value="FILL_IN_BLANK">Điền từ khuyết</option>
                <option value="SHORT_ANSWER">Trả lời ngắn</option>
                <option value="ESSAY">Tự luận</option>
              </select>
            </div>

            {/* Difficulty Filter */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-500 dark:text-gray-400">
                Độ khó
              </label>
              <select
                aria-label="Độ khó"
                value={selectedDifficulty}
                onChange={(e) => setSelectedDifficulty(e.target.value)}
                className="w-full min-w-0 h-10 pl-3 pr-8 text-sm text-gray-700 bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-300"
              >
                <option value="ALL">Tất cả độ khó</option>
                <option value="1">1 sao · Rất dễ</option>
                <option value="2">2 sao · Dễ</option>
                <option value="3">3 sao · Trung bình</option>
                <option value="4">4 sao · Khó</option>
                <option value="5">5 sao · Nâng cao</option>
              </select>
            </div>

            {/* Game PK Filter */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-500 dark:text-gray-400">
                Chế độ Game PK
              </label>
              <select
                aria-label="Chế độ game PK"
                value={selectedGameFilter}
                onChange={(e) => setSelectedGameFilter(e.target.value)}
                className="w-full min-w-0 h-10 pl-3 pr-8 text-sm text-gray-700 bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-300"
              >
                <option value="ALL">Tất cả câu hỏi</option>
                <option value="true">Chỉ câu hỏi Game PK</option>
                <option value="false">Không phải Game</option>
              </select>
            </div>
          </div>
        </form>
      </div>

      {/* Question Table View */}
      <div className="bg-white border border-gray-200 rounded-2xl shadow-theme-xs overflow-hidden dark:bg-gray-900 dark:border-gray-800">
        <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-gray-800 dark:text-white">
              Danh sách kết quả
            </span>
            <span className="px-2.5 py-0.5 text-xs font-medium bg-gray-100 text-gray-600 rounded-full dark:bg-gray-800 dark:text-gray-300">
              {totalItems} câu hỏi
            </span>
          </div>
        </div>

        {errorMsg && (
          <div className="p-4 m-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl dark:bg-rose-500/10 dark:border-rose-900/40 dark:text-rose-400">
            {errorMsg}
          </div>
        )}

        <div className="overflow-x-auto">
          <Table className="w-full table-fixed max-sm:min-w-[640px]">
            <colgroup>
              <col className="w-[88px] xl:w-[112px]" />
              <col className="w-[128px] xl:w-[160px]" />
              <col />
              <col className="w-[88px] xl:w-[104px]" />
              <col className="w-[120px] xl:w-[144px]" />
              <col className="w-[128px] xl:w-[144px]" />
            </colgroup>
            <TableHeader className="bg-gray-50 dark:bg-gray-800/50">
              <TableRow>
                <TableCell
                  isHeader
                  className="px-2 xl:px-4 py-3.5 text-left text-xs font-semibold text-gray-500 dark:text-gray-400"
                >
                  # Mã & cấp độ
                </TableCell>
                <TableCell
                  isHeader
                  className="px-2 xl:px-4 py-3.5 text-left text-xs font-semibold text-gray-500 dark:text-gray-400"
                >
                  Kỹ năng & dạng bài
                </TableCell>
                <TableCell
                  isHeader
                  className=" px-2 xl:px-4 py-3.5 text-left text-xs font-semibold text-gray-500 dark:text-gray-400"
                >
                  Nội dung câu hỏi
                </TableCell>
                <TableCell
                  isHeader
                  className="px-2 xl:px-4 py-3.5 text-center text-xs font-semibold text-gray-500 dark:text-gray-400"
                >
                  Tệp đính kèm
                </TableCell>
                <TableCell
                  isHeader
                  className="px-2 xl:px-4 py-3.5 text-left text-xs font-semibold text-gray-500 dark:text-gray-400"
                >
                  Đáp án & độ khó
                </TableCell>
                <TableCell
                  isHeader
                  className="px-2 xl:px-4 py-3.5 text-center text-xs font-semibold text-gray-500 dark:text-gray-400"
                >
                  Thao tác
                </TableCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell
                    className="px-5 py-12 text-center text-gray-400 dark:text-gray-500"
                    colSpan={6}
                  >
                    <div className="flex flex-col items-center justify-center gap-2">
                      <div className="w-8 h-8 border-2 border-brand-500 border-t-transparent rounded-full animate-spin"></div>
                      <span className="text-sm">
                        Đang tải dữ liệu câu hỏi...
                      </span>
                    </div>
                  </TableCell>
                </TableRow>
              ) : questions.length === 0 ? (
                <TableRow>
                  <TableCell
                    className="px-5 py-12 text-center text-gray-400 dark:text-gray-500"
                    colSpan={6}
                  >
                    <div className="flex flex-col items-center justify-center gap-2">
                      <DocsIcon className="w-10 h-10 text-gray-300 dark:text-gray-600" />
                      <p className="text-base font-medium text-gray-600 dark:text-gray-400">
                        Chưa có câu hỏi nào phù hợp với bộ lọc
                      </p>
                      <Link href="/questions/create">
                        <Button size="sm" variant="outline" className="mt-2">
                          Thêm câu hỏi mới ngay
                        </Button>
                      </Link>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                questions.map((q) => {
                  const hskStyle = HSK_COLORS[q.hskLevel] || HSK_COLORS[1];
                  const skillInfo = SKILL_MAP[q.skill] || {
                    label: q.skill,
                    icon: "📝",
                    color: "light",
                  };
                  const hasAudio = !!q.payload?.audioUrl;
                  const hasImage = !!q.payload?.imageUrl;

                  return (
                    <TableRow
                      key={q.id}
                      className="border-b border-gray-100 hover:bg-gray-50/60 dark:border-gray-800/80 dark:hover:bg-gray-800/30 transition-colors"
                    >
                      {/* ID & HSK Level */}
                      <TableCell className="px-2 xl:px-4 py-4 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span
                            className={`inline-flex items-center justify-center font-bold text-xs px-2.5 py-1 rounded-lg border ${hskStyle.bg} ${hskStyle.text} ${hskStyle.border}`}
                          >
                            HSK {q.hskLevel}
                          </span>
                          <span className="text-xs font-mono text-gray-400">
                            #{q.id}
                          </span>
                        </div>
                      </TableCell>

                      {/* Skill & Type */}
                      <TableCell className="px-2 xl:px-4 py-4 whitespace-nowrap">
                        <div className="flex flex-col gap-1 items-start">
                          <Badge
                            variant="light"
                            color={skillInfo.color}
                            size="sm"
                          >
                            <span aria-hidden="true">{skillInfo.icon}</span>
                            {skillInfo.label}
                          </Badge>
                          <span className="max-w-full truncate text-xs text-gray-500 dark:text-gray-400" title={TYPE_MAP[q.type] || q.type}>
                            {TYPE_MAP[q.type] || q.type}
                          </span>
                        </div>
                      </TableCell>

                      {/* Question Content */}
                      <TableCell className="min-w-0 [overflow-wrap:anywhere] px-2 xl:px-4 py-4">
                        <div className="space-y-1">
                          <p className="text-sm font-medium text-gray-900 dark:text-white line-clamp-2">
                            {q.payload?.text || "Chưa có nội dung"}
                          </p>
                          {q.payload.source && (
                            <p className="text-xs text-gray-500">
                              {q.payload.source.lessonTitle} · Trang PDF{" "}
                              {q.payload.source.pdfPage}
                            </p>
                          )}
                          {preparationIssues(q).length > 0 && (
                            <p className="text-xs text-amber-600">
                              {preparationIssues(q).join(" · ")}
                            </p>
                          )}
                          {q.payload?.pinyin && (
                            <p className="text-xs text-brand-600 dark:text-brand-400 font-mono">
                              {q.payload.pinyin}
                            </p>
                          )}
                          {q.payload?.translation && (
                            <p className="text-xs text-gray-400 dark:text-gray-500 italic line-clamp-1">
                              &quot;{q.payload.translation}&quot;
                            </p>
                          )}
                        </div>
                      </TableCell>

                      {/* Media */}
                      <TableCell className="px-2 xl:px-4 py-4 text-center whitespace-nowrap">
                        <div className="flex min-h-8 items-center justify-center gap-1.5">
                          {hasAudio ? (
                            <button
                              onClick={() => toggleAudio(q)}
                              type="button"
                              aria-label="Nghe âm thanh"
                              title="Nghe âm thanh"
                              className={`inline-flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                                activeAudioUrl === String(q.id) &&
                                isPlayingAudio
                                  ? "bg-brand-500 text-white animate-pulse"
                                  : "bg-sky-50 text-sky-600 hover:bg-sky-100 dark:bg-sky-500/15 dark:text-sky-400"
                              }`}
                            >
                              <AudioIcon className="block size-4" />
                            </button>
                          ) : !hasImage ? (
                            <span className="text-xs text-gray-400 dark:text-gray-500">
                              —
                            </span>
                          ) : null}

                          {hasImage ? (
                            <a
                              href={
                                resolveFileUrl(
                                  q.payload.imageUrl,
                                  API_BASE_URL,
                                ) ?? undefined
                              }
                              target="_blank"
                              rel="noreferrer"
                              aria-label="Xem ảnh minh họa"
                              title="Xem ảnh minh họa"
                              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-400 transition-colors"
                            >
                              <FileIcon className="block size-4" />
                            </a>
                          ) : null}
                        </div>
                      </TableCell>

                      {/* Answer & Difficulty */}
                      <TableCell className="px-2 xl:px-4 py-4 whitespace-nowrap">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-800">
                              {q.correctAnswer?.rubric
                                ? "Chấm thủ công"
                                : q.correctAnswer?.answer
                                  ? `Đáp án: ${q.correctAnswer.answer}`
                                  : "Chờ đáp án"}
                            </span>
                            {q.isGameQuestion && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                                PK 1v1
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-amber-500 flex items-center">
                            {"★".repeat(Math.min(5, Math.max(1, q.difficulty)))}
                            {"☆".repeat(
                              Math.max(
                                0,
                                5 - Math.min(5, Math.max(1, q.difficulty)),
                              ),
                            )}
                          </div>
                        </div>
                      </TableCell>

                      {/* Actions */}
                      <TableCell className="px-2 xl:px-4 py-4 text-center">
                        <div className="inline-flex flex-wrap items-center justify-center gap-1.5">
                          <Link
                            href={"/questions/" + q.id + "/edit"}
                            aria-label={
                              q.skill === "LISTENING" && !hasAudio
                                ? "Gắn âm thanh"
                                : "Sửa câu hỏi"
                            }
                            title={
                              q.skill === "LISTENING" && !hasAudio
                                ? "Gắn âm thanh"
                                : "Sửa câu hỏi"
                            }
                            className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-brand-600 transition hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-500/10"
                          >
                            <PencilIcon
                              aria-hidden="true"
                              className="block size-4"
                            />
                          </Link>
                          <button
                            onClick={() => {
                              setPreviewQuestion(q);
                            }}
                            type="button"
                            aria-label="Xem trước mô phỏng học viên"
                            title="Xem trước mô phỏng học viên"
                            className="inline-flex size-8 shrink-0 items-center justify-center text-gray-500 rounded-lg hover:bg-gray-100 hover:text-brand-500 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-brand-400 transition-colors"
                          >
                            <EyeIcon className="block size-4" />
                          </button>
                          <button
                            onClick={() => setDeleteTargetId(q.id)}
                            type="button"
                            aria-label="Xóa câu hỏi"
                            title="Xóa câu hỏi"
                            className="inline-flex size-8 shrink-0 items-center justify-center text-gray-500 rounded-lg hover:bg-rose-50 hover:text-rose-600 dark:text-gray-400 dark:hover:bg-rose-500/10 dark:hover:text-rose-400 transition-colors"
                          >
                            <TrashBinIcon className="block size-4" />
                          </button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination Bar */}
        {totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 p-4 dark:border-gray-800">
            <span className="text-sm text-gray-500 dark:text-gray-400">
              Trang {page}/{totalPages} · {totalItems.toLocaleString("vi-VN")} câu hỏi
            </span>
            <Pagination
              currentPage={page}
              totalPages={totalPages}
              onPageChange={handlePageChange}
            />
          </div>
        )}
      </div>

      <Modal
        isOpen={!!previewQuestion}
        onClose={() => setPreviewQuestion(null)}
        className="max-w-3xl p-6 sm:p-8"
      >
        {previewQuestion && (
          <div className="space-y-5">
            <QuestionPreview
              key={previewQuestion.id}
              question={previewQuestion}
            />
            <div className="flex justify-between gap-3">
              <Link
                href={`/questions/${previewQuestion.id}/edit`}
                className="text-sm font-medium text-brand-600"
              >
                Sửa đề / đáp án / audio
              </Link>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPreviewQuestion(null)}
              >
                Đóng
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={deleteTargetId !== null}
        onClose={() => setDeleteTargetId(null)}
        className="max-w-md p-6"
      >
        <div className="space-y-4 text-center">
          <div className="flex items-center justify-center w-12 h-12 mx-auto rounded-full bg-rose-50 text-rose-500 dark:bg-rose-500/10 dark:text-rose-400">
            <TrashBinIcon className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white">
              Xác nhận xóa câu hỏi #{deleteTargetId}
            </h3>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Hành động này sẽ xóa câu hỏi khỏi ngân hàng đề thi và được ghi lại
              trong nhật ký truy vết hệ thống.
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteTargetId(null)}
              disabled={isDeleting}
            >
              Hủy bỏ
            </Button>
            <button
              onClick={confirmDelete}
              disabled={isDeleting}
              className="px-4 py-2.5 text-sm font-medium text-white bg-rose-600 rounded-lg hover:bg-rose-700 disabled:opacity-50 transition shadow-theme-xs"
            >
              {isDeleting ? "Đang xóa..." : "Xác nhận xóa"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
