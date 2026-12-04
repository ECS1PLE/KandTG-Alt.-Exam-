import * as ui from "./ui";
import React, { useState } from "react";

import type { Classes, Graph, ReachClass, Vertex } from "./types";

const colors = { green_only: "#b7e5bc", red_only: "#ffc4bc", black: "#263334", fork: "#f4ce70" };
type GraphProps = { graph: Graph; classes: Classes; classNames: Record<ReachClass, string> };

function locations(vertices: Vertex[], angle: number) {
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
    if (v.coordinates.length < 3) return [x, -y];
    const a = angle * Math.PI / 180;
    return [x * Math.cos(a) - y * Math.sin(a), (x * Math.sin(a) + y * Math.cos(a)) * 0.45 - z];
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

function layerLayout(vertices: Vertex[]) {
  const axis = (i: number) => [...new Set(vertices.map((v) => v.coordinates![i]))].sort((a, b) => a - b);
  const xs = axis(0), ys = axis(1), zs = axis(2);
  const ranks = [xs, ys, zs].map((values) => new Map(values.map((v, i) => [v, i])));
  const panelWidth = Math.max(270, xs.length * 82);
  const height = Math.max(240, ys.length * 75);
  const positions = new Map<string, [number, number]>();
  for (const v of vertices) {
    const [x, y, z] = v.coordinates!.map((n, i) => ranks[i].get(n)!);
    positions.set(v.id, [z * panelWidth + (x + 0.5) * panelWidth / xs.length,
      32 + (ys.length - y - 0.5) * height / ys.length]);
  }
  return { positions, zs, panelWidth, width: panelWidth * zs.length, height: height + 40 };
}

function GraphDrawing({ graph, classes, classNames, path, current, layers, coordinateLabels, angle }: GraphProps & {
  path: string[]; current?: string; layers: boolean; coordinateLabels: boolean; angle: number;
}) {
  const layout = React.useMemo(() => layers ? layerLayout(graph.vertices) : null, [graph.vertices, layers]);
  const positions = React.useMemo(() => layout?.positions ?? locations(graph.vertices, angle),
    [graph.vertices, layout, angle]);
  return (
    <svg
      id={current === undefined ? undefined : "polya-trajectory"}
      className={ui.diagram}
      viewBox={layout ? `0 0 ${layout.width} ${layout.height}` : "0 0 640 280"}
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
      {layout?.zs.map((z, i) => (
        <g key={z}>
          <rect x={layout.panelWidth * i + 2} y="2" width={layout.panelWidth - 4} height={layout.height - 4}
            rx="8" fill={i % 2 ? "#eef3f1" : "#f8faf9"} stroke="#d7e1dc" />
          <text x={layout.panelWidth * (i + 0.5)} y="23" textAnchor="middle" fontWeight="bold">z = {z}</text>
        </g>
      ))}
      {graph.edges.map(({ source_id, target_id, weight }, i) => {
        const [x, y] = positions.get(source_id)!,
          [a, b] = positions.get(target_id)!;
        const length = Math.hypot(a - x, b - y) || 1,
          dx = (a - x) / length,
          dy = (b - y) / length;
        const cross = layout && Math.floor(x / layout.panelWidth) !== Math.floor(a / layout.panelWidth);
        const x1 = x + 16 * dx - 3 * dy, y1 = y + 16 * dy + 3 * dx;
        const x2 = a - 17 * dx - 3 * dy, y2 = b - 17 * dy + 3 * dx;
        const bend = 22 + 24 * (x % (layout?.panelWidth ?? 640)) / (layout?.panelWidth ?? 640);
        const d = cross ? `M${x1} ${y1} Q${(x+a)/2} ${(y+b)/2 - bend * Math.sign(a-x)} ${x2} ${y2}`
          : `M${x1} ${y1} L${x2} ${y2}`;
        return (
          <path
            key={i} d={d} fill="none"
            stroke={cross ? "#755e98" : "#8095a1"}
            strokeDasharray={cross ? "4 3" : undefined}
            markerEnd="url(#arrow)"
          >
            <title>
              {source_id} → {target_id} · вес {weight}
            </title>
          </path>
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
            <title>{v.id} · {v.role === 0 ? classNames[classes[v.id]] : v.role === 1 ? "зелёная цель" : "красная цель"}</title>
            {current === v.id && <circle r="23" fill="none" stroke="#2267c2" strokeWidth="3" />}
            {graph.start_id === v.id && (
              <circle r="19" fill="none" stroke="#196396" strokeWidth="2" />
            )}
            <circle r="14" fill={v.role === 0 ? colors[classes[v.id]] : v.role === 1 ? "#16804c" : "#ac392e"}
              stroke={v.role === 0 ? "#596862" : "white"} />
            <text textAnchor="middle" dy={coordinateLabels ? -17 : 4}
              fill={coordinateLabels || (v.role === 0 && classes[v.id] !== "black") ? "#182e29" : "white"}
              style={coordinateLabels ? { paintOrder: "stroke", stroke: "white", strokeWidth: 3 } : undefined}>
              {coordinateLabels && v.coordinates ? "(" + v.coordinates.join(",") + ")" : v.id}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function routeSample(route: string[], length = route.length) {
  const cap = 300;
  return length <= cap ? route.slice(0, length) : Array.from(
    { length: cap },
    (_, i) => route[Math.round(i * (length - 1) / (cap - 1))],
  );
}

function RouteDetails({ route, shown, showSequence }: {
  route: string[]; shown: string[]; showSequence: boolean;
}) {
  const allSteps = React.useMemo(() => JSON.stringify(route), [route]);
  return (
    <>
      <p className="my-3">
        Показано точек {shown.length} из {route.length}. Начало {route[0]}, конец {route.at(-1)}.
      </p>
      {showSequence && <p className="my-3 [overflow-wrap:anywhere]">{shown.join(" → ")}</p>}
      <details className="mt-3">
        <summary className="cursor-pointer">Все шаги</summary>
        <pre className={ui.pre}>{allSteps}</pre>
      </details>
    </>
  );
}

export function GraphPanel({ graph, classes, classNames, trajectory }: GraphProps & { trajectory?: unknown }) {
  const is3d = graph.dimension === 3 && graph.vertices.length > 0 && graph.vertices.every((v) => v.coordinates);
  const [layers, setLayers] = useState(false);
  const [coordinateLabels, setCoordinateLabels] = useState(is3d);
  const [angle, setAngle] = useState(32);
  const [input, setInput] = useState("[]");
  const [route, setRoute] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [selection, setSelection] = useState<{ route: string[]; step: number }>();
  const vertices = React.useMemo(() => new Set(graph.vertices.map((v) => v.id)), [graph.vertices]);
  const automatic = React.useMemo(() =>
    Array.isArray(trajectory) && trajectory.length > 0 && trajectory.every((id) => vertices.has(id))
      ? trajectory as string[] : undefined, [trajectory, vertices]);
  function select() {
    try {
      const ids: unknown = JSON.parse(input);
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
  const activeRoute = automatic ?? route;
  const lastStep = activeRoute.length - 1;
  const step = selection && selection.route === automatic ? selection.step : lastStep;
  const shown = routeSample(activeRoute, step + 1);
  const located = React.useMemo(() => new Set(graph.vertices.filter((v) => v.coordinates).map((v) => v.id)), [graph.vertices]);
  const drawable = React.useMemo(() => activeRoute.every((id) => located.has(id)), [activeRoute, located]);
  return (
    <>
      {is3d && (
        <div className={ui.controls + " mt-3"}>
          <label className={ui.label}>Вид решётки
            <select className={ui.field} value={layers ? "layers" : "projection"} onChange={(e) => setLayers(e.target.value === "layers")}>
              <option value="projection">3D-проекция</option><option value="layers">Слои по z</option>
            </select>
          </label>
          {!layers && <label className={ui.label}>Поворот
            <input type="range" min="0" max="360" value={angle} onChange={(e) => setAngle(Number(e.target.value))} />
          </label>}
          <label><input type="checkbox" checked={coordinateLabels} onChange={(e) => setCoordinateLabels(e.target.checked)} /> Координаты вершин</label>
        </div>
      )}
      <GraphDrawing graph={graph} classes={classes} classNames={classNames} path={automatic || drawable ? shown : []}
        current={automatic?.[step]}
        layers={layers} coordinateLabels={coordinateLabels} angle={angle} />
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {Object.entries(classNames).map(([key, name]) => <li key={key} className="flex items-center gap-1">
          <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: colors[key as ReachClass] }} />{name}
        </li>)}
      </ul>
      <small className={ui.note}>
        Двойной контур — старт. Насыщенные зелёный и красный — цели.
        {layers && " Пунктиром показаны связи между слоями."}
      </small>
      {automatic ? (
        <section className="mt-3" aria-label="Траектория Пойа">
          <h3 className={ui.subheading}>Траектория Пойа</h3>
          <p className="my-3">Первое испытание · шаг {step} из {lastStep} · вершина {automatic[step]}</p>
          {lastStep > 0 && (
            <label className={ui.label}>
              Шаг траектории
              <input type="range" min="0" max={lastStep} value={step}
                onChange={(e) => setSelection({ route: automatic, step: Number(e.target.value) })} />
            </label>
          )}
          <RouteDetails route={automatic} shown={shown} showSequence={!drawable} />
        </section>
      ) : <details className="mt-3">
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
          <RouteDetails route={route} shown={shown} showSequence={!drawable} />
        )}
      </details>}
    </>
  );
}
