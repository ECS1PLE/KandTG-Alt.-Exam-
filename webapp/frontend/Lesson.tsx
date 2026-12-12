import { useEffect, useState } from "react";
import type { Graph, Classes, ReachClass, Step } from "./types";
import { GraphDrawing } from "./Graph";
import * as ui from "./ui";

export type LessonGraph = {
  graph: Graph;
  classes: Classes;
  classNames: Record<ReachClass, string>;
};
const fmt = (x: number) => +x.toPrecision(6);

export function Playback({
  index,
  length,
  select,
}: {
  index: number;
  length: number;
  select: (i: number) => void;
}) {
  const [playing, setPlaying] = useState(false),
    [ms, setMs] = useState(600);
  useEffect(() => {
    if (!playing) return;
    if (index >= length - 1) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => select(index + 1), ms);
    return () => clearTimeout(timer);
  }, [index, length, ms, playing, select]);
  return (
    <div className={ui.controls + " my-3"}>
      <button
        className={ui.button}
        onClick={() => {
          setPlaying(false);
          select(0);
        }}
      >
        К началу
      </button>
      <label className={ui.label}>
        Кадр из {length}
        <input
          className={ui.field + " w-24"}
          type="number"
          min={1}
          max={length}
          value={index + 1}
          onChange={(e) =>
            select(Math.max(0, Math.min(length - 1, +e.target.value - 1)))
          }
        />
      </label>
      <button
        className={ui.button}
        onClick={() => {
          if (index === length - 1 && !playing) select(0);
          setPlaying(!playing);
        }}
      >
        {playing ? "Пауза" : "Воспроизвести"}
      </button>
      <select
        aria-label="Скорость"
        className={ui.field}
        value={ms}
        onChange={(e) => setMs(+e.target.value)}
      >
        {[1200, 600, 300, 150].map((t) => (
          <option key={t} value={t}>
            {600 / t}×
          </option>
        ))}
      </select>
    </div>
  );
}

export function Lesson({
  graph,
  classes,
  classNames,
  history,
  index,
}: LessonGraph & { history: Step[]; index: number }) {
  const [at, setAt] = useState(0);
  const cur = history[index],
    prev = history[index - 1],
    first = history[0];
  const route = "abs_error" in cur ? cur.route : undefined;
  const relaxation = "iteration" in cur;
  const order =
    "iteration" in first
      ? (first.order ?? [])
      : graph.vertices
          .filter((v) => !v.role && classes[v.id] !== "black")
          .map((v) => v.id);
  const id = route?.[at] ?? order[at];
  if (
    !id ||
    (!route &&
      (!prev ||
        !(relaxation ? cur.red : "step" in cur && cur.outcomes_by_vertex)))
  )
    return null;
  const outgoing =
    route && at === route.length - 1 && !("truncated" in cur && cur.truncated)
      ? []
      : graph.edges.filter((e) => e.source_id === id);
  const scale = outgoing.reduce((m, e) => Math.max(m, e.weight), 0);
  const sum = outgoing.reduce((m, e) => m + e.weight / scale, 0);
  const links = outgoing.map((e) => ({
    to: e.target_id,
    p: e.weight / scale / sum,
  }));
  const updated = new Set(relaxation ? order.slice(0, at) : []);
  function value(step: Step, v: string, k: "P" | "Q") {
    if ("iteration" in step)
      return (k === "P" ? step.probabilities : step.red!)[v];
    return "step" in step ? step.outcomes_by_vertex[v][k] : 0;
  }
  return (
    <div className="my-3 rounded-lg bg-[#f1f5f4] p-3">
      {route ? (
        <>
          <h3>
            Испытание 1 · шаг {at} · {route[at - 1] ?? "старт"} → {id}{" "}
            {route[at + 1] && " → " + route[at + 1]}
          </h3>
          {"truncated" in cur && cur.truncated && (
            <p>Показаны первые 500 шагов.</p>
          )}
          <Playback index={at} length={route.length} select={setAt} />
        </>
      ) : (
        <>
          <label>
            Обновление вершины{" "}
            <select
              className={ui.field}
              value={at}
              onChange={(e) => setAt(+e.target.value)}
            >
              {order.map((v, i) => (
                <option key={v} value={i}>
                  {i + 1}. {v}
                </option>
              ))}
            </select>
          </label>
          <p>Порядок обхода · {order.join(" → ")}</p>
          <Playback index={at} length={order.length} select={setAt} />
          <p>
            {relaxation
              ? "Гаусс — Зейдель. Уже пройденные вершины берутся из текущей итерации."
              : "Для всех соседей берутся значения с предыдущего шага."}
          </p>
        </>
      )}
      {graph.vertices.length <= 500 && graph.edges.length <= 2000 && (
        <GraphDrawing
          graph={graph}
          classes={classes}
          classNames={classNames}
          path={route?.slice(0, at + 1) ?? []}
          focus={id}
          angle={32}
          layers={false}
          coordinateLabels={false}
        />
      )}
      <p>
        Вершина {id} · {classNames[classes[id]]} ·{" "}
        {links.map((l) => l.to + " (" + fmt(l.p) + ")").join(", ")}
      </p>
      {!route &&
        (["P", "Q"] as const).map((k) => {
          const before = value(prev, id, k),
            after = value(cur, id, k);
          return (
            <p key={k}>
              {k}({id}) ={" "}
              {links
                .map(
                  (l) =>
                    fmt(l.p) +
                    " × " +
                    fmt(value(updated.has(l.to) ? cur : prev, l.to, k)),
                )
                .join(" + ")}{" "}
              ≈ {fmt(after)} · ранее {fmt(before)} · |Δ| ={" "}
              {fmt(Math.abs(after - before))}
            </p>
          );
        })}
    </div>
  );
}
