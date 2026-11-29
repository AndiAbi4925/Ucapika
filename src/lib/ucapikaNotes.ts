import type { NoteItem } from "../types/electron";
import { documentSaveUpdates } from "./noteEditorPendingSave";

export type UcapikaNote = Pick<NoteItem, "id" | "title" | "content" | "updated_at">;

export async function getUcapikaNotesSpace(): Promise<number> {
  const spaceId = await window.electronAPI.getPrivateSpaceId?.();
  if (spaceId == null) throw new Error("Local notes storage is unavailable.");
  return spaceId;
}

function isLocalPlainNote(note: NoteItem, spaceId: number): boolean {
  return (
    note.space_id === spaceId &&
    note.note_type === "personal" &&
    !note.cloud_id &&
    !note.is_shared &&
    !note.transcript &&
    !note.enhanced_content &&
    !note.deleted_at
  );
}

export async function listUcapikaNotes(spaceId: number): Promise<UcapikaNote[]> {
  const notes = await window.electronAPI.getNotes("personal", -1, null, null, [spaceId]);
  return notes.filter((note) => isLocalPlainNote(note, spaceId));
}

export async function readUcapikaNote(id: number, spaceId: number): Promise<UcapikaNote> {
  const note = await window.electronAPI.getNote(id);
  if (!note || !isLocalPlainNote(note, spaceId)) throw new Error("This note is unavailable.");
  return note;
}

export async function writeUcapikaNote(
  spaceId: number,
  title: string,
  content: string,
  previous: UcapikaNote | null
): Promise<UcapikaNote | null> {
  if (!previous && !title.trim() && !content.trim()) return null;

  const result = previous
    ? await window.electronAPI.updateNote(
        previous.id,
        documentSaveUpdates({
          noteId: previous.id,
          title,
          content,
          contentEdited: content !== previous.content,
          clearContent: !content.trim() && Boolean(previous.content.trim()),
        })
      )
    : await window.electronAPI.saveNote(title, content, "personal", null, null, null, spaceId);
  if (!result.success || !result.note) throw new Error("Could not save the note.");
  return result.note;
}

export async function saveUcapikaDictationNote(text: string): Promise<number> {
  const firstLine = text.trim().split(/\r?\n/, 1)[0].trim();
  if (!firstLine) throw new Error("The dictation is empty.");
  const characters = Array.from(firstLine);
  const title =
    characters.length > 64 ? `${characters.slice(0, 63).join("").trimEnd()}…` : firstLine;
  const note = await writeUcapikaNote(await getUcapikaNotesSpace(), title, text, null);
  if (!note) throw new Error("Could not save the dictation as a note.");
  return note.id;
}
