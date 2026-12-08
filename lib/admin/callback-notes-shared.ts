/** Shared by the callback notes API and the desk UI (no server imports). */
export const CALLBACK_NOTE_MAX = 2000;
/** Authors can correct their own note for this long after writing it. */
export const CALLBACK_NOTE_EDIT_WINDOW_MS = 10 * 60 * 1000;

export type CallbackNote = {
  author_id: string | null;
  author_name: string | null;
  body: string;
  created_at: string;
  edited_at: string | null;
  id: string;
  pinned: boolean;
};
