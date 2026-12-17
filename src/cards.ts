import { openDB } from "idb";

export function cardNumber(input: string) {
  const code = input
    .normalize("NFKC")
    .toUpperCase()
    .replace(/\s/g, "")
    .replace(/[ー−–]/g, "-");
  const match = code.match(/^([A-Z]+\d*)-(\d+)([A-Z]*)$/);
  return match ? (match[1] + "-" + match[2] + " " + match[3]).trim() : "";
}

export type Card = { number: string; count: number; updated: number };
const database = openDB("encore", 1, {
  upgrade(db) {
    db.createObjectStore("cards", { keyPath: "number" });
    db.createObjectStore("codes");
  },
});
export async function list(): Promise<Card[]> {
  return (await (await database).getAll("cards")).sort((a, b) => b.updated - a.updated);
}
export async function known(code: string): Promise<string | undefined> {
  return (await database).get("codes", code);
}
export async function change(number: string, delta: number, code?: string) {
  const tx = (await database).transaction(["cards", "codes"], "readwrite");
  const cards = tx.objectStore("cards");
  const count = ((await cards.get(number))?.count ?? 0) + delta;
  if (count > 0) await cards.put({ number, count, updated: Date.now() });
  else await cards.delete(number);
  if (code) await tx.objectStore("codes").put(number, code);
  await tx.done;
}
