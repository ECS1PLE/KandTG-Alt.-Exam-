import * as ui from "./ui";
import type {
  Outcomes,
  Probabilities,
  RelaxationStep,
  Result,
  Step,
} from "./types";

const outcomes = ["P", "Q", "U"] as const;

const format = (value: number) => Number(value.toPrecision(8)).toString();

function Values({
  values,
}: {
  values: Probabilities | Record<string, Outcomes>;
}) {
  const multiple = typeof Object.values(values)[0] === "object";
  const columns = multiple ? outcomes : (["P"] as const);
  return (
    <table className="w-full border-collapse text-left tabular-nums [&_td]:border-b [&_td]:px-2.5 [&_td]:py-1 [&_th]:border-b [&_th]:px-2.5 [&_th]:py-1">
      <thead>
        <tr>
          <th>Вершина</th>
          {columns.map((k) => (
            <th key={k}>{k}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Object.entries(values).map(([id, v]) => (
          <tr key={id}>
            <td>{id}</td>
            {columns.map((k) => (
              <td key={k}>{format(typeof v === "number" ? v : v[k])}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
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
  const max = history.reduce((m, e) => Math.max(m, e.max_abs_error), 0);
  const x = (e: RelaxationStep) =>
    left + (width * e.iteration) / (history[history.length - 1].iteration || 1);
  const y = (e: RelaxationStep) =>
    top + height * (1 - e.max_abs_error / (max || 1));
  return (
    <figure className="my-[18px]">
      <figcaption className="font-semibold">
        Максимальное абсолютное отклонение по вершинам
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
          {history[history.length - 1].iteration}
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

interface ResultsProps {
  history: Step[];
  index: number;
  select: (index: number) => void;
  result?: Result;
  start: string | null;
}

export function Results({
  history,
  index,
  select,
  result,
  start,
}: ResultsProps) {
  const item = history[index];
  return (
    <section className={ui.panel}>
      <h2 className={ui.heading}>Результаты</h2>
      {result && (
        <div className="mb-3 rounded-lg bg-[#eaf5ee] p-3.5">
          <h3 className={ui.subheading}>Итог для старта {start}</h3>
          <strong>
            {("Q" in result
              ? outcomes.map((k) => k + " = " + format(result[k]))
              : ["P = " + format(result.P)]
            ).join("　")}
          </strong>
          {"converged" in result && (
            <p className="my-3">
              {result.converged
                ? "Достигнута точность"
                : "Достигнут лимит итераций"}{" "}
              · проходов {result.iterations}
            </p>
          )}
          {!item && "probabilities" in result && (
            <Values values={result.probabilities} />
          )}
        </div>
      )}
      {item && (
        <>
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
          <h3 className={ui.subheading}>
            {"iteration" in item
              ? "Итерация " + item.iteration
              : "step" in item
                ? "Шаг " + item.step
                : "Испытаний " + item.trials}
          </h3>
          {"probabilities" in item && (
            <>
              <p className="my-3">
                Отклонение от эталона {format(item.max_abs_error)}
              </p>
              <Values values={item.probabilities} />
              <ErrorChart
                history={history.filter(
                  (e): e is RelaxationStep => "iteration" in e,
                )}
                index={index}
              />
            </>
          )}
          {"by_vertex" in item && <Values values={item.by_vertex} />}
          {"trials" in item && (
            <p className="my-3">
              P = {format(item.P)}　Q = {format(item.Q)}　U = {format(item.U)}
            </p>
          )}
        </>
      )}
      <small className={ui.note}>
        P — попадание в зелёную цель, Q — в красную, U — без попадания.
      </small>
    </section>
  );
}
