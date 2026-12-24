// The learning book: chapters, and every answer ever given. Kept in this browser only.
import { recall, type Answer, type Memory } from "./memory";

export type Line = {
  id: string;
  text: string;   // the idea, told with something from the reader's own life
  key: string;    // the word in the text that is asked for
  plain: string;  // the same idea in general words
  ask: string;    // the question
  learnedAt?: string; // only when it joined the chapter later than the rest
  source?: { title: string; url: string; quote: string }; // only kept when the quote was found word for word
};
export type Chapter = { id: string; skill: string; title: string; world: string; lines: Line[]; learnedAt: string };
export type Card = Line & Memory & { chapter: Chapter };

const BOOK = "careeros_book";
const LOG = "careeros_book_log";

function read<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try { const v = JSON.parse(localStorage.getItem(key) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
function write(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new Event("careeros-book-change"));
}

export const getBook = () => read<Chapter>(BOOK);
export const getLog = () => read<Answer>(LOG);

export function saveChapter(c: Chapter) {
  const book = getBook();
  const i = book.findIndex(x => x.id === c.id);
  if (i < 0) book.unshift(c); else book[i] = c;
  write(BOOK, book);
}
export function removeChapter(id: string) {
  const gone = new Set(getBook().find(c => c.id === id)?.lines.map(l => l.id));
  localStorage.setItem(LOG, JSON.stringify(getLog().filter(a => !gone.has(a.line))));
  write(BOOK, getBook().filter(c => c.id !== id));
}
export function answer(line: string, ok: boolean) {
  write(LOG, [...getLog(), { line, at: new Date().toISOString(), ok }]);
}

export function cards(book = getBook(), log = getLog()): Card[] {
  return book.flatMap(chapter => chapter.lines.map(l => ({ ...l, ...recall(l.id, l.learnedAt ?? chapter.learnedAt, log), chapter })));
}
export const dueCards = () => cards().filter(c => c.due).sort((a, b) => a.know - b.know);
