import type {
  Completed,
  GraphDocument,
  Method,
  Parameters,
  Step,
} from "./types";

type Fields = Record<string, unknown>;
const record = (v: unknown): v is Fields =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const numbers = (row: unknown, keys: string[]) =>
  record(row) && keys.every((k) => Number.isFinite(row[k]));
const outcomes = ["P", "Q", "D"];
const finite = [...outcomes, "timeout"];
const returns = ["trials", "returns", "return_probability"];

export function replay(
  document: GraphDocument,
  defaults: Record<Method, Parameters>,
) {
  const { graph, run } = document;
  if (
    !run ||
    run.graph_revision !== graph.revision ||
    !graph.start_id ||
    run.start_id !== graph.start_id ||
    typeof run.method !== "string" ||
    !Object.hasOwn(defaults, run.method) ||
    !record(run.parameters) ||
    !record(run.result) ||
    !Array.isArray(run.history)
  )
    return;
  const method = run.method as Method;
  const params = { ...defaults[method] };
  for (const [k, v] of Object.entries(run.parameters)) {
    if (!Object.hasOwn(params, k)) return;
    if (
      (typeof v === "number" && Number.isFinite(v)) ||
      (k === "fast" && typeof v === "boolean") ||
      (k === "max_steps" && v === null)
    )
      params[k] = v;
    else return;
  }
  const vertices = new Set(graph.vertices.map((v) => v.id));
  const route = (v: unknown) =>
    Array.isArray(v) && v.every((id) => vertices.has(id));
  const table = (v: unknown, keys?: string[]) =>
    record(v) &&
    Object.keys(v).length === vertices.size &&
    graph.vertices.every(
      ({ id }) =>
        Object.hasOwn(v, id) &&
        (keys ? numbers(v[id], keys) : Number.isFinite(v[id])),
    );
  const r = run.result,
    h: unknown[] = run.history;
  if (method === "polya") {
    if (!numbers(r, returns) || !route(r.trajectory)) return;
  } else if (
    !numbers(r, outcomes) ||
    "return_probability" in r ||
    ("timeout" in r && !Number.isFinite(r.timeout)) ||
    ("outcomes_by_vertex" in r && !table(r.outcomes_by_vertex, finite)) ||
    ("matrix" in r &&
      !numbers(r.matrix, [
        "size",
        "nnz",
        "horizon",
        "squares",
        "blocks",
        "seconds",
      ]))
  )
    return;
  const first = h[0];
  const full =
    record(first) &&
    (method === "exact" ||
      "red" in first ||
      "outcomes_by_vertex" in first ||
      "demos" in first ||
      "route" in first ||
      (Array.isArray(r.trajectory) && r.trajectory.length > 0));
  const valid = h.every((s, i) => {
    if (!record(s) || "frame" in s) return false;
    const tags = [
      "iteration",
      "stage",
      "step",
      "return_probability",
      "abs_error",
    ].filter((k) => k in s);
    if (
      tags.length !== 1 ||
      ("by_vertex" in s &&
        method !== "finite_horizon" &&
        !table(s.by_vertex, outcomes))
    )
      return false;
    switch (method) {
      case "exact":
        return i === 0
          ? s.stage === "system" &&
              Number.isInteger(s.unknowns) &&
              record(s.probabilities) &&
              Object.values(s.probabilities).every(Number.isFinite)
          : i === 1 && s.stage === "solution" && "by_vertex" in s;
      case "relaxation":
        return (
          s.iteration === i &&
          numbers(s, [
            "max_abs_error",
            "max_delta",
            "max_outcome_error",
            "max_delta_q",
            "limit",
            "tolerance",
          ]) &&
          (full
            ? table(s.probabilities) &&
              table(s.red) &&
              table(s.other) &&
              (i !== 0 || route(s.order))
            : !("red" in s))
        );
      case "finite_horizon":
        return (
          s.step === i &&
          Number.isFinite(s.max_horizon_gap) &&
          (full
            ? table(s.outcomes_by_vertex, finite)
            : !("outcomes_by_vertex" in s) && numbers(s, finite))
        );
      case "monte_carlo":
        return (
          numbers(s, [...finite, "trials", "abs_error"]) &&
          numbers(s.counts, finite) &&
          (!("demos" in s) ||
            (Array.isArray(s.demos) &&
              s.demos.every(
                (d: unknown) =>
                  record(d) &&
                  numbers(d, ["steps", "trial"]) &&
                  typeof d.outcome === "string" &&
                  Array.isArray(d.route) &&
                  route(d.route) &&
                  d.route[0] === graph.start_id &&
                  Array.isArray(d.draws) &&
                  d.draws.every(Number.isFinite) &&
                  d.draws.length + 1 === d.route.length,
              )))
        );
      case "polya":
        return numbers(s, returns);
    }
  });
  if (!valid) return;
  const saved = run.selected_index;
  const index =
    typeof saved === "number" &&
    Number.isInteger(saved) &&
    saved >= 0 &&
    saved < h.length
      ? saved
      : null;
  const detail =
    run.history_mode === "full" ||
    run.history_mode === "summary" ||
    run.history_mode === "none"
      ? run.history_mode
      : !h.length
        ? "none"
        : full
          ? "full"
          : "summary";
  const history = h as Step[];
  const completed = {
    ...run,
    method,
    parameters: params,
    history,
  } as Completed & { history: Step[] };
  return { detail, output: { run: completed, history, index } };
}
