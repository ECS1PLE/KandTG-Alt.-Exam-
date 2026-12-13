import { Zoom } from "./Viewport";
import { expand } from "./frames";
import type { VertexValues } from "./types";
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
  nested = false,
}: {
  nested?: boolean;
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
    <div className={ui.controls + " my-1 text-base"}>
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
            select(
              Math.max(
                0,
                Math.min(length - 1, Math.floor(+e.target.value) - 1),
              ),
            )
          }
        />
      </label>
      {nested && (
        <>
          <button
            className={ui.button}
            disabled={index === 0}
            onClick={() => {
              setPlaying(false);
              select(index - 1);
            }}
            aria-label="Предыдущий кадр"
          >
            ‹
          </button>
          <button
            className={ui.button}
            disabled={index + 1 >= length}
            onClick={() => {
              setPlaying(false);
              select(index + 1);
            }}
            aria-label="Следующий кадр"
          >
            ›
          </button>
        </>
      )}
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

function outgoing(graph: Graph, id: string) {
  const edges = graph.edges.filter((e) => e.source_id === id);
  const scale = edges.reduce((m, e) => Math.max(m, e.weight), 0);
  let total = 0,
    correction = 0;
  for (const e of edges) {
    const term = e.weight / scale;
    const sum = total + term;
    correction += total >= term ? total - sum + term : term - sum + total;
    total = sum;
  }
  total += correction;
  let acc = 0;
  return edges.map((e, i) => {
    const p = e.weight / scale / total,
      lo = acc;
    acc += p;
    return {
      to: e.target_id,
      w: e.weight,
      p,
      lo,
      hi: i === edges.length - 1 ? 1 : acc,
    };
  });
}

type Demo = NonNullable<Extract<Step, { abs_error: number }>["demos"]>[number];
function Walk({
  graph,
  classes,
  classNames,
  demos,
}: LessonGraph & { demos: Demo[] }) {
  const [selected, setSelected] = useState(0),
    [step, setStep] = useState(0);
  const [zoom, setZoom] = useState(1);
  const demo = demos[selected] ?? demos[0];
  if (!demo) return null;
  const { route, draws, steps, trial, outcome } = demo;
  const id = route[step],
    next = route[step + 1];
  return (
    <div className="my-3 rounded-xl bg-[#f1f5f4] p-4">
      <label className={ui.label}>
        Демонстрация
        <select
          aria-label="Демонстрация"
          className={ui.field}
          value={selected}
          onChange={(e) => {
            setSelected(+e.target.value);
            setStep(0);
          }}
        >
          {demos.map((d, i) => (
            <option value={i} key={i}>
              № {d.trial}
            </option>
          ))}
        </select>
      </label>
      <h3 className="my-2 font-semibold">
        Испытание {trial} · шаг {step} · {route[step - 1] ?? "старт"} → {id}
      </h3>
      <Playback nested index={step} length={route.length} select={setStep} />
      {graph.vertices.length <= 500 && graph.edges.length <= 2000 && (
        <>
          <Zoom value={zoom} set={setZoom} />
          <GraphDrawing
            zoom={zoom}
            graph={graph}
            classes={classes}
            classNames={classNames}
            path={route.slice(0, step + 1)}
            current={id}
            focus={next ? id : undefined}
            angle={32}
            layers={false}
            coordinateLabels={false}
          />
        </>
      )}
      {next && (
        <>
          <b>
            r = {draws[step]} · выбран {id} → {next}
          </b>
          {outgoing(graph, id).map((l) => (
            <p key={l.to}>
              {next === l.to ? "✓ " : ""}
              {id} → {l.to} · вес {l.w} · p ≈ {fmt(l.p)} · [{l.lo}, {l.hi})
            </p>
          ))}
        </>
      )}
      {steps > draws.length && (
        <p>
          Маршрут сокращён. Показано {draws.length} из {steps} шагов.
        </p>
      )}
      <p>
        Испытание завершено за {steps} шагов ·{" "}
        {
          (
            {
              P: "зелёный исход",
              Q: "красный исход",
              D: "цели недостижимы",
              timeout: "лимит шагов",
            } as Record<string, string>
          )[outcome]
        }
        .
      </p>
      <small>
        При расчёте без лимита известный исход может завершить путь досрочно.
        Ниже приведена статистика всего пакета.
      </small>
    </div>
  );
}

function table(item: Step | undefined): VertexValues | undefined {
  if (!item) return;
  if ("iteration" in item && item.red)
    return Object.fromEntries(
      Object.entries(item.probabilities).map(([v, P]) => [
        v,
        { P, Q: item.red![v], D: item.other![v] },
      ]),
    );
  if ("step" in item) return item.outcomes_by_vertex;
}
const signed = (x: number) => (x > 0 ? "+" : "") + fmt(x);
export function Lesson({
  graph,
  classes,
  classNames,
  history,
  index,
}: LessonGraph & { history: Step[]; index: number }) {
  const [mode, setMode] = useState(graph.vertices.length > 20 ? "ID" : "P Q");
  const [partial, setPartial] = useState(false),
    [active, setActive] = useState(0);
  const [weights, setWeights] = useState(false),
    [changes, setChanges] = useState(true),
    [edges, setEdges] = useState(true);
  const [zoom, setZoom] = useState(1),
    [inspect, setInspect] = useState("");
  const cur = expand(history[index], graph),
    prev = table(expand(history[index - 1], graph)),
    end = table(cur);
  if ("stage" in cur)
    return (
      <Exact
        graph={graph}
        classes={classes}
        classNames={classNames}
        frame={cur}
      />
    );
  if ("abs_error" in cur)
    return (
      <Walk
        key={Math.min(index, 10)}
        graph={graph}
        classes={classes}
        classNames={classNames}
        demos={history
          .slice(0, Math.min(index + 1, 10))
          .flatMap((s) => ("abs_error" in s ? (s.demos ?? []) : []))}
      />
    );
  if (!end || !("step" in cur || "iteration" in cur)) return null;
  const first = history[0];
  const relax = "iteration" in cur;
  const order =
    "iteration" in first
      ? (first.order ?? [])
      : graph.vertices
          .filter((v) => !v.role && classes[v.id] !== "black")
          .map((v) => v.id);
  const at = Math.min(active, Math.max(0, order.length - 1));
  const id = order[at],
    pos = new Map(order.map((v, i) => [v, i]));
  const links = outgoing(graph, id);
  const pending = (v: string) =>
    !!prev && relax && partial && (pos.get(v) ?? -1) > at;
  const current = (v: string) => (pending(v) ? prev![v] : end[v]);
  const state = (v: string) =>
    !pos.has(v)
      ? "фиксирована"
      : !prev
        ? relax
          ? "начальное приближение"
          : "начальное состояние"
        : v === id
          ? "выбрана"
          : pending(v)
            ? "ожидает"
            : "обновлена";
  const details = (v: string) =>
    ["P", "Q"]
      .map((metric) => {
        const k = metric as "P" | "Q",
          x = current(v)[k],
          before = prev?.[v][k];
        return (
          k +
          " " +
          (before === undefined ? "—" : fmt(before)) +
          " → " +
          fmt(x) +
          (before === undefined
            ? ""
            : " · Δ " +
              signed(x - before) +
              " · |Δ| " +
              fmt(Math.abs(x - before)))
        );
      })
      .join(" / ");
  const badges = (previous = false) =>
    Object.fromEntries(
      graph.vertices.map(({ id: v }) => {
        const row = previous ? prev![v] : current(v);
        const delta = (k: "P" | "Q") =>
          prev && !previous ? row[k] - prev[v][k] : undefined;
        const dp = delta("P"),
          dq = delta("Q");
        const arrow = (x?: number) =>
          x === undefined || Math.abs(x) < 1e-12 ? "" : x > 0 ? "↑" : "↓";
        const label =
          mode === "P Q"
            ? [row.P, row.Q].map((n) => n.toFixed(3)).join(" / ")
            : mode === "P" || mode === "Q"
              ? mode + " " + fmt(row[mode])
              : mode.startsWith("Δ")
                ? mode +
                  " " +
                  (dp === undefined ? "—" : signed(mode === "ΔP" ? dp : dq!))
                : "";
        const mark =
          changes && mode !== "ID" && dp !== undefined
            ? [arrow(dp) && "P" + arrow(dp), arrow(dq) && "Q" + arrow(dq)].join(
                "",
              )
            : "";
        return [
          v,
          {
            label,
            mark,
            info: previous
              ? "P " + fmt(row.P) + " Q " + fmt(row.Q)
              : (relax ? "Итерация " : "Шаг ") +
                index +
                " · " +
                state(v) +
                " · " +
                details(v) +
                " D " +
                fmt(row.D) +
                " · остаток " +
                (row.timeout ?? "—"),
            pending: !previous && pending(v),
          },
        ];
      }),
    );
  const drawing = (previous = false) =>
    graph.vertices.length <= 500 && graph.edges.length <= 2000 ? (
      <GraphDrawing
        graph={graph}
        classes={classes}
        classNames={classNames}
        badges={badges(previous)}
        inspect={setInspect}
        focus={!previous && edges && prev ? id : undefined}
        current={!previous && prev ? id : undefined}
        weights={weights}
        zoom={zoom}
        path={[]}
        angle={32}
        layers={false}
        coordinateLabels={mode === "Координаты"}
      />
    ) : (
      <p>Граф скрыт из-за размера. Значения доступны в таблице.</p>
    );
  const selected = inspect || id || graph.start_id;
  const fields = relax
    ? (["P", "Q", "D"] as const)
    : (["P", "Q", "D", "timeout"] as const);
  return (
    <div className="my-3 rounded-xl bg-[#f4f8f6] p-3">
      {!prev && (
        <p className="mb-3">
          <b>Начальное состояние.</b> Зелёная цель P=1, красная Q=1. Чёрные
          вершины D=1.{" "}
          {relax
            ? "Известные исходы зафиксированы, неизвестные приближения начинаются с нуля."
            : "У остальных вершин время ещё не истекало ни на одном переходе. На горизонте 0 их timeout равен 1."}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3 text-base">
        <label className={ui.label}>
          Подписи
          <select
            aria-label="Подписи"
            className={ui.field}
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            {["ID", "P", "Q", "P Q", "ΔP", "ΔQ", "Координаты"].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <Zoom value={zoom} set={setZoom} />
        <label>
          <input
            type="checkbox"
            checked={changes}
            onChange={(e) => setChanges(e.target.checked)}
          />{" "}
          Изменения
        </label>
        <label>
          <input
            type="checkbox"
            checked={weights}
            onChange={(e) => setWeights(e.target.checked)}
          />{" "}
          Веса
        </label>
        <label>
          <input
            type="checkbox"
            checked={edges}
            onChange={(e) => setEdges(e.target.checked)}
          />{" "}
          Переходы
        </label>
        {prev && id && (
          <>
            {relax && (
              <label>
                <input
                  type="checkbox"
                  checked={partial}
                  onChange={(e) => setPartial(e.target.checked)}
                />{" "}
                По вершинам
              </label>
            )}
            <label className={ui.label}>
              Обновление вершины
              <select
                aria-label="Обновление вершины"
                className={ui.field}
                value={at}
                onChange={(e) => {
                  setActive(+e.target.value);
                  setInspect("");
                  if (relax) setPartial(true);
                }}
              >
                {order.map((v, i) => (
                  <option key={v} value={i}>
                    {i + 1}. {v}
                  </option>
                ))}
              </select>
            </label>
            {relax && partial && (
              <Playback
                nested
                index={at}
                length={order.length}
                select={(i) => {
                  setActive(i);
                  setInspect("");
                }}
              />
            )}
          </>
        )}
      </div>
      {prev && id && (
        <p className={ui.note}>
          {relax
            ? "Гаусс — Зейдель. Пройденные соседи уже обновлены. " +
              (partial
                ? "Показано состояние сразу после выбранного обновления."
                : "Показан завершённый проход.")
            : "Обратная динамика. Все соседи берутся с шага t − 1, обновление одновременное."}
        </p>
      )}
      <div
        className={
          prev && id
            ? relax
              ? "grid gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(320px,1fr)]"
              : "grid gap-4"
            : ""
        }
      >
        <div className="min-w-0">
          <div
            className={
              !relax && prev ? "grid gap-3 lg:grid-cols-2 [&>div]:min-w-0" : ""
            }
          >
            {!relax && prev && (
              <div>
                До · t = {index - 1}
                {drawing(true)}
              </div>
            )}
            <div>
              {!relax && prev && "После · t = " + index}
              {drawing()}
            </div>
          </div>
          <small className={ui.note}>
            Зелёный и красный — цели, светлые оттенки — достижима только одна
            цель, жёлтый — обе, чёрный — ни одна. Двойной контур — старт, синий
            круг — выбранная вершина, оранжевые стрелки — её переходы. Бледные
            вершины ожидают обновления. ↑ рост, ↓ снижение, без отметки —
            изменение меньше 10⁻¹². Подпись P / Q. Нажмите на вершину для
            подробностей.
          </small>
          {selected && (
            <p className="my-2 text-base">
              <b>
                {selected} · {classNames[classes[selected]]} · {state(selected)}
              </b>{" "}
              · {details(selected)} · D = {fmt(current(selected).D)}{" "}
              {relax
                ? ""
                : " · timeout = " +
                  fmt(current(selected).timeout!) +
                  " · сумма = " +
                  fmt(
                    Object.values(current(selected)).reduce((a, b) => a + b, 0),
                  )}
            </p>
          )}
        </div>
        {prev && id && (
          <div className="min-w-0 overflow-auto rounded-lg bg-white p-4 text-base 2xl:text-lg [overflow-wrap:anywhere]">
            <p>pᵢⱼ = wᵢⱼ / Σ wᵢₖ</p>
            <b>
              {id} · {relax ? "Xᵢ = Σ pᵢⱼ Xⱼ" : "Xᵢ(t) = Σ pᵢⱼ Xⱼ(t − 1)"}
            </b>
            {links.map((l) => (
              <p key={l.to}>
                {id} → {l.to} · вес {l.w} · p ≈ {fmt(l.p)} ·{" "}
                {!pos.has(l.to)
                  ? "граница"
                  : relax && pos.get(l.to)! < at
                    ? "текущий проход"
                    : "предыдущий шаг"}
              </p>
            ))}
            {fields.map((k) => {
              const products = links.map((l) => {
                const x = (
                  relax && (pos.get(l.to) ?? Infinity) < at ? end : prev
                )[l.to][k]!;
                return { x, p: l.p };
              });
              const before = prev[id][k]!,
                after = end[id][k]!;
              return (
                <div key={k} className="mt-2 border-t pt-2 tabular-nums">
                  <b>
                    {k}({id})
                  </b>{" "}
                  ≈{" "}
                  {products.map((a) => fmt(a.p) + " × " + fmt(a.x)).join(" + ")}{" "}
                  ≈ {products.map((a) => fmt(a.p * a.x)).join(" + ")} ≈{" "}
                  <b>{fmt(after)}</b>
                  <small className={ui.note}>
                    Было {fmt(before)} · Δ = {signed(after - before)} · |Δ| ={" "}
                    {fmt(Math.abs(after - before))}
                  </small>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function Exact({
  graph,
  classes,
  classNames,
  frame,
}: LessonGraph & {
  frame: Extract<Step, { stage: string }>;
}) {
  const [zoom, setZoom] = useState(1);
  const [metric, setMetric] = useState<"P" | "Q" | "D">("P");
  const [selected, setSelected] = useState(
    graph.start_id ?? graph.vertices[0]?.id,
  );
  const [weights, setWeights] = useState(false);
  if (graph.vertices.length > 500 || graph.edges.length > 2000)
    return <p>Граф скрыт из-за размера. Значения доступны в таблице.</p>;
  const solved = frame.stage === "solution";
  const key = solved ? metric : "P";
  const value = (id: string) =>
    frame.stage === "solution"
      ? frame.by_vertex[id][key]
      : Object.hasOwn(frame.probabilities, id)
        ? frame.probabilities[id]
        : undefined;
  const badges = Object.fromEntries(
    graph.vertices.map(({ id }) => {
      const n = value(id);
      const label = key + " " + (n === undefined ? "?" : +n.toPrecision(4));
      return [
        id,
        {
          label: graph.vertices.length > 20 && selected !== id ? "" : label,
          mark: "",
          info: label,
          pending: n === undefined && id !== selected,
        },
      ];
    }),
  );
  const vertex = graph.vertices.find((v) => v.id === selected);
  const links =
    vertex && !vertex.role && classes[selected] !== "black"
      ? outgoing(graph, selected)
      : [];
  const term = (v: string) => {
    const x = value(v);
    return x === undefined ? key + "(" + v + ")" : fmt(x);
  };
  return (
    <div className="my-3 rounded-xl bg-[#f4f8f6] p-3">
      <div className="flex flex-wrap items-center gap-4">
        <Zoom value={zoom} set={setZoom} />
        <label>
          Вероятность{" "}
          <select
            className={ui.field}
            aria-label="Вероятность"
            value={key}
            disabled={!solved}
            onChange={(e) => setMetric(e.target.value as typeof metric)}
          >
            <option value="P">P · зелёная цель</option>
            <option value="Q">Q · красная цель</option>
            <option value="D">D · цели недостижимы</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={weights}
            onChange={(e) => setWeights(e.target.checked)}
          />{" "}
          Веса
        </label>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.8fr)_minmax(300px,1fr)]">
        <GraphDrawing
          graph={graph}
          classes={classes}
          classNames={classNames}
          path={[]}
          current={selected}
          focus={links.length ? selected : undefined}
          inspect={setSelected}
          weights={weights}
          badges={badges}
          zoom={zoom}
          angle={32}
          layers={false}
          coordinateLabels={false}
        />
        <div className="my-3 min-w-0 rounded-xl bg-white p-4 tabular-nums">
          <h3 className={ui.subheading}>
            {solved ? "Решение системы" : "Составление системы"}
          </h3>
          <p>
            {solved
              ? "Показаны вероятности без ограничения числа шагов."
              : "Известные значения P подписаны. Знак ? обозначает неизвестную вероятность."}
          </p>
          <p className={ui.note}>
            Выберите вершину на графе. Синий контур отмечает выбор.
          </p>
          {vertex && (
            <>
              <p className="my-3 border-t pt-3 font-semibold">
                Вершина {selected} · {classNames[classes[selected]]}
              </p>
              {frame.stage === "solution" && (
                <div className="flex flex-wrap gap-3">
                  {(["P", "Q", "D"] as const).map((k) => (
                    <b key={k} className={k === key ? "text-[#196b58]" : ""}>
                      {k} = {fmt(frame.by_vertex[selected][k])}
                    </b>
                  ))}
                </div>
              )}
              {!!links.length && (
                <>
                  <p className="my-2">Вероятность по первому шагу</p>
                  <p className="rounded-lg bg-[#edf6f3] p-3 font-semibold">
                    {key}({selected}) ≈{" "}
                    {links
                      .map((l) => fmt(l.p) + " × " + term(l.to))
                      .join(" + ")}
                    {value(selected) !== undefined && " ≈ " + term(selected)}
                  </p>
                  <div className="mt-2 max-h-48 overflow-auto">
                    {links.map((l) => (
                      <div key={l.to}>
                        {selected} → {l.to} · вес {l.w} · p ≈ {fmt(l.p)}
                      </div>
                    ))}
                  </div>
                </>
              )}
              {!links.length && (
                <p>
                  Значение фиксировано. {key}({selected}) = {term(selected)}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
