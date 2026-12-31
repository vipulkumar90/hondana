// Where the reader is, in a way that means the same in both languages:
// the scene, and how far through that scene, since paragraph counts differ.
export interface Place {
  n: number;
  scene: number;
  part: number;
}

const TOP = 88;

export function readPlace(article: HTMLElement, n: number): Place {
  const all = [...article.querySelectorAll<HTMLElement>('p[data-s]')];
  const p = all.find((el) => el.getBoundingClientRect().bottom > TOP) ?? all.at(-1);
  if (!p) return { n, scene: 0, part: 0 };
  const scene = Number(p.dataset.s);
  const mates = all.filter((el) => el.dataset.s === p.dataset.s);
  return { n, scene, part: mates.indexOf(p) / mates.length };
}

export function goToPlace(article: HTMLElement, { scene, part }: Place) {
  if (!scene && !part) return window.scrollTo(0, 0);
  const mates = article.querySelectorAll<HTMLElement>(`p[data-s="${scene}"]`);
  const p = mates[Math.min(mates.length - 1, Math.round(part * mates.length))];
  if (p) window.scrollTo(0, p.getBoundingClientRect().top + window.scrollY - TOP);
}

export const savedPlace = (book: string): Place | null => {
  try {
    return JSON.parse(localStorage.getItem(`hondana-place-${book}`) ?? 'null') as Place | null;
  } catch {
    return null;
  }
};
export const savePlace = (book: string, place: Place) =>
  localStorage.setItem(`hondana-place-${book}`, JSON.stringify(place));
