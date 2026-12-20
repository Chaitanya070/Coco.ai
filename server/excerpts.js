import { matches, words, scoped } from "./memory.js";

// The automatic context and the lookup tool use the same match-centered window.
export function excerpts(db, query, opts, width = 950) {
  const terms = words(query);
  if (!terms.size) return [];
  return db.knowledge
    .filter((d) => scoped(d, opts.project, opts.cross))
    .map((d) => {
      const hits = matches(terms, d.content);
      const title = matches(terms, d.title).length;
      const start = hits.length
        ? Math.max(
            0,
            d.content.toLowerCase().indexOf(hits[0]) - Math.floor(width / 3),
          )
        : 0;
      return {
        id: d.id,
        title: d.title,
        updated: d.updated,
        text: d.content.slice(start, start + width),
        score:
          (hits.length + title * 2) *
          (d.project && d.project === opts.project ? 1.2 : 1),
      };
    })
    .filter((c) => c.score)
    .sort((a, b) => b.score - a.score);
}
