import { Placement, Viewport, Zoom, type Point } from "./Viewport";
import { Context, type Menu } from "./Context";
import { json } from "./api";
import * as ui from "./ui";
import React, { useState } from "react";

import type { Classes, Graph, ReachClass, Vertex } from "./types";

const colors = {
  green_only: "#b7e5bc",
  red_only: "#ffc4bc",
  black: "#263334",
  fork: "#f4ce70",
};
type GraphProps = {
  badges?: Record<
    string,
    { label: string; info: string; mark: string; pending: boolean }
  >;
  menu?: (m: Menu) => void;
  inspect?: (id: string) => void;
  weights?: boolean;
  zoom?: number;
  manual?: boolean;
  localPoints?: Map<string, Point>;
  saveLocal?: (points: Map<string, Point>) => void;
  focus?: string;
  pick?: (id?: string) => void;
  gap?: number;
  graph: Graph;
  classes: Classes;
  classNames: Record<ReachClass, string>;
};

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
  if (!known.length)
    return { positions, inverse: (a: number, b: number) => [a - 320, 140 - b] };
  const magnitude = known.reduce(
    (m, v) => Math.max(m, ...v.coordinates.map(Math.abs)),
    1,
  );
  const coords = known.map((v) => {
    const [x, y = 0, z = 0] = v.coordinates.map((c) => c / magnitude);
    if (v.coordinates.length < 3) return [x, -y];
    const a = (angle * Math.PI) / 180;
    return [
      x * Math.cos(a) - y * Math.sin(a),
      (x * Math.sin(a) + y * Math.cos(a)) * 0.45 - z,
    ];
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
  const factor = Number.isFinite(scale) ? scale : 1;
  return {
    positions,
    inverse: (a: number, b: number) => [
      ((a / (missing.length ? 0.9 : 1) - 320) / factor + x + w / 2) * magnitude,
      -((b - 140) / factor + y + h / 2) * magnitude,
    ],
  };
}

function layerLayout(vertices: Vertex[], gap = 0) {
  const axis = (i: number) =>
    [...new Set(vertices.map((v) => v.coordinates![i]))].sort((a, b) => a - b);
  const xs = axis(0),
    ys = axis(1),
    zs = axis(2);
  const ranks = [xs, ys, zs].map(
    (values) => new Map(values.map((v, i) => [v, i])),
  );
  const panelWidth = Math.max(270, xs.length * 82) + gap;
  const height = Math.max(240, ys.length * 75);
  const positions = new Map<string, [number, number]>();
  for (const v of vertices) {
    const [x, y, z] = v.coordinates!.map((n, i) => ranks[i].get(n)!);
    positions.set(v.id, [
      z * panelWidth + ((x + 0.5) * panelWidth) / xs.length,
      32 + ((ys.length - y - 0.5) * height) / ys.length,
    ]);
  }
  return {
    positions,
    zs,
    panelWidth,
    width: panelWidth * zs.length,
    height: height + 40,
  };
}

export function GraphDrawing({
  badges,
  menu,
  inspect,
  weights,
  zoom = 1,
  manual,
  localPoints,
  saveLocal,
  focus,
  pick,
  gap,
  graph,
  classes,
  classNames,
  path,
  current,
  layers,
  coordinateLabels,
  angle,
}: GraphProps & {
  path: string[];
  current?: string;
  layers: boolean;
  coordinateLabels: boolean;
  angle: number;
}) {
  const layout = React.useMemo(
    () => (layers ? layerLayout(graph.vertices, gap) : null),
    [graph.vertices, layers, gap],
  );
  const flat = React.useMemo(
    () => (layout ? null : locations(graph.vertices, angle)),
    [graph.vertices, layout, angle],
  );
  const arrow = React.useId().replaceAll(":", "");
  const width = layout?.width ?? 640,
    height = layout?.height ?? 280;
  const placement = React.useContext(Placement);
  const points = localPoints ?? placement.points;
  const [preview, setPreview] = useState<{ id: string; point: Point }>();
  const drag = React.useRef<{
    pointer: number;
    id: string;
    x: number;
    y: number;
    origin: Point;
    point?: Point;
    inverse: DOMMatrix;
  } | null>(null);
  const moved = React.useRef(false);
  const positions = new Map(layout?.positions ?? flat!.positions);
  for (const [id, point] of points) {
    if (positions.has(id)) positions.set(id, point);
  }
  if (preview) positions.set(preview.id, preview.point);
  function finish(e: React.PointerEvent<SVGSVGElement>, commit: boolean) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    setPreview(undefined);
    if (commit && d.point && menu) {
      (saveLocal ?? placement.save)(new Map(points).set(d.id, d.point));
    }
  }
  return (
    <Viewport zoom={zoom} ratio={(height + 40) / (width + 40)}>
      <svg
        onPointerDownCapture={() => {
          moved.current = false;
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || d.pointer !== e.pointerId) return;
          const dx = e.clientX - d.x,
            dy = e.clientY - d.y;
          if (!d.point && Math.hypot(dx, dy) < 4) return;
          moved.current = true;
          const delta = new DOMPoint(dx, dy, 0, 0).matrixTransform(d.inverse);
          const start = layout
            ? Math.floor(d.origin[0] / layout.panelWidth) * layout.panelWidth
            : 0;
          const stop = start + (layout?.panelWidth ?? width);
          d.point = [
            Math.max(start + 18, Math.min(stop - 18, d.origin[0] + delta.x)),
            Math.max(
              layout ? 48 : 16,
              Math.min(height - 16, d.origin[1] + delta.y),
            ),
          ];
          setPreview({ id: d.id, point: d.point });
        }}
        onPointerUp={(e) => finish(e, true)}
        onLostPointerCapture={(e) => finish(e, false)}
        onPointerCancel={(e) => finish(e, false)}
        onClickCapture={(e) => {
          if (moved.current) e.stopPropagation();
        }}
        onDoubleClick={(e) => {
          if (
            !menu ||
            (e.target as Element).closest("[data-vertex],[data-edge]")
          )
            return;
          const matrix = e.currentTarget.getScreenCTM();
          if (!matrix) return;
          const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
            matrix.inverse(),
          );
          const point =
            manual || !flat || graph.dimension === 3
              ? []
              : flat
                  .inverse(p.x, p.y)
                  .slice(0, graph.dimension)
                  .map((n) => +n.toPrecision(8));
          menu({ point });
        }}
        onClick={() => pick?.()}
        id={current === undefined || badges ? undefined : "poya-trajectory"}
        className="block h-full w-full select-none text-[14px] font-medium"
        viewBox={[-20, -12, width + 40, height + 40].join(" ")}
        role="img"
        aria-label="Граф и выбранный маршрут"
      >
        <defs>
          <marker
            id={arrow}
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
            <rect
              x={layout.panelWidth * i + 2}
              y="2"
              width={layout.panelWidth - 4}
              height={layout.height - 4}
              rx="8"
              fill={i % 2 ? "#eef3f1" : "#f8faf9"}
              stroke="#d7e1dc"
            />
            <text
              x={layout.panelWidth * (i + 0.5)}
              y="23"
              textAnchor="middle"
              fontWeight="bold"
            >
              z = {z}
            </text>
          </g>
        ))}
        {graph.edges.map(({ source_id, target_id, weight }, i) => {
          const [x, y] = positions.get(source_id)!,
            [a, b] = positions.get(target_id)!;
          const length = Math.hypot(a - x, b - y) || 1,
            dx = (a - x) / length,
            dy = (b - y) / length;
          const cross =
            layout &&
            Math.floor(x / layout.panelWidth) !==
              Math.floor(a / layout.panelWidth);
          const x1 = x + 16 * dx - 3 * dy,
            y1 = y + 16 * dy + 3 * dx;
          const x2 = a - 17 * dx - 3 * dy,
            y2 = b - 17 * dy + 3 * dx;
          const bend =
            22 +
            (24 * (x % (layout?.panelWidth ?? 640))) /
              (layout?.panelWidth ?? 640);
          const d = cross
            ? `M${x1} ${y1} Q${(x + a) / 2} ${(y + b) / 2 - bend * Math.sign(a - x)} ${x2} ${y2}`
            : `M${x1} ${y1} L${x2} ${y2}`;
          return (
            <g
              key={i}
              data-edge={i}
              onContextMenu={(e) => {
                if (menu) {
                  e.preventDefault();
                  menu({ edge: i });
                }
              }}
            >
              {menu && (
                <path d={d} fill="none" stroke="transparent" strokeWidth="10" />
              )}
              <path
                d={d}
                fill="none"
                strokeWidth={focus === source_id ? 3 : 1}
                stroke={
                  focus === source_id
                    ? "#cc5522"
                    : cross
                      ? "#755e98"
                      : "#8095a1"
                }
                strokeDasharray={cross ? "4 3" : undefined}
                markerEnd={"url(#" + arrow + ")"}
              >
                <title>
                  {source_id} → {target_id} · вес {weight}
                </title>
              </path>
              {weights && (
                <text
                  x={(a + x) / 2 - 10 * dy}
                  y={(b + y) / 2 + 10 * dx}
                  textAnchor="middle"
                  style={{
                    paintOrder: "stroke",
                    stroke: "white",
                    strokeWidth: 3,
                  }}
                >
                  {weight}
                </text>
              )}
            </g>
          );
        })}
        {path.length > 0 && (
          <polyline
            pointerEvents="none"
            points={path.map((id) => positions.get(id)!.join(",")).join(" ")}
            fill="none"
            stroke="#2267c2"
            strokeWidth="4"
          />
        )}
        {graph.vertices.map((v) => {
          const [x, y] = positions.get(v.id)!;
          const badge = badges?.[v.id];
          return (
            <g
              key={v.id}
              data-vertex={v.id}
              className={
                menu
                  ? "touch-none cursor-grab active:cursor-grabbing"
                  : inspect
                    ? "cursor-pointer"
                    : ""
              }
              onPointerDown={(e) => {
                if (
                  !menu ||
                  e.button !== 0 ||
                  !e.isPrimary ||
                  e.shiftKey ||
                  drag.current
                )
                  return;
                const matrix = e.currentTarget.ownerSVGElement?.getScreenCTM();
                if (!matrix) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = {
                  pointer: e.pointerId,
                  id: v.id,
                  x: e.clientX,
                  y: e.clientY,
                  origin: [x, y],
                  inverse: matrix.inverse(),
                };
              }}
              opacity={badge?.pending ? 0.55 : 1}
              onContextMenu={(e) => {
                if (menu) {
                  e.preventDefault();
                  menu({ vertex: v.id });
                }
              }}
              onClick={(e) => {
                e.stopPropagation();
                inspect?.(v.id);
                pick?.(e.shiftKey ? v.id : undefined);
              }}
              transform={`translate(${x} ${y})`}
            >
              <title>
                {badge?.info} {v.id} ·{" "}
                {v.role === 0
                  ? classNames[classes[v.id]]
                  : v.role === 1
                    ? "зелёная цель"
                    : "красная цель"}
              </title>
              {badge?.mark && (
                <>
                  <circle
                    r="17"
                    stroke={badge.mark.includes("↑") ? "#126b89" : "#ba591a"}
                    strokeDasharray="3 2"
                    fill="none"
                  />
                  <text x="16" y="-14" fontWeight="bold">
                    {badge.mark}
                  </text>
                </>
              )}
              {badge?.label && (
                <text
                  y="37"
                  textAnchor="middle"
                  fontSize="14"
                  fontWeight="bold"
                  style={{
                    paintOrder: "stroke",
                    stroke: "white",
                    strokeWidth: 4,
                  }}
                >
                  {badge.label}
                </text>
              )}
              {(current === v.id || focus === v.id) && (
                <circle r="23" fill="none" stroke="#2267c2" strokeWidth="3" />
              )}
              {graph.start_id === v.id && (
                <circle r="19" fill="none" stroke="#196396" strokeWidth="2" />
              )}
              <circle
                r="14"
                fill={
                  v.role === 0
                    ? colors[classes[v.id]]
                    : v.role === 1
                      ? "#16804c"
                      : "#ac392e"
                }
                stroke={v.role === 0 ? "#596862" : "white"}
              />
              <text
                textAnchor="middle"
                dy={coordinateLabels ? -17 : 4}
                fill={
                  coordinateLabels ||
                  (v.role === 0 && classes[v.id] !== "black")
                    ? "#182e29"
                    : "white"
                }
                style={
                  coordinateLabels
                    ? { paintOrder: "stroke", stroke: "white", strokeWidth: 3 }
                    : undefined
                }
              >
                {coordinateLabels && v.coordinates
                  ? "(" + v.coordinates.join(",") + ")"
                  : v.id}
              </text>
            </g>
          );
        })}
      </svg>
    </Viewport>
  );
}

function routeSample(route: string[], length = route.length) {
  const cap = 300;
  return length <= cap
    ? route.slice(0, length)
    : Array.from(
        { length: cap },
        (_, i) => route[Math.round((i * (length - 1)) / (cap - 1))],
      );
}

function RouteDetails({
  route,
  shown,
  showSequence,
}: {
  route: string[];
  shown: string[];
  showSequence: boolean;
}) {
  const allSteps = React.useMemo(() => JSON.stringify(route), [route]);
  return (
    <>
      <p className="my-3">
        Показано точек {shown.length} из {route.length}. Начало {route[0]},
        конец {route.at(-1)}.
      </p>
      {showSequence && (
        <p className="my-3 [overflow-wrap:anywhere]">{shown.join(" → ")}</p>
      )}
      <details className="mt-3">
        <summary className="cursor-pointer">Все шаги</summary>
        <pre className={ui.pre}>{allSteps}</pre>
      </details>
    </>
  );
}

export function GraphPanel({
  graph,
  classes,
  classNames,
  trajectory,
  change,
}: GraphProps & { trajectory?: unknown; change?: (g: Graph) => void }) {
  const is3d =
    graph.dimension === 3 &&
    graph.vertices.length > 0 &&
    graph.vertices.every((v) => v.coordinates);
  const [mode, setMode] = useState("auto");
  const [angle, setAngle] = useState(32);
  const placement = React.useContext(Placement);
  const [localPoints, setLocalPoints] = useState(new Map<string, Point>());
  const [gap, setGap] = useState(0);
  const [menu, setMenu] = useState<Menu>();
  const [zoom, setZoom] = useState(1);
  const [adjacent, setAdjacent] = useState(false);
  const [weights, setWeights] = useState(false);
  const initialLayer =
    is3d && (graph.vertices.length > 500 || graph.edges.length > 2000)
      ? String(graph.vertices[0]?.coordinates?.[2])
      : "";
  const [layer, setLayer] = useState(initialLayer);
  const [custom, setCustom] = useState<Record<string, number[]>>();
  const [source, setSource] = useState<string>();
  const [target, setTarget] = useState<string>();
  const [weight, setWeight] = useState("1");
  const [both, setBoth] = useState(false);
  const layers = mode === "layers" || (mode === "auto" && is3d);
  React.useEffect(() => {
    setLocalPoints(new Map());
  }, [mode, angle, gap, layer, adjacent, custom]);
  function cancel() {
    setSource(undefined);
    setTarget(undefined);
    setBoth(false);
  }
  React.useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenu(undefined);
        cancel();
      }
    }
    function blur() {
      if (!target) cancel();
    }
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", blur);
    };
  }, [target]);
  React.useEffect(() => {
    if (!change) {
      cancel();
      setMenu(undefined);
    }
  }, [!!change]);
  React.useEffect(() => {
    setCustom(undefined);
    setError("");
    cancel();
    setLayer(initialLayer);
    if (["auto", "projection", "layers"].includes(mode)) return;
    const c = new AbortController();
    json<Record<string, number[]>>(
      "/api/layout/",
      { document: { schema_version: 1, graph }, mode },
      c.signal,
    )
      .then((p) => {
        if (!c.signal.aborted) setCustom(p);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(String(e));
      });
    return () => c.abort();
  }, [mode, graph]);
  const view = React.useMemo(() => {
    if (custom)
      return {
        ...graph,
        vertices: graph.vertices.map((v) => ({
          ...v,
          coordinates: custom[v.id],
        })),
      };
    if (!layers || !layer) return graph;
    const zs = [...new Set(graph.vertices.map((v) => v.coordinates![2]))].sort(
      (a, b) => a - b,
    );
    const center = zs.indexOf(Number(layer));
    const visible = new Set(
      zs.slice(
        Math.max(0, center - (adjacent ? 1 : 0)),
        center + (adjacent ? 2 : 1),
      ),
    );
    const vertices = graph.vertices.filter((v) =>
      visible.has(v.coordinates![2]),
    );
    const ids = new Set(vertices.map((v) => v.id));
    return {
      ...graph,
      vertices,
      edges: graph.edges.filter(
        (e) => ids.has(e.source_id) && ids.has(e.target_id),
      ),
    };
  }, [graph, custom, layer, layers, adjacent]);
  function pick(id?: string) {
    if (!id || id === source) {
      cancel();
      return;
    }
    if (!source) {
      setSource(id);
      return;
    }
    setTarget(id);
    setWeight(
      String(
        graph.edges.find((e) => e.source_id === source && e.target_id === id)
          ?.weight ?? 1,
      ),
    );
  }
  function commit() {
    if (!source || !target || !change) return;
    const edges = graph.edges.slice();
    function upsert(source_id: string, target_id: string) {
      const i = edges.findIndex(
        (e) => e.source_id === source_id && e.target_id === target_id,
      );
      edges[i < 0 ? edges.length : i] = {
        source_id,
        target_id,
        weight: Number(weight),
      };
    }
    upsert(source, target);
    if (both) upsert(target, source);
    change({ ...graph, revision: graph.revision + 1, edges });
    cancel();
  }
  const [coordinateLabels, setCoordinateLabels] = useState(is3d);
  const [input, setInput] = useState("[]");
  const [route, setRoute] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [selection, setSelection] = useState<{
    route: string[];
    step: number;
  }>();
  const vertices = React.useMemo(
    () => new Set(graph.vertices.map((v) => v.id)),
    [graph.vertices],
  );
  const automatic = React.useMemo(
    () =>
      Array.isArray(trajectory) &&
      trajectory.length > 0 &&
      trajectory.every((id) => vertices.has(id))
        ? (trajectory as string[])
        : undefined,
    [trajectory, vertices],
  );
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
  const step =
    selection && selection.route === automatic ? selection.step : lastStep;
  const shown = routeSample(activeRoute, step + 1);
  const located = React.useMemo(
    () => new Set(graph.vertices.filter((v) => v.coordinates).map((v) => v.id)),
    [graph.vertices],
  );
  const drawable = React.useMemo(
    () => activeRoute.every((id) => located.has(id)),
    [activeRoute, located],
  );
  return (
    <>
      <div className="my-3 flex flex-wrap items-center gap-4">
        <label className={ui.label}>
          Вид графа
          <select
            aria-label="Вид графа"
            className={ui.field}
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="auto">Автоматический</option>
            <option disabled={!!initialLayer} value="projection">
              Исходные координаты
            </option>
            {is3d && <option value="layers">Слои по z</option>}
            {is3d && (
              <option disabled={!!initialLayer} value="iso">
                Изометрический со смещением
              </option>
            )}
            <option disabled={graph.vertices.length > 200} value="spring">
              Силовой
            </option>
            <option disabled={graph.vertices.length > 200} value="kamada">
              Kamada–Kawai
            </option>
            <option disabled={graph.vertices.length > 200} value="planar">
              Планарный
            </option>
          </select>
        </label>
        {layers && (
          <>
            <label className={ui.label}>
              Интервал
              <input
                type="range"
                max="200"
                value={gap}
                onChange={(e) => setGap(+e.target.value)}
              />
            </label>
            <label className={ui.label}>
              Слой
              <select
                className={ui.field}
                aria-label="Слой"
                value={layer}
                onChange={(e) => {
                  cancel();
                  setLayer(e.target.value);
                }}
              >
                <option disabled={!!initialLayer} value="">
                  Все
                </option>
                {[...new Set(graph.vertices.map((v) => v.coordinates![2]))].map(
                  (z) => (
                    <option key={z} value={z}>
                      z = {z}
                    </option>
                  ),
                )}
              </select>
            </label>
          </>
        )}
        {is3d && mode === "projection" && (
          <label>
            Поворот
            <input
              type="range"
              max="360"
              value={angle}
              onChange={(e) => setAngle(+e.target.value)}
            />
          </label>
        )}
        {is3d && (
          <label>
            <input
              type="checkbox"
              checked={coordinateLabels}
              onChange={(e) => setCoordinateLabels(e.target.checked)}
            />{" "}
            Координаты вершин
          </label>
        )}
        <Zoom value={zoom} set={setZoom} />
        <label>
          <input
            type="checkbox"
            checked={weights}
            onChange={(e) => setWeights(e.target.checked)}
          />{" "}
          Веса
        </label>
        {layers && layer && (
          <label>
            <input
              type="checkbox"
              checked={adjacent}
              onChange={(e) => setAdjacent(e.target.checked)}
            />{" "}
            Соседние слои
          </label>
        )}
        <button
          className={ui.button}
          onClick={() => {
            setLocalPoints(new Map());
            if (!is3d && !custom && placement.points.size && change)
              placement.save(new Map());
            setMode("auto");
            setLayer(initialLayer);
            setAngle(32);
            setZoom(1);
            setAdjacent(false);
            setGap(0);
          }}
        >
          Сбросить вид
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {menu && change && (
        <Context
          graph={graph}
          menu={menu}
          close={() => setMenu(undefined)}
          start={(id) => {
            setSource(id);
            setMenu(undefined);
          }}
          apply={(g) => {
            change(g);
            setMenu(undefined);
          }}
        />
      )}
      {view.vertices.length > 500 || view.edges.length > 2000 ? (
        <p>Для этого вида слишком много элементов. Выберите один слой.</p>
      ) : (
        <GraphDrawing
          zoom={zoom}
          localPoints={is3d || custom ? localPoints : undefined}
          saveLocal={is3d || custom ? setLocalPoints : undefined}
          weights={weights}
          manual={!!custom}
          menu={
            change
              ? (m) => {
                  cancel();
                  setMenu(
                    m.edge === undefined
                      ? m
                      : { edge: graph.edges.indexOf(view.edges[m.edge]) },
                  );
                }
              : undefined
          }
          graph={view}
          classes={classes}
          classNames={classNames}
          path={!layer && (automatic || drawable) ? shown : []}
          current={automatic?.[step]}
          focus={source}
          pick={change ? pick : undefined}
          gap={gap}
          layers={layers}
          coordinateLabels={!custom && coordinateLabels}
          angle={angle}
        />
      )}
      {change && (
        <small className={ui.note}>
          Тяните за вершину для перемещения, за фон для прокрутки при
          увеличении.{" "}
          {is3d || custom
            ? "Для этого вида позиции временные."
            : "Расположение сохраняется в JSON."}{" "}
          Двойной клик по фону добавляет вершину, правая кнопка открывает меню.
          Shift + клик по двум вершинам создаёт или меняет переход. Esc отменяет
          выбор. Петли запрещены.
        </small>
      )}
      {source && (
        <div className={ui.controls}>
          {source} → {target ?? "…"}
          {target && (
            <>
              <label className={ui.label}>
                Вес перехода
                <input
                  className={ui.field}
                  type="number"
                  step="any"
                  value={weight}
                  onChange={(e) => setWeight(e.target.value)}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={both}
                  onChange={(e) => setBoth(e.target.checked)}
                />{" "}
                В обе стороны с одинаковым весом
              </label>
              <button
                className={ui.primary}
                disabled={!(+weight > 0 && Number.isFinite(+weight))}
                onClick={commit}
              >
                Применить переход
              </button>
            </>
          )}
          <button className={ui.button} onClick={cancel}>
            Отменить выбор
          </button>
        </div>
      )}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {Object.entries(classNames).map(([key, name]) => (
          <li key={key} className="flex items-center gap-1">
            <span
              className="inline-block h-3 w-3 rounded-full"
              style={{ backgroundColor: colors[key as ReachClass] }}
            />
            {name}
          </li>
        ))}
      </ul>
      <small className={ui.note}>
        Двойной контур — старт. Насыщенные зелёный и красный — цели.
        {layers && " Пунктиром показаны связи между слоями."}
      </small>
      {automatic ? (
        <section className="mt-3" aria-label="Траектория Пойа">
          <h3 className={ui.subheading}>Траектория Пойа</h3>
          <p className="my-3">
            Первое испытание · шаг {step} из {lastStep} · вершина{" "}
            {automatic[step]}
          </p>
          {lastStep > 0 && (
            <label className={ui.label}>
              Шаг траектории
              <input
                type="range"
                min="0"
                max={lastStep}
                value={step}
                onChange={(e) =>
                  setSelection({
                    route: automatic,
                    step: Number(e.target.value),
                  })
                }
              />
            </label>
          )}
          <RouteDetails
            route={automatic}
            shown={shown}
            showSequence={!drawable}
          />
        </section>
      ) : (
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
            <RouteDetails
              route={route}
              shown={shown}
              showSequence={!drawable}
            />
          )}
        </details>
      )}
    </>
  );
}
