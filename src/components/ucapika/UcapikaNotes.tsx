import { useCallback, useEffect, useRef, useState } from "react";
import {
  getUcapikaNotesSpace,
  listUcapikaNotes,
  readUcapikaNote,
  writeUcapikaNote,
  type UcapikaNote,
} from "../../lib/ucapikaNotes";
import { UcapikaBackup } from "./UcapikaBackup";
import "./ucapikaNotes.css";

const AUTOSAVE_DELAY_MS = 350;

interface Draft {
  title: string;
  content: string;
  saved: UcapikaNote | null;
  pending: Promise<boolean> | null;
  status: "idle" | "saving" | "saved" | "failed";
}

function makeDraft(note: UcapikaNote | null): Draft {
  return {
    title: note?.title ?? "",
    content: note?.content ?? "",
    saved: note,
    pending: null,
    status: note ? "saved" : "idle",
  };
}

function noteTitle(note: Pick<UcapikaNote, "title">) {
  return note.title.trim() || "Untitled note";
}

function rememberNote(notes: UcapikaNote[], note: UcapikaNote) {
  return [note, ...notes.filter((item) => item.id !== note.id)];
}

export function UcapikaNotes({ openNoteId }: { openNoteId?: number | null }) {
  const [notes, setNotes] = useState<UcapikaNote[]>([]);
  const [spaceId, setSpaceId] = useState<number | null>(null);
  const [editor, setEditor] = useState<Draft | null>(null);
  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const draft = useRef<Draft | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const mounted = useRef(false);
  const openedDictationId = useRef<number | null>(null);
  const openRequest = useRef(0);
  const titleInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const id = await getUcapikaNotesSpace();
        const items = await listUcapikaNotes(id);
        if (active) {
          setNotes(items);
          setSpaceId(id);
        }
      } catch {
        if (active) setError("Could not load local notes.");
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [loadAttempt]);

  const refreshDraft = useCallback((item: Draft) => {
    if (mounted.current && draft.current === item) setEditor({ ...item });
  }, []);

  const saveDraft = useCallback(
    (item: Draft) => {
      window.clearTimeout(timer.current);
      if (item.pending) return item.pending;
      if (spaceId == null) return Promise.resolve(false);

      item.pending = Promise.resolve()
        .then(async () => {
          while (
            item.title !== (item.saved?.title ?? "") ||
            item.content !== (item.saved?.content ?? "")
          ) {
            if (!item.saved && !item.title.trim() && !item.content.trim()) break;
            item.status = "saving";
            refreshDraft(item);
            const title = item.title;
            const content = item.content;
            const saved = await writeUcapikaNote(spaceId, title, content, item.saved);
            if (!saved) break;
            item.saved = saved;
            if (mounted.current) setNotes((items) => rememberNote(items, saved));
            // SQLite normalizes an explicit whitespace-only body clear to an empty string.
            if (item.content === content) item.content = saved.content;
          }
          item.status = item.saved ? "saved" : "idle";
          return true;
        })
        .catch(() => {
          item.status = "failed";
          return false;
        })
        .finally(() => {
          item.pending = null;
          refreshDraft(item);
        });
      return item.pending;
    },
    [refreshDraft, spaceId]
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (draft.current) void saveDraft(draft.current);
    };
  }, [saveDraft]);

  const open = useCallback(
    async (note: UcapikaNote | null, request = ++openRequest.current) => {
      if (note && draft.current?.saved?.id === note.id) return true;
      if (draft.current && !(await saveDraft(draft.current))) return false;
      if (!mounted.current || request !== openRequest.current) return false;
      setCopied(false);
      const next = makeDraft(note);
      draft.current = next;
      refreshDraft(next);
      setError("");
      setConfirming(false);
      return true;
    },
    [refreshDraft, saveDraft]
  );

  useEffect(() => {
    if (openNoteId == null || openedDictationId.current === openNoteId || spaceId == null || busy)
      return;
    const request = ++openRequest.current;
    let active = true;
    async function openSavedDictation(id: number, localSpace: number) {
      try {
        const note = await readUcapikaNote(id, localSpace);
        if (!active || request !== openRequest.current) return;
        openedDictationId.current = id;
        setNotes((items) => rememberNote(items, note));
        if (await open(note, request)) setSearch("");
      } catch {
        if (active && request === openRequest.current)
          setError("Could not open the saved dictation.");
      }
    }
    void openSavedDictation(openNoteId, spaceId);
    return () => {
      active = false;
    };
  }, [busy, open, openNoteId, spaceId]);

  function change(field: "title" | "content", value: string) {
    const item = draft.current;
    if (!item) return;
    setCopied(false);
    item[field] = value;
    item.status = "saving";
    refreshDraft(item);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void saveDraft(item), AUTOSAVE_DELAY_MS);
  }

  useEffect(() => {
    const flush = () => {
      if (draft.current?.status === "saving") void saveDraft(draft.current);
    };
    window.addEventListener("blur", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("blur", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, [saveDraft]);

  async function startNote() {
    if (await open(null)) requestAnimationFrame(() => titleInput.current?.focus());
  }

  async function exportMarkdown() {
    const item = draft.current;
    if (!item?.saved) return;
    setError("");
    setBusy(true);
    try {
      if (!(await saveDraft(item))) return;
      const result = await window.electronAPI.exportNote(item.saved.id, "md");
      if (!result.success && result.error) setError("Could not export this note.");
    } catch {
      setError("Could not export this note.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteNote() {
    const item = draft.current;
    if (!item?.saved || !confirming) return;
    const id = item.saved.id;
    setBusy(true);
    setError("");
    try {
      // Finish queued writes before removing their row.
      if (!(await saveDraft(item))) return;
      const result = await window.electronAPI.deleteNote(id);
      if (!result.success) throw new Error("Delete failed");
      if (localStorage.getItem("ucapikaNewestNote") === String(id))
        localStorage.removeItem("ucapikaNewestNote");
      setNotes((items) => items.filter((note) => note.id !== id));
      if (draft.current === item) {
        draft.current = null;
        setEditor(null);
        setConfirming(false);
      }
    } catch {
      setError("Could not delete this note.");
    } finally {
      setBusy(false);
    }
  }

  const query = search.trim().toLocaleLowerCase();
  const visibleNotes = notes.filter((note) =>
    `${note.title}\n${note.content}`.toLocaleLowerCase().includes(query)
  );

  return (
    <div className="uc-notes">
      <section className="uc-card uc-notes-list" aria-labelledby="uc-notes-list-title">
        <div className="uc-notes-heading">
          <h2 id="uc-notes-list-title">Your notes</h2>
          <button
            className="uc-button uc-primary"
            type="button"
            disabled={busy || spaceId == null}
            onClick={() => void startNote()}
          >
            New note
          </button>
        </div>
        <label className="uc-field">
          Search notes
          <input
            dir="auto"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        {spaceId == null && !error && <p role="status">Loading notes…</p>}
        {spaceId != null && visibleNotes.length === 0 && (
          <p>{query ? "No matching notes." : "No notes yet."}</p>
        )}
        <ul>
          {visibleNotes.map((note) => (
            <li key={note.id}>
              <button
                type="button"
                aria-current={editor?.saved?.id === note.id ? "true" : undefined}
                disabled={busy}
                onClick={() => void open(note)}
              >
                <strong>{noteTitle(note)}</strong>
                <span>{note.content.trim()}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="uc-card uc-notes-editor" aria-labelledby="uc-notes-editor-title">
        <h2 id="uc-notes-editor-title">Note editor</h2>
        {error && (
          <p className="uc-error" role="alert">
            {error}
          </p>
        )}
        {spaceId == null && error && (
          <button
            className="uc-button"
            type="button"
            onClick={() => {
              setError("");
              setLoadAttempt((attempt) => attempt + 1);
            }}
          >
            Retry loading notes
          </button>
        )}
        {spaceId != null && (
          <UcapikaBackup
            disabled={busy || confirming}
            note={editor?.status === "saved" ? editor.saved : null}
            restore={async ({ title, content }) => {
              const restored = await writeUcapikaNote(spaceId, title, content, null);
              if (!restored) throw new Error();
              setNotes((items) => rememberNote(items, restored));
              if (await open(restored)) setSearch("");
            }}
          />
        )}
        {spaceId != null && !editor && <p>Choose a note or start a new one.</p>}
        {editor && (
          <>
            <label className="uc-field">
              Title
              <input
                dir="auto"
                ref={titleInput}
                placeholder="Untitled note"
                value={editor.title}
                disabled={busy || confirming}
                onChange={(event) => change("title", event.target.value)}
              />
            </label>
            <label className="uc-field uc-notes-content">
              Note
              <textarea
                dir="auto"
                value={editor.content}
                disabled={busy || confirming}
                onChange={(event) => change("content", event.target.value)}
              />
            </label>
            <div className="uc-notes-heading">
              {editor.status === "failed" ? (
                <div className="uc-actions">
                  <p className="uc-error" role="alert">
                    Could not autosave this note.
                  </p>
                  <button
                    className="uc-button"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (draft.current) void saveDraft(draft.current);
                    }}
                  >
                    Retry save
                  </button>
                </div>
              ) : (
                <p className="uc-notes-status" role="status">
                  {editor.status === "saving"
                    ? "Saving…"
                    : editor.status === "saved"
                      ? "Saved on this device"
                      : ""}
                </p>
              )}
              {editor.saved && !confirming && (
                <div className="uc-actions">
                  <button
                    type="button"
                    className="uc-button"
                    disabled={busy || !editor.content.trim()}
                    onClick={async () => {
                      try {
                        const result = await window.electronAPI.writeClipboard(editor.content);
                        if (result?.success === false) throw new Error();
                        setCopied(true);
                      } catch {
                        setError("Couldn’t copy. Select the text and copy it with your keyboard.");
                      }
                    }}
                  >
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <button
                    className="uc-button"
                    type="button"
                    disabled={busy}
                    onClick={() => void exportMarkdown()}
                  >
                    Export Markdown
                  </button>
                  <button
                    className="uc-button"
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirming(true)}
                  >
                    Delete
                  </button>
                </div>
              )}
            </div>
            {editor.saved && confirming && (
              <div
                className="uc-notes-confirm"
                role="group"
                aria-labelledby="uc-note-delete-caption"
              >
                <p id="uc-note-delete-caption">Delete “{noteTitle(editor)}” from this device?</p>
                <div className="uc-actions">
                  <button
                    className="uc-button"
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirming(false)}
                  >
                    Keep note
                  </button>
                  <button
                    className="uc-button uc-primary"
                    type="button"
                    disabled={busy}
                    onClick={() => void deleteNote()}
                  >
                    Delete note
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
