// The learning book: chapters, and every answer ever given. Kept in the person's account (lib/growth-store.ts).
import { readList, writePart } from "./growth-store";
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

const CHANGED = "careeros-book-change";
const write = (part: "book" | "log", value: unknown) => writePart(part, value, CHANGED);

export const getBook = () => readList<Chapter>("book");
export const getLog = () => readList<Answer>("log");

export function saveChapter(c: Chapter) {
  const book = [...getBook()];
  const i = book.findIndex(x => x.id === c.id);
  if (i < 0) book.unshift(c); else book[i] = c;
  write("book", book);
}
export function removeChapter(id: string) {
  const gone = new Set(getBook().find(c => c.id === id)?.lines.map(l => l.id));
  writePart("log", getLog().filter(a => !gone.has(a.line)));
  write("book", getBook().filter(c => c.id !== id));
}
export function answer(line: string, ok: boolean) {
  write("log", [...getLog(), { line, at: new Date().toISOString(), ok }]);
}

export function cards(book = getBook(), log = getLog()): Card[] {
  return book.flatMap(chapter => chapter.lines.map(l => ({ ...l, ...recall(l.id, l.learnedAt ?? chapter.learnedAt, log), chapter })));
}
export const dueCards = () => cards().filter(c => c.due).sort((a, b) => a.know - b.know);
