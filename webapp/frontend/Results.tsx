import { expand } from "./frames";
import { useState } from "react";
import { Lesson, Playback, type LessonGraph } from "./Lesson";
import * as ui from "./ui";
import type {
  VertexValues,
  PoyaEstimate,
  PoyaResult,
  Probabilities,
  RelaxationStep,
  Result,
  Step,
} from "./types";

const format = (value: number) => Number(value.toPrecision(8)).toString();
const outcomeLabels = { P: "P", Q: "Q", D: "Невозможно", timeout: "Не успели" };
const trajectoryOutcomes: Record<PoyaResult["trajectory_status"], string> = {
  returned: "возврат в старт",
  dead_end: "тупик",
  step_limit: "достигнут лимит шагов",
};

function ReturnEstimate({ estimate }: { estimate: PoyaEstimate }) {
  return (
    <p className="my-3">
      Доля возвратов {format(estimate.return_probability)} · {estimate.returns}{" "}
      из {estimate.trials}
    </p>
  );
}

function Values({ values }: { values: Probabilities | VertexValues }) {
  const [offset, setOffset] = useState(0);
  const items = Object.entries(values);
  const first = items[0]?.[1];
  const columns =
    typeof first === "object"
      ? (["P", "Q", "D", "timeout"] as const).filter((key) => key in first)
      : (["P"] as const);
  return (
    <div className="max-h-96 overflow-auto">
      {items.length > 100 && (
        <div className={ui.controls}>
          <button
            className={ui.button}
            disabled={!offset}
            onClick={() => setOffset(offset - 100)}
          >
            Предыдущие 100
          </button>
          {offset + 1}–{Math.min(items.length, offset + 100)} из {items.length}
          <button
            className={ui.button}
            disabled={offset + 100 >= items.length}
            onClick={() => setOffset(offset + 100)}
          >
            Следующие 100
          </button>
        </div>
      )}
      <table className="w-full border-collapse text-left tabular-nums [&_td]:border-b [&_td]:px-2.5 [&_td]:py-1 [&_th]:border-b [&_th]:px-2.5 [&_th]:py-1">
        <thead>
          <tr>
            <th>Вершина</th>
            {columns.map((k) => (
              <th key={k}>{outcomeLabels[k]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.slice(offset, offset + 100).map(([id, v]) => {
            return (
              <tr key={id}>
                <td>{id}</td>
                {columns.map((k) => (
                  <td key={k}>{format(typeof v === "number" ? v : v[k]!)}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ErrorChart({
  history,
  index,
}: {
  history: RelaxationStep[];
  index: number;
}) {
  const width = 560,
    height = 145,
    left = 78,
    top = 14;
  const [metric, setMetric] = useState<
    "max_abs_error" | "max_delta" | "max_outcome_error"
  >("max_abs_error");
  const [log, setLog] = useState(false);
  const value = (e: RelaxationStep) =>
    Number.isFinite(e[metric]) ? e[metric] : 0;
  const max = history.reduce((m, e) => Math.max(m, value(e)), 0);
  const low = history.reduce(
    (m, e) => (value(e) > 0 ? Math.min(m, value(e)) : m),
    max || 1,
  );
  const transform = (v: number) => (log ? Math.log1p(v / low) : v);
  const x = (e: RelaxationStep) =>
    left + (width * e.iteration) / (history[history.length - 1].iteration || 1);
  const y = (e: RelaxationStep) =>
    top + height * (1 - transform(value(e)) / (transform(max) || 1));
  return (
    <figure className="my-[18px]">
      <figcaption className="font-semibold">
        <select
          className={ui.field}
          aria-label="Показатель"
          value={metric}
          onChange={(e) => setMetric(e.target.value as typeof metric)}
        >
          <option value="max_abs_error">Максимальная ошибка P</option>
          <option value="max_delta">Максимальное |ΔP|</option>
          <option value="max_outcome_error">Ошибка по всем исходам</option>
        </select>
        <label>
          <input
            type="checkbox"
            checked={log}
            onChange={(e) => setLog(e.target.checked)}
          />{" "}
          ln(1 + x / min⁺)
        </label>
      </figcaption>
      <svg
        className={ui.diagram}
        viewBox="0 0 670 204"
        aria-label="График ошибки релаксации"
        role="img"
      >
        <path
          d={`M${left} ${top}v${height}h${width}`}
          stroke="#9eaaa9"
          fill="none"
        />
        <text x="5" y="20">
          {format(max)}
        </text>
        <text x="58" y="160">
          0
        </text>
        <text x={left} y="179">
          0
        </text>
        <text x={left + width} y="179">
          {history.length > 1 ? history[history.length - 1].iteration : ""}
        </text>
        <text x="315" y="193">
          Итерация
        </text>
        <polyline
          fill="none"
          stroke="#1b7562"
          strokeWidth="3"
          points={history.map((e) => [x(e), y(e)].join(",")).join(" ")}
        />
        <circle
          cx={x(history[index])}
          cy={y(history[index])}
          r="5"
          fill="#ca563a"
        />
      </svg>
    </figure>
  );
}

interface ResultsProps extends LessonGraph {
  history: Step[];
  selectedIndex: number | null;
  select: (index: number | null) => void;
  result?: Result;
  start: string | null;
}

export function Results({
  graph,
  classes,
  classNames,
  history,
  selectedIndex,
  select,
  result,
  start,
}: ResultsProps) {
  const index = selectedIndex ?? history.length - 1;
  const item = expand(history[index], graph);
  return (
    <section
      className={
        ui.panel + " overflow-auto fullscreen:h-screen fullscreen:w-screen"
      }
    >
      <button
        className={ui.button + " float-right ml-2"}
        onClick={(e) =>
          document.fullscreenElement
            ? document.exitFullscreen()
            : e.currentTarget.parentElement?.requestFullscreen()
        }
      >
        На весь экран / Esc
      </button>
      <h2 className="mb-1 text-2xl font-bold">Результаты</h2>
      {result && "return_probability" in result && (
        <div className="mb-2 flex flex-wrap items-center gap-x-4 rounded-lg bg-[#eaf5ee] p-2 text-base">
          <h3 className="font-semibold">Итог для старта {start}</h3>
          <ReturnEstimate estimate={result} />
          {!!result.trajectory.length && (
            <>
              {" "}
              <p>
                Первое испытание ·{" "}
                {trajectoryOutcomes[result.trajectory_status]} · шагов{" "}
                {result.trajectory.length - 1}
              </p>
              <a
                className="mt-2 inline-block text-[#196396] underline"
                href="#poya-trajectory"
              >
                Траектория на графе
              </a>
            </>
          )}
        </div>
      )}
      {result && !("return_probability" in result) && (
        <div className="mb-2 flex flex-wrap items-center gap-x-4 rounded-lg bg-[#eaf5ee] p-2 text-base">
          <h3 className="font-semibold">Итог для старта {start}</h3>
          <strong>
            {Object.entries(outcomeLabels)
              .flatMap(([k, label]) => {
                const value = result[k as keyof typeof outcomeLabels];
                return value === undefined
                  ? []
                  : [label + " = " + format(value)];
              })
              .join("　")}
          </strong>
          {result.matrix && <Matrix info={result.matrix} />}
          {"converged" in result && (
            <p>
              {result.no_unknowns
                ? "Нет неизвестных вершин"
                : result.converged
                  ? "Достигнута точность"
                  : "Достигнут лимит итераций"}{" "}
              · проходов {result.iterations}
            </p>
          )}
          {!item && result.outcomes_by_vertex && (
            <Values values={result.outcomes_by_vertex} />
          )}
        </div>
      )}
      {item && (
        <>
          <div className="lg:sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b bg-white py-1 text-base">
            <Playback index={index} length={history.length} select={select} />
            <label className={ui.label}>
              История расчёта{" "}
              <input
                className={ui.field}
                type="range"
                min="0"
                max={history.length - 1}
                value={index}
                onChange={(e) => select(Number(e.target.value))}
              />
            </label>
            <div className={ui.controls}>
              <button
                className={ui.button}
                disabled={index === 0}
                onClick={() => select(index - 1)}
              >
                Назад
              </button>
              <button
                className={ui.button}
                disabled={index + 1 >= history.length}
                onClick={() => select(index + 1)}
              >
                Вперёд
              </button>
              <button
                className={ui.button}
                disabled={selectedIndex === null}
                onClick={() => select(null)}
              >
                К последнему шагу
              </button>
            </div>
            <h3 className={"font-semibold"}>
              {"stage" in item
                ? item.stage === "system"
                  ? "Система составлена · неизвестных " + item.unknowns
                  : "Решение системы"
                : "iteration" in item
                  ? "Итерация " + item.iteration
                  : "step" in item
                    ? "Шаг " + item.step
                    : "Испытаний " + item.trials}
            </h3>
          </div>
          <Lesson
            graph={graph}
            classes={classes}
            classNames={classNames}
            history={history}
            index={index}
          />
          {"stage" in item && item.stage === "system" && (
            <Values values={item.probabilities} />
          )}
          {"iteration" in item && (
            <>
              <p className="my-3">
                Максимальная ошибка P {format(item.max_abs_error)}
                {item.max_outcome_error > item.max_abs_error &&
                  " · максимальная ошибка по всем исходам " +
                    format(item.max_outcome_error)}
              </p>
              <p>
                Лимит {item.limit} · ошибка по исходам{" "}
                {format(item.max_outcome_error)} · Максимальное |ΔP| ={" "}
                {item.iteration ? format(item.max_delta) : "—"} · |ΔQ|max ={" "}
                {item.iteration ? format(item.max_delta_q) : "—"} · остановка
                при максимальной ошибке по исходам ≤ {item.tolerance}
              </p>
              <small>Итог полного прохода</small>
              {item.red && (
                <Values
                  values={Object.fromEntries(
                    Object.entries(item.probabilities).map(([v, P]) => [
                      v,
                      { P, Q: item.red![v], D: item.other![v] },
                    ]),
                  )}
                />
              )}
              <ErrorChart
                history={history.filter(
                  (e): e is RelaxationStep => "iteration" in e,
                )}
                index={index}
              />
            </>
          )}
          {"by_vertex" in item && !("step" in item) && (
            <Values values={item.by_vertex} />
          )}
          {"step" in item && (
            <>
              <p className="my-3">
                Верхняя граница отклонения P от P∞ по всем вершинам{" "}
                {format(item.max_horizon_gap)}
              </p>
              {item.outcomes_by_vertex ? (
                <Values values={item.outcomes_by_vertex} />
              ) : (
                <p>
                  P = {item.P} · Q = {item.Q} · D = {item.D} · Остаток ={" "}
                  {item.timeout}
                </p>
              )}
            </>
          )}
          {"return_probability" in item && <ReturnEstimate estimate={item} />}
          {"abs_error" in item && (
            <p className="my-3">
              Стандартная ошибка P ≈{" "}
              {format(Math.sqrt((item.P * (1 - item.P)) / item.trials))} ·
              Зелёных {item.counts.P} · красных {item.counts.Q} · тупиков{" "}
              {item.counts.D} · по лимиту {item.counts.timeout} · P ={" "}
              {format(item.P)}　Q = {format(item.Q)}　Невозможно ={" "}
              {format(item.D)}　Не успели = {format(item.timeout!)}　Ошибка P ={" "}
              {format(item.abs_error)}
            </p>
          )}
        </>
      )}
      <small className={ui.note}>
        P — попадание в зелёную цель, Q — в красную. «Невозможно» означает
        попадание в чёрную вершину. «Не успели» означает, что лимит шагов
        исчерпан.
      </small>
    </section>
  );
}

function Matrix({
  info: m,
}: {
  info: NonNullable<Extract<Result, { P: number }>["matrix"]>;
}) {
  const bits = m.horizon.toString(2);
  return (
    <div className="mt-2">
      <b>Быстрый горизонт · {m.horizon}</b>
      <p>
        {m.algorithm === "initial"
          ? "Нулевой горизонт. Возвращены начальные условия."
          : m.algorithm === "repeat"
            ? "Последовательное умножение CSR на четыре столбца. Для такого числа вершин и горизонта избегаем заполнения степеней."
            : "Бинарное возведение. Горизонт вне диапазона последовательного режима. H = " +
              bits +
              "₂ = " +
              [...bits]
                .flatMap((b, i) =>
                  b === "1" ? [2 ** (bits.length - 1 - i)] : [],
                )
                .join(" + ") +
              ". К таблице B применяются выбранные степени M."}
      </p>
      <p>
        {m.size} × {m.size} · ненулевых {m.nnz} · возведений в квадрат{" "}
        {m.squares} · умножений на блок {m.blocks} ({4 * m.blocks} векторов) ·{" "}
        {m.seconds.toPrecision(4)} с
      </p>
    </div>
  );
}
