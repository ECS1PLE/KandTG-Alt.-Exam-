import * as ui from "./ui";
import React, { useState } from "react";

import type { Graph, Vertex } from "./types";

const colors = ["#d7e6ed", "#72c49a", "#f29987"];

function locations(vertices: Vertex[]) {
  const known = vertices.filter(
    (v): v is Vertex & { coordinates: number[] } => v.coordinates !== undefined,
  );
  const missing = vertices.filter((v) => !v.coordinates);
  const positions = new Map<string, [number, number]>();
  missing.forEach((v, i) => {
    const angle = (2 * Math.PI * i) / missing.length;
    positions.set(
      v.id,
      known.length
        ? [610, 25 + (i * 230) / Math.max(1, missing.length - 1)]
        : [320 + 220 * Math.cos(angle), 140 + 110 * Math.sin(angle)],
    );
  });
  if (!known.length) return positions;
  const magnitude = known.reduce(
    (m, v) => Math.max(m, ...v.coordinates.map(Math.abs)),
    1,
  );
  const coords = known.map((v) => {
    const [x, y = 0, z = 0] = v.coordinates.map((c) => c / magnitude);
    return [x - 0.45 * z, -y - 0.65 * z];
  });
  const xs = coords.map((p) => p[0]),
    ys = coords.map((p) => p[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  const w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  const scale = Math.min(w ? 570 / w : Infinity, h ? 220 / h : Infinity);
  known.forEach((v, i) => {
    const factor = Number.isFinite(scale) ? scale : 1;
    positions.set(v.id, [
      (320 + (coords[i][0] - x - w / 2) * factor) * (missing.length ? 0.9 : 1),
      140 + (coords[i][1] - y - h / 2) * factor,
    ]);
  });
  return positions;
}

function GraphDrawing({ graph, path }: { graph: Graph; path: string[] }) {
  const positions = React.useMemo(
    () => locations(graph.vertices),
    [graph.vertices],
  );
  return (
    <svg
      className={ui.diagram}
      viewBox="0 0 640 280"
      role="img"
      aria-label="Граф и выбранный маршрут"
    >
      <defs>
        <marker
          id="arrow"
          markerWidth="7"
          markerHeight="7"
          refX="6"
          refY="3"
          orient="auto"
        >
          <path d="M0,0 L6,3 L0,6" fill="#8095a1" />
        </marker>
      </defs>
      {graph.edges.map(({ source_id, target_id, weight }, i) => {
        const [x, y] = positions.get(source_id)!,
          [a, b] = positions.get(target_id)!;
        const length = Math.hypot(a - x, b - y) || 1,
          dx = (a - x) / length,
          dy = (b - y) / length;
        return (
          <line
            key={i}
            x1={x + 16 * dx - 3 * dy}
            y1={y + 16 * dy + 3 * dx}
            x2={a - 17 * dx - 3 * dy}
            y2={b - 17 * dy + 3 * dx}
            stroke="#8095a1"
            markerEnd="url(#arrow)"
          >
            <title>
              {source_id} → {target_id} · вес {weight}
            </title>
          </line>
        );
      })}
      {path.length > 0 && (
        <polyline
          points={path.map((id) => positions.get(id)!.join(",")).join(" ")}
          fill="none"
          stroke="#2267c2"
          strokeWidth="4"
        />
      )}
      {graph.vertices.map((v) => {
        const [x, y] = positions.get(v.id)!;
        return (
          <g key={v.id} transform={`translate(${x} ${y})`}>
            {graph.start_id === v.id && (
              <circle r="19" fill="none" stroke="#196396" strokeWidth="2" />
            )}
            <circle r="14" fill={colors[v.role]} />
            <text textAnchor="middle" dy="4">
              {v.id}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function GraphPanel({ graph }: { graph: Graph }) {
  const [input, setInput] = useState("[]");
  const [route, setRoute] = useState<string[]>([]);
  const [error, setError] = useState("");
  function select() {
    try {
      const ids: unknown = JSON.parse(input);
      const vertices = new Set(graph.vertices.map((v) => v.id));
      const edges = new Set(
        graph.edges.map((e) => JSON.stringify([e.source_id, e.target_id])),
      );
      if (!Array.isArray(ids) || !ids.every((id) => vertices.has(id)))
        throw new Error("Нужен массив имён вершин этого графа.");
      if (
        ids.some((id, i) => i && !edges.has(JSON.stringify([ids[i - 1], id])))
      )
        throw new Error("В маршруте есть отсутствующий направленный переход.");
      setRoute(ids);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  const cap = 300;
  const shown =
    route.length <= cap
      ? route
      : Array.from(
          { length: cap },
          (_, i) => route[Math.round((i * (route.length - 1)) / (cap - 1))],
        );
  const located = new Set(
    graph.vertices.filter((v) => v.coordinates).map((v) => v.id),
  );
  const drawable = route.every((id) => located.has(id));
  return (
    <>
      <GraphDrawing graph={graph} path={drawable ? shown : []} />
      <small className={ui.note}>
        Двойной контур — старт. Зелёная и красная вершины — цели.
      </small>
      <details className="mt-3">
        <summary className="cursor-pointer">Выбрать траекторию</summary>
        <label className={ui.label}>
          Последовательность имён вершин (JSON)
          <textarea
            className={ui.textarea}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </label>
        <button className={ui.button} onClick={select}>
          Показать маршрут
        </button>
        {error && (
          <p className="my-3" role="alert">
            {error}
          </p>
        )}
        {route.length > 0 && (
          <>
            <p className="my-3">
              Показано точек {shown.length} из {route.length}. Начало {route[0]}
              , конец {route.at(-1)}.
            </p>
            {!drawable && <p className="my-3">{shown.join(" → ")}</p>}
            <details className="mt-3">
              <summary className="cursor-pointer">Все шаги</summary>
              <pre className={ui.pre}>{JSON.stringify(route)}</pre>
            </details>
          </>
        )}
      </details>
    </>
  );
}
