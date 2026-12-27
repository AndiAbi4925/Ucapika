import { useEffect, useMemo, useRef, useState } from "react";
import type { TranscriptionItem, TranscriptionStatus } from "../../types/electron";
import { normalizeDbDate } from "../../utils/dateFormatting";
import {
  filterHistory,
  groupHistory,
  historyStatusLabels,
  historyText,
  serializeHistory,
} from "./ucapikaHistoryData";
import "./ucapikaHistory.css";

const pageSize = 25;
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

type ConfirmDelete = number | "all" | null;

interface UcapikaHistoryProps {
  onSaveAsNote: (text: string) => void;
  recordingEnabled?: boolean;
}

function downloadHistory(rows: TranscriptionItem[]) {
  const now = new Date();
  const url = URL.createObjectURL(
    new Blob([serializeHistory(rows, now)], { type: "application/json" })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `ucapika-history-${now.toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function UcapikaHistory({ onSaveAsNote, recordingEnabled = true }: UcapikaHistoryProps) {
  const api = window.electronAPI;
  const lifecycle = useRef({ request: 0, scope: 0 });
  const [rows, setRows] = useState<TranscriptionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<TranscriptionStatus | "all">("all");
  const [page, setPage] = useState(1);
  const [confirmation, setConfirmation] = useState<ConfirmDelete>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    const state = lifecycle.current;
    const refresh = async () => {
      const currentRequest = ++state.request;
      try {
        const nextRows = await api.getTranscriptions(-1, { includeDiscarded: true });
        if (currentRequest === state.request) {
          setRows(nextRows);
          setLoading(false);
          setLoadFailed(false);
        }
      } catch {
        if (currentRequest === state.request) {
          setRows([]);
          setLoading(false);
          setLoadFailed(true);
        }
      }
    };

    void refresh();
    const unsubscribers = [
      api?.onTranscriptionAdded?.(refresh),
      api?.onTranscriptionUpdated?.(refresh),
      api?.onTranscriptionDeleted?.(refresh),
      api?.onTranscriptionsCleared?.(refresh),
      api?.onDatabaseAccountScopeChanged?.(() => {
        state.scope++;
        setRows([]);
        setLoading(true);
        setLoadFailed(false);
        setPage(1);
        setConfirmation(null);
        setDeleting(false);
        setNotice("");
        setActionError("");
        void refresh();
      }),
    ];
    return () => {
      state.request++;
      state.scope++;
      for (const unsubscribe of unsubscribers) unsubscribe?.();
    };
  }, [api, reload]);

  const matches = useMemo(() => filterHistory(rows, query, status), [rows, query, status]);
  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const groups = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return groupHistory(matches.slice(start, start + pageSize));
  }, [currentPage, matches]);
  const hasFilters = Boolean(query.trim()) || status !== "all";

  function startDelete(target: ConfirmDelete) {
    setConfirmation(target);
    setNotice("");
    setActionError("");
  }

  async function deleteHistory() {
    if (confirmation === null || deleting) return;
    const target = confirmation;
    const state = lifecycle.current;
    const currentScope = state.scope;
    setDeleting(true);
    setActionError("");
    try {
      const result =
        target === "all" ? await api.clearTranscriptions() : await api.deleteTranscription(target);
      if (currentScope !== state.scope) return;
      if (!result.success) throw new Error("Delete failed");
      state.request++;
      setRows((current) => (target === "all" ? [] : current.filter((row) => row.id !== target)));
      setConfirmation(null);
      setPage(currentPage);
      setNotice(target === "all" ? "History cleared." : "Dictation deleted.");
      setReload((version) => version + 1);
    } catch {
      if (currentScope === state.scope) setActionError("Could not delete the selected history.");
    } finally {
      if (currentScope === state.scope) setDeleting(false);
    }
  }

  async function copyText(text: string) {
    const state = lifecycle.current;
    const currentScope = state.scope;
    setNotice("");
    setActionError("");
    try {
      const result = await api.writeClipboard(text);
      if (!result.success) throw new Error("Copy failed");
      if (currentScope === state.scope) setNotice("Dictation copied.");
    } catch {
      if (currentScope === state.scope) setActionError("Could not copy this dictation.");
    }
  }

  function exportHistory() {
    setActionError("");
    setNotice("");
    try {
      downloadHistory(matches);
      setNotice(
        `Export requested for ${matches.length} ${matches.length === 1 ? "entry" : "entries"}.`
      );
    } catch {
      setActionError("Could not export the selected history.");
    }
  }

  function renderConfirmation(target: Exclude<ConfirmDelete, null>, description: string) {
    if (confirmation !== target) return null;

    return (
      <div className="uc-history-confirm" role="group" aria-label="Confirm deletion">
        <p>{description}</p>
        <div className="uc-actions">
          <button
            type="button"
            className="uc-button"
            onClick={() => startDelete(null)}
            disabled={deleting}
          >
            Cancel
          </button>
          <button
            type="button"
            className="uc-button uc-history-delete"
            onClick={() => void deleteHistory()}
            disabled={deleting}
          >
            {deleting ? "Deleting…" : target === "all" ? "Clear history" : "Delete dictation"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <header className="uc-header">
        <h1>History</h1>
        {!recordingEnabled && <p>History is off. Turn it on in Settings to keep future transcripts.</p>}
      </header>
      <section className="uc-history uc-history-view" aria-label="Saved dictations">
        <div className="uc-history-toolbar">
          <label className="uc-field uc-history-search">
            Search dictations
            <input
              dir="auto"
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.currentTarget.value);
                setPage(1);
                startDelete(null);
              }}
              disabled={deleting}
            />
          </label>
          <label className="uc-field">
            Status
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.currentTarget.value as TranscriptionStatus | "all");
                setPage(1);
                startDelete(null);
              }}
              disabled={deleting}
            >
              <option value="all">All statuses</option>
              {Object.entries(historyStatusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="uc-history-overview">
          {!loading && !loadFailed && (
            <p role="status">
              {matches.length} {matches.length === 1 ? "entry" : "entries"}
            </p>
          )}
          <div className="uc-actions">
            <button
              type="button"
              className="uc-button"
              disabled={!matches.length || deleting}
              onClick={exportHistory}
            >
              {hasFilters ? "Export results" : "Export history"}
            </button>
            <button
              type="button"
              className="uc-button"
              disabled={!rows.length || deleting}
              aria-expanded={confirmation === "all"}
              onClick={() => startDelete("all")}
            >
              Clear all history
            </button>
          </div>
        </div>
        {renderConfirmation("all", "Delete all saved dictations, including outside these filters?")}
        {notice && <p role="status">{notice}</p>}
        {actionError && (
          <p role="alert" className="uc-error">
            {actionError}
          </p>
        )}
        {loading && <p role="status">Loading dictations…</p>}
        {loadFailed && (
          <div className="uc-actions">
            <p role="alert" className="uc-error">
              Could not load history.
            </p>
            <button
              type="button"
              className="uc-button"
              onClick={() => {
                setLoadFailed(false);
                setLoading(true);
                setReload((version) => version + 1);
              }}
            >
              Retry
            </button>
          </div>
        )}
        {!loading && !loadFailed && !matches.length && (
          <p>
            {hasFilters
              ? "No dictations match these filters."
              : "Your saved dictations will appear here."}
          </p>
        )}
        {Array.from(groups, ([day, statuses]) => (
          <section key={day} className="uc-history-day">
            <h2>{day}</h2>
            {Array.from(statuses, ([groupStatus, entries]) => (
              <section key={groupStatus} className="uc-history-status">
                <h3>{historyStatusLabels[groupStatus]}</h3>
                {entries.map((row) => {
                  const text = historyText(row);
                  const date = normalizeDbDate(row.timestamp);
                  return (
                    <article key={row.id} className="uc-history-row uc-history-entry">
                      <div>
                        {!Number.isNaN(date.getTime()) && (
                          <time dateTime={date.toISOString()}>{timeFormat.format(date)}</time>
                        )}
                        <p dir="auto">{text || "No transcript saved."}</p>
                      </div>
                      <div className="uc-actions uc-history-row-actions">
                        {text.trim() && (
                          <>
                            <button
                              type="button"
                              className="uc-button"
                              onClick={() => void copyText(text)}
                              disabled={deleting}
                            >
                              Copy
                            </button>
                            <button
                              type="button"
                              className="uc-button"
                              onClick={() => onSaveAsNote(text)}
                              disabled={deleting}
                            >
                              Save as note
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className="uc-button"
                          aria-expanded={confirmation === row.id}
                          onClick={() => startDelete(row.id)}
                          disabled={deleting}
                        >
                          Delete
                        </button>
                      </div>
                      {renderConfirmation(row.id, "Delete this dictation from history?")}
                    </article>
                  );
                })}
              </section>
            ))}
          </section>
        ))}
        {pageCount > 1 && (
          <nav className="uc-history-pagination" aria-label="History pages">
            <button
              type="button"
              className="uc-button"
              onClick={() => {
                setPage(currentPage - 1);
                startDelete(null);
              }}
              disabled={currentPage === 1 || deleting}
            >
              Previous
            </button>
            <span aria-live="polite">
              Page {currentPage} of {pageCount}
            </span>
            <button
              type="button"
              className="uc-button"
              onClick={() => {
                setPage(currentPage + 1);
                startDelete(null);
              }}
              disabled={currentPage === pageCount || deleting}
            >
              Next
            </button>
          </nav>
        )}
      </section>
    </>
  );
}
