import { useState, type FormEvent } from "react";
import { DICTIONARY_MAX_WORDS, DICTIONARY_WORD_MAX_LENGTH } from "../../helpers/dragonImport";
import { useSettingsStore } from "../../stores/settingsStore";
import { getAgentName } from "../../utils/agentName";
import { dictionaryWordKey } from "../../utils/dictionaryWordKey";

const alphabetize = new Intl.Collator(undefined, { sensitivity: "base" });

export function UcapikaDictionary() {
  const words = useSettingsStore((state) => state.customDictionary);
  const updateWords = useSettingsStore((state) => state.updateCustomDictionary);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const agentKey = dictionaryWordKey(getAgentName());
  const visible = words
    .filter((word) => {
      const key = dictionaryWordKey(word);
      return key !== agentKey && key.includes(dictionaryWordKey(query));
    })
    .sort(alphabetize.compare);

  function resetForm() {
    setDraft("");
    setEditing(null);
    setError("");
  }

  function saveWord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const word = draft.normalize("NFC").trim().replace(/\s+/g, " ");
    const key = dictionaryWordKey(word);
    if (!key) return;
    if (word.length > DICTIONARY_WORD_MAX_LENGTH) {
      setError(`Use ${DICTIONARY_WORD_MAX_LENGTH} characters or fewer.`);
      return;
    }
    if (words.some((existing) => existing !== editing && dictionaryWordKey(existing) === key)) {
      setError("This term is already in your vocabulary.");
      return;
    }
    if (editing === null && words.length >= DICTIONARY_MAX_WORDS) {
      setError("Your vocabulary is full. Delete a term before adding another.");
      return;
    }
    if (word !== editing) updateWords({ add: [word], remove: editing === null ? [] : [editing] });
    resetForm();
  }

  return (
    <>
      <header className="uc-header">
        <h1>Vocabulary</h1>
        <p>Add names, acronyms, and phrases that need the right spelling in dictation.</p>
      </header>
      <section className="uc-card" aria-label="Personal vocabulary">
        <form className="uc-dictionary-form" onSubmit={saveWord}>
          <label className="uc-field">
            {editing === null ? "New term" : "Edit term"}
            <input
              dir="auto"
              className="uc-text-input"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setError("");
              }}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "uc-vocabulary-error" : undefined}
              placeholder="e.g. Ayu Pranata"
            />
          </label>
          <button className="uc-button uc-primary" type="submit" disabled={!draft.trim()}>
            {editing === null ? "Add term" : "Save term"}
          </button>
          {editing !== null && (
            <button className="uc-button" type="button" onClick={resetForm}>
              Cancel
            </button>
          )}
        </form>
        {error && (
          <p className="uc-error" id="uc-vocabulary-error" role="alert">
            {error}
          </p>
        )}
        <label className="uc-field">
          Search vocabulary
          <input
            dir="auto"
            className="uc-text-input"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {visible.length === 0 ? (
          <p>{query.trim() ? "No matching terms." : "No personal terms yet."}</p>
        ) : (
          <ul className="uc-dictionary-list">
            {visible.map((word) => (
              <li key={word} className="uc-history-row">
                <span>{word}</span>
                <div className="uc-actions">
                  <button
                    className="uc-button"
                    type="button"
                    aria-label={`Edit ${word}`}
                    onClick={() => {
                      setEditing(word);
                      setDraft(word);
                      setError("");
                    }}
                  >
                    Edit
                  </button>
                  <button
                    className="uc-button"
                    type="button"
                    aria-label={`Delete ${word}`}
                    onClick={() => {
                      updateWords({ remove: [word] });
                      if (editing === word) resetForm();
                    }}
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
