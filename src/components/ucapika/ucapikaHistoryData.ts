import type { TranscriptionItem, TranscriptionStatus } from "../../types/electron";
import { normalizeDbDate } from "../../utils/dateFormatting";

export const historyStatusLabels: Record<TranscriptionStatus, string> = {
  completed: "Completed",
  pending: "Pending",
  failed: "Failed",
  discarded: "Discarded",
};

export function historyText(item: TranscriptionItem): string {
  return item.text?.trim() ? item.text : item.raw_text || "";
}

export function filterHistory(
  rows: TranscriptionItem[],
  query: string,
  status: TranscriptionStatus | "all"
): TranscriptionItem[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    if (status !== "all" && row.status !== status) return false;
    const searchable = historyText(row).toLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
}

export function groupHistory(rows: TranscriptionItem[]) {
  const days = new Map<string, Map<TranscriptionStatus, TranscriptionItem[]>>();

  for (const row of rows) {
    const date = normalizeDbDate(row.timestamp);
    const day = Number.isNaN(date.getTime())
      ? "Unknown date"
      : date.toLocaleDateString(undefined, { dateStyle: "long" });
    let statuses = days.get(day);
    if (!statuses) {
      statuses = new Map();
      days.set(day, statuses);
    }
    let entries = statuses.get(row.status);
    if (!entries) {
      entries = [];
      statuses.set(row.status, entries);
    }
    entries.push(row);
  }

  return days;
}

export function serializeHistory(rows: TranscriptionItem[], exportedAt: Date): string {
  return `${JSON.stringify(
    {
      exportedAt: exportedAt.toISOString(),
      entries: rows.map((row) => ({
        timestamp: row.timestamp,
        status: row.status,
        text: historyText(row),
      })),
    },
    null,
    2
  )}\n`;
}
