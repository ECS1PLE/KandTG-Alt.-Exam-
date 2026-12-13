import { flushSync } from "react-dom";
import { useEffect, useRef, useState } from "react";
import * as ui from "./ui";
import { stream } from "./api";

type Row = {
  dimension: number;
  horizon: number;
  trials: number;
  returns: number;
  not_returned: number;
  probability: number;
  theoretical_limit: number;
  absolute_deviation: number;
  relative_deviation: number;
  standard_error: number;
  confidence_interval_lower: number;
  confidence_interval_upper: number;
  mean_first_return_step: number | null;
  steps: number;
  series_seconds: number;
  seed: number;
  engine: string;
  exact_probability: number | null;
  sampling_error: number | null;
  horizon_bias: number | null;
};
type Metric = Exclude<keyof Row, "engine">;
type Progress = {
  error?: { message: string };
  done: number;
  total: number;
  rows?: Row[];
};
const columns = {
  dimension: "d",
  horizon: "H",
  trials: "N",
  returns: "Возвраты",
  not_returned: "Без возврата",
  probability: "P",
  exact_probability: "Точная P(H)",
  sampling_error: "|P̂ − P(H)|",
  horizon_bias: "P∞ − P(H)",
  theoretical_limit: "P∞",
  absolute_deviation: "|Δ|",
  relative_deviation: "Δ, %",
  standard_error: "SE",
  confidence_interval_lower: "ДИ от",
  confidence_interval_upper: "ДИ до",
  mean_first_return_step: "Средний T при T ≤ H",
  steps: "Шаги",
};
function save(name: string, text: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function Chart({
  rows,
  deviation,
  log,
}: {
  rows: Row[];
  deviation: boolean;
  log: boolean;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const max = Math.max(1, ...rows.map((r) => r.horizon));
  const min = Math.min(...rows.map((r) => r.horizon));
  const x = (r: Row) =>
    60 +
    (540 * (Math.log1p(r.horizon) - Math.log1p(min))) /
      (Math.log1p(max) - Math.log1p(min) || 1);
  const logarithmic = deviation && log;
  const floor = Math.floor(
    Math.log10(Math.min(0.1, ...rows.map((r) => r.absolute_deviation || 1))),
  );
  const y = (p: number) =>
    logarithmic
      ? p === 0
        ? 209
        : 16 + (172 * Math.log10(p)) / floor
      : 16 + 172 * (1 - p);
  const key = deviation ? "absolute_deviation" : "probability";
  return (
    <figure className="my-4">
      <figcaption className={ui.subheading}>
        {deviation
          ? "Отклонение от предела"
          : "Вероятность возвращения и 95% ДИ"}
      </figcaption>
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        className={ui.diagram}
        viewBox="0 0 660 255"
        fontSize="12"
        role="img"
      >
        <rect width="660" height="255" fill="#f8faf9" />
        {Array.from({ length: 5 }, (_, i) =>
          logarithmic ? 10 ** ((floor * i) / 4) : 1 - i / 4,
        ).map((v) => (
          <g key={v}>
            <path d={"M60 " + y(v) + "h540"} stroke="#d3dfdc" />
            <text x="54" textAnchor="end" y={y(v) + 4}>
              {+v.toPrecision(2)}
            </text>
          </g>
        ))}
        {logarithmic && (
          <text x="45" y="212">
            0
          </text>
        )}
        {[...new Set(rows.map((r) => r.horizon))]
          .filter(
            (h, i, a) =>
              i === 0 ||
              i === a.length - 1 ||
              (i % Math.ceil(a.length / 6) === 0 && h < max / 2),
          )
          .map((h) => (
            <text
              key={h}
              x={x(rows.find((r) => r.horizon === h)!)}
              y="227"
              textAnchor="middle"
            >
              {h}
            </text>
          ))}
        <text x="330" y="248" textAnchor="middle">
          Горизонт H · ln(1 + H)
        </text>
        {[2, 3].map((d) => {
          const group = rows.filter((r) => r.dimension === d);
          if (!group.length) return null;
          const color = d === 2 ? "#08735f" : "#b74324";
          const points = (a: Row[], k: Metric) =>
            a.map((r) => [x(r), y(r[k]!)].join(",")).join(" ");
          return (
            <g key={d} fill={color}>
              <text x={d === 2 ? 65 : 205} y="12">
                {d}D · {deviation ? "|P − P∞|" : "P и предел ⋯"}
              </text>
              {!deviation && (
                <>
                  <path
                    d={"M60 " + y(group[0].theoretical_limit) + "h540"}
                    stroke={color}
                    strokeDasharray="5 4"
                  />
                  <polygon
                    opacity=".18"
                    points={
                      points(group, "confidence_interval_upper") +
                      " " +
                      points([...group].reverse(), "confidence_interval_lower")
                    }
                  />
                </>
              )}
              <polyline
                stroke={color}
                strokeWidth="2"
                fill="none"
                points={points(group, key)}
              />
              {group.map((r) => (
                <circle key={r.horizon} cx={x(r)} cy={y(r[key])} r="3">
                  <title>
                    {d}D · H={r.horizon} · {r[key]}
                  </title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <button
        className={ui.button}
        onClick={() =>
          save(key + ".svg", ref.current!.outerHTML, "image/svg+xml")
        }
      >
        Скачать SVG
      </button>
    </figure>
  );
}
function Report({ rows }: { rows: Row[] }) {
  const [hidden, setHidden] = useState<number[]>([]);
  const [log, setLog] = useState(true);
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState<Metric>("dimension");
  const [order, setOrder] = useState(1);
  const [notice, setNotice] = useState("");
  const shown = rows.filter((r) => !hidden.includes(r.dimension));
  const sorted = [...shown].sort(
    (a, b) => order * ((a[sort] ?? -1) - (b[sort] ?? -1)),
  );
  const keys = Object.keys(rows[0]) as (keyof Row)[];
  const csv = [
    keys.join(","),
    ...sorted.map((r) => keys.map((k) => r[k]).join(",")),
  ].join("\r\n");
  return (
    <section className={ui.panel}>
      <h2 className={ui.heading}>Исследование сходимости Пойа</h2>
      <p className={ui.note}>
        Точное значение доступно до H = 200. ДИ Уилсона оценивает P(T ≤ H).
        Отклонение от P∞ включает влияние конечного горизонта. Точки одной серии
        зависимы. Время указано за всю серию.
      </p>
      {rows
        .filter((r, i) => rows[i + 1]?.dimension !== r.dimension)
        .map((r) => (
          <label key={r.dimension} className="my-2 block">
            <input
              type="checkbox"
              checked={!hidden.includes(r.dimension)}
              onChange={(e) => {
                setOffset(0);
                setHidden(
                  e.target.checked
                    ? hidden.filter((d) => d !== r.dimension)
                    : [...hidden, r.dimension],
                );
              }}
            />{" "}
            {r.dimension}D · seed {r.seed} · {r.engine} ·{" "}
            {r.series_seconds.toFixed(3)} с · {r.steps} шагов ·{" "}
            {Math.round(r.steps / r.series_seconds)} шагов/с ·{" "}
            {Math.round(r.trials / r.series_seconds)} испытаний/с
          </label>
        ))}
      {!!shown.length && (
        <>
          <details>
            <summary className="cursor-pointer">
              Производительность по сериям
            </summary>
            {(["series_seconds", "steps", "trials", "rate"] as const).map(
              (metric, i) => {
                const last = shown.filter(
                  (r, j) => r.dimension !== shown[j + 1]?.dimension,
                );
                const number = (r: Row) =>
                  metric === "rate"
                    ? r.steps / r.series_seconds
                    : metric === "trials"
                      ? r.trials / r.series_seconds
                      : r[metric];
                return (
                  <div key={metric} className="my-2">
                    {
                      ["Время, с", "Выполнено шагов", "Испытаний/с", "Шагов/с"][
                        i
                      ]
                    }
                    {last.map((r) => (
                      <div
                        key={r.dimension}
                        className="flex items-center gap-2 text-base"
                      >
                        <span>{r.dimension}D</span>
                        <meter
                          className="w-1/2"
                          min="0"
                          max={Math.max(1, ...last.map(number))}
                          value={number(r)}
                        />
                        {+number(r).toPrecision(6)}
                      </div>
                    ))}
                  </div>
                );
              },
            )}
          </details>
          <div className="grid gap-4 xl:grid-cols-2">
            <Chart rows={shown} deviation={false} log={false} />
            <div className="flex min-w-0 flex-col-reverse justify-end">
              <label>
                <input
                  type="checkbox"
                  checked={log}
                  onChange={(e) => setLog(e.target.checked)}
                />{" "}
                Логарифмическая шкала отклонения
              </label>
              <Chart rows={shown} deviation log={log} />
            </div>
          </div>
          {sorted.length > 100 && (
            <div className="my-2 flex flex-wrap items-center gap-3 tabular-nums">
              <button
                className={ui.button}
                disabled={!offset}
                onClick={() => setOffset(offset - 100)}
              >
                Предыдущие 100
              </button>
              {offset + 1}–{Math.min(offset + 100, sorted.length)} из{" "}
              {sorted.length}
              <button
                className={ui.button}
                disabled={offset + 100 >= sorted.length}
                onClick={() => setOffset(offset + 100)}
              >
                Следующие 100
              </button>
            </div>
          )}
          <div key={offset} className="my-3 max-h-[60vh] overflow-auto">
            <table className="whitespace-nowrap text-right text-base tabular-nums [&_td]:p-2 [&_th]:p-2">
              <thead className="sticky top-0 bg-white">
                <tr>
                  {Object.entries(columns).map(([k, label]) => (
                    <th key={k}>
                      <button
                        onClick={() => {
                          setOffset(0);
                          setOrder(sort === k ? -order : 1);
                          setSort(k as Metric);
                        }}
                      >
                        {label} {sort === k ? (order > 0 ? "↑" : "↓") : ""}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sorted.slice(offset, offset + 100).map((r) => (
                  <tr key={r.dimension + "-" + r.horizon}>
                    {(Object.keys(columns) as Metric[]).map((k) => (
                      <td key={k}>
                        {r[k] == null
                          ? "—"
                          : +(
                              r[k] * (k === "relative_deviation" ? 100 : 1)
                            ).toPrecision(7)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={ui.controls}>
            <button
              className={ui.button}
              onClick={() => save("poya.csv", csv, "text/csv")}
            >
              CSV
            </button>
            <button
              className={ui.button}
              onClick={() =>
                save(
                  "poya.json",
                  JSON.stringify(sorted, null, 2),
                  "application/json",
                )
              }
            >
              JSON
            </button>
            <button
              className={ui.button}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(csv);
                  setNotice("Скопировано");
                } catch {
                  setNotice("Нет доступа к буферу. Скачайте CSV.");
                }
              }}
            >
              Копировать
            </button>
            {notice}
          </div>
        </>
      )}
    </section>
  );
}
export function Lattice() {
  const [mode, setMode] = useState("list");
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  function stop() {
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    setStatus("Остановлено");
  }
  async function run(form: HTMLFormElement) {
    if (controller.current) return;
    const f = new FormData(form),
      d = Number(f.get("dim"));
    const params = {
      dimensions: d ? [d] : [2, 3],
      engine: f.get("engine"),
      seed: Number(f.get("seed")),
      trials: Number(f.get("trials")),
      ...(mode === "list"
        ? {
            horizons: String(f.get("list"))
              .trim()
              .split(/[ ,;]+/)
              .map(Number),
          }
        : mode === "single"
          ? { horizon: Number(f.get("h")) }
          : {
              range: {
                min: Number(f.get("min")),
                max: Number(f.get("max")),
                count: Number(f.get("count")),
                scale: mode,
              },
            }),
    };
    const c = (controller.current = new AbortController());
    setBusy(true);
    setStatus("Ожидание…");
    setRows([]);
    try {
      for await (const p of stream<Progress>(
        "/api/poya/lattice/",
        params,
        c.signal,
      )) {
        if (c.signal.aborted) return;
        setStatus(
          (p.rows ? "Готово" : "Выполняется") +
            " · " +
            p.done +
            " / " +
            p.total +
            " · " +
            Math.floor((100 * p.done) / p.total) +
            "%",
        );
        if (p.error) throw new Error(p.error.message);
        if (p.rows) setRows(p.rows);
      }
    } catch (e) {
      if (!c.signal.aborted) setStatus(String(e));
    } finally {
      if (controller.current === c) {
        setBusy(false);
        controller.current = null;
      }
    }
  }
  const field = (name: string, title: string, value: number) => (
    <label className={ui.label}>
      {title}
      <input
        required
        className={ui.field + " w-32"}
        name={name}
        type="number"
        defaultValue={value}
        min={name === "seed" ? undefined : name === "trials" ? 1 : 0}
      />
    </label>
  );
  return (
    <>
      <form
        className={ui.panel}
        onSubmit={(e) => {
          e.preventDefault();
          run(e.currentTarget);
        }}
        onReset={() => {
          setMode("list");
          setRows([]);
          setStatus("");
        }}
      >
        <h2 className={ui.heading}>Первое возвращение в начало координат</h2>
        <fieldset disabled={busy} className={ui.controls}>
          <label className={ui.label}>
            Размерность
            <select className={ui.field} name="dim">
              <option value="0">Сравнить 2D и 3D</option>
              <option value="2">2D</option>
              <option value="3">3D</option>
            </select>
          </label>
          {field("trials", "Испытания", 1000)}
          <label className={ui.label}>
            Движок
            <select name="engine" className={ui.field}>
              <option value="bits">bits · Python</option>
              <option value="numba">Numba · с компиляцией</option>
              <option value="reference">reference</option>
            </select>
          </label>
          {field("seed", "Seed", 42)}
          <label className={ui.label}>
            Горизонты
            <select
              className={ui.field}
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="list">Список</option>
              <option value="single">Один горизонт</option>
              <option value="linear">Линейная сетка</option>
              <option value="log">Логарифмическая сетка</option>
            </select>
          </label>
          {mode === "list" ? (
            <label className={ui.label}>
              Шаги через пробел
              <input
                name="list"
                className={ui.field}
                required
                pattern="[0-9]+([ ,;]+[0-9]+)*"
                defaultValue="10 20 50 100 200 500 1000"
              />
            </label>
          ) : mode === "single" ? (
            field("h", "Горизонт", 1000)
          ) : (
            <>
              {field("min", "От", 10)}
              {field("max", "До", 1000)}
              {field("count", "Точек", 10)}
            </>
          )}
        </fieldset>
        <div className={ui.controls + " mt-3"}>
          <button className={ui.primary} disabled={busy}>
            {rows.length ? "Повторить" : "Запустить эксперимент"}
          </button>
          <button
            type="button"
            className={ui.button}
            disabled={!busy}
            onClick={stop}
          >
            Остановить
          </button>
          <button
            className={ui.button}
            disabled={busy}
            type="button"
            onClick={(e) => {
              const form = e.currentTarget.form!;
              flushSync(() => setMode("list"));
              setRows([]);
              setStatus("Параметры выбраны. Нажмите «Запустить эксперимент».");
              for (const [name, value] of Object.entries({
                dim: "0",
                trials: "1000000",
                engine: "numba",
                seed: "42",
                list: "10 20 50 100 150",
              })) {
                const input = form.elements.namedItem(name);
                if (
                  input instanceof HTMLInputElement ||
                  input instanceof HTMLSelectElement
                )
                  input.value = value;
              }
            }}
          >
            Выбрать 1 млн · 2D и 3D
          </button>
          <button className={ui.button} disabled={busy} type="reset">
            Сбросить параметры
          </button>
          <span className="font-semibold tabular-nums" role="status">
            {status}
          </span>
        </div>
        <p className={ui.note + " mt-3"}>
          Лимит веба — 300 млн шагов. Для 1 млн испытаний на каждую решётку
          выбирайте H ≤ 150 при сравнении или H ≤ 300 для одной размерности.
          Первый запуск Numba включает компиляцию.
        </p>
      </form>
      {!!rows.length && <Report rows={rows} />}
    </>
  );
}
