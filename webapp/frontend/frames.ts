import type { Graph, Step } from "./types";

export function expand(s: Step, graph: Graph): Step {
  if (!s || !("frame" in s) || !s.frame) return s;
  const { frame, ...meta } = s;
  const width = "iteration" in meta ? 3 : 4;
  const column = (k: number) =>
    Object.fromEntries(
      graph.vertices.map((v, i) => [v.id, frame[i * width + k]]),
    );
  if ("iteration" in meta)
    return {
      ...meta,
      probabilities: column(0),
      red: column(1),
      other: column(2),
    };
  return {
    ...meta,
    outcomes_by_vertex: Object.fromEntries(
      graph.vertices.map((v, i) => {
        const j = 4 * i;
        return [
          v.id,
          {
            P: frame[j],
            Q: frame[j + 1],
            D: frame[j + 2],
            timeout: frame[j + 3],
          },
        ];
      }),
    ),
  };
}
