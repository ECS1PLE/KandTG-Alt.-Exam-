import { Placement, readPoints } from "./Viewport";
import { replay } from "./replay";
import { expand } from "./frames";
import { Lattice } from "./Lattice";
import * as ui from "./ui";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { json, events, describe, download } from "./api";
import { Editor } from "./Editor";
import { GraphPanel } from "./Graph";
import { Results } from "./Results";
import type {
  Classes,
  ReachClass,
  Parameters,
  Completed,
  DocumentResponse,
  GraphDocument,
  Method,
  Step,
} from "./types";

const settings = <T,>(id: string): T =>
  JSON.parse(document.getElementById(id)!.textContent!);
const defaults = settings<Record<Method, Parameters>>("defaults"),
  labels = settings<Record<string, string>>("labels");
const classNames = settings<Record<ReachClass, string>>("class-names");
const methods: Record<Method, string> = {
  exact: "Эталонный расчёт",
  relaxation: "Последовательная релаксация",
  monte_carlo: "Монте-Карло",
  finite_horizon: "Конечный горизонт",
  poya: "Эксперимент Пойа",
};
interface Output {
  history: Step[];
  index: number | null;
  run: (Completed & { history: Step[] }) | null;
}

const empty: Output = { history: [], index: null, run: null };

function App() {
  const [lattice, setLattice] = useState(false);
  const [names, setNames] = useState<string[]>([]);
  const [file, setFile] = useState("example1_line5.json");
  const [doc, setDoc] = useState<GraphDocument | null>(null);
  const [classes, setClasses] = useState<Classes>({});
  const [expanded, setExpanded] = useState(false);
  const [raw, setRaw] = useState("");
  const [dirty, setDirty] = useState(false);
  const [archived, setArchived] = useState<GraphDocument["run"]>(undefined);
  const [detail, setDetail] = useState("full");
  const [editor, setEditor] = useState(false);
  const [method, setMethod] = useState<Method>("exact");
  const [params, setParams] = useState<
    Record<string, string | number | boolean | null>
  >({});
  const [output, setOutput] = useState(empty);
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  const [graphKey, setGraphKey] = useState(0);
  const active = useRef<AbortController | null>(null);
  const graph = doc?.graph;
  useEffect(() => {
    json<{ examples: string[] }>("/api/examples/")
      .then((data) => setNames(data.examples))
      .catch((e) => setStatus(e instanceof Error ? e.message : String(e)));
    return () => active.current?.abort();
  }, []);

  const past = useRef<GraphDocument[]>([]);
  const future = useRef<GraphDocument[]>([]);
  const blocked = pending || dirty || editor || lattice;
  function edit(
    next: GraphDocument["graph"],
    direction: "edit" | "undo" | "redo" = "edit",
  ) {
    if (!doc || pending) return;
    action(
      async (signal) => {
        const data = await validate(
          { ...doc, graph: { ...next, revision: doc.graph.revision + 1 } },
          signal,
        );
        if (signal.aborted) return;
        if (direction === "undo") past.current.pop();
        if (direction === "redo") future.current.pop();
        if (direction === "edit") future.current = [];
        const stack = direction === "undo" ? future.current : past.current;
        stack.push(doc);
        if (stack.length > 30) stack.shift();
        setClasses(data.classes);
        apply({ ...doc, graph: data.document.graph });
      },
      "Проверка изменения…",
      false,
    );
  }
  function restore(redo: boolean) {
    const value = (redo ? future : past).current.at(-1);
    if (!blocked && value) edit(value.graph, redo ? "redo" : "undo");
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        blocked ||
        !(e.ctrlKey || e.metaKey) ||
        e.altKey ||
        e.repeat ||
        (e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,select,[contenteditable]"))
      )
        return;
      if (e.code === "KeyZ" || e.code === "KeyY") {
        e.preventDefault();
        restore(e.shiftKey || e.code === "KeyY");
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function reset() {
    active.current?.abort();
    active.current = null;
    setArchived(undefined);
    setOutput(empty);
    setPending(false);
    setStatus("");
  }
  async function action(
    work: (signal: AbortSignal) => Promise<void>,
    message: string,
    clear = true,
  ) {
    if (clear) reset();
    else active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setStatus(message);
    try {
      await work(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted)
        setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      if (active.current === controller) setPending(false);
    }
  }
  function apply(document: GraphDocument) {
    const { run, ...snapshot } = document;
    const saved = replay(document, defaults);
    setArchived(saved ? undefined : run);
    setOutput(saved?.output ?? empty);
    if (saved) {
      setMethod(saved.output.run.method);
      setParams(saved.output.run.parameters);
    }
    setDirty(false);
    setDetail(
      saved?.detail ?? (snapshot.graph.vertices.length > 500 ? "none" : "full"),
    );
    setDoc(snapshot);
    setGraphKey((k) => k + 1);
    setRaw(expanded ? JSON.stringify(snapshot, null, 2) : "");
    setEditor(false);
    setStatus(
      saved
        ? "Граф загружен. Расчёт восстановлен из файла. " +
            (saved.output.history.length
              ? "Кадров: " + saved.output.history.length
              : "В файле нет пошаговой истории.")
        : run
          ? "Граф загружен. Расчёт не подходит для воспроизведения. Доступен исходный JSON."
          : "Граф загружен.",
    );
  }
  function load(read: (signal: AbortSignal) => Promise<DocumentResponse>) {
    action(
      async (signal) => {
        const data = await read(signal);
        if (!signal.aborted) {
          setClasses(data.classes);
          past.current = [];
          future.current = [];
          apply(data.document);
        }
      },
      "Проверка графа…",
      false,
    );
  }
  function validate(data: unknown, signal: AbortSignal) {
    return json<DocumentResponse>("/api/graph/validate/", data, signal);
  }
  function calculate() {
    if (!doc) return;
    action(async (signal) => {
      const history: Step[] = [];
      if (Object.values(params).some((value) => value === ""))
        throw new Error("Заполните числовые параметры расчёта.");
      const parameters = Object.fromEntries(
        Object.entries(params).map(([k, v]) => [
          k,
          v === null || typeof v === "boolean" ? v : Number(v),
        ]),
      );
      const frames = Number(
        parameters.T ??
          parameters.max_iterations ??
          Math.ceil(Number(parameters.samples) / Number(parameters.batch_size)),
      );
      if (
        detail !== "none" &&
        !parameters.fast &&
        (frames > 50000 ||
          (detail === "full" &&
            ["relaxation", "finite_horizon"].includes(method) &&
            frames * doc.graph.vertices.length > 200000)) &&
        !window.confirm(
          "Возможен большой объём истории. Для экономии памяти выберите сводку или отключите историю. Продолжить?",
        )
      ) {
        setStatus("Отменено");
        return;
      }
      let lastPaint = -Infinity;
      for await (const message of events(
        {
          document: doc,
          method,
          parameters,
          history_mode: detail,
          compact: true,
          packed: true,
        },
        signal,
      )) {
        if (signal.aborted) return;
        if ("heartbeat" in message) continue;
        if ("error" in message) throw new Error(describe(message.error));
        if ("completed" in message) {
          setOutput((previous) => ({
            ...previous,
            history,
            run: { ...message.completed, history },
          }));
          setStatus("Расчёт завершён.");
          return;
        }
        history.push(message.event);
        const now = performance.now();
        if (now - lastPaint >= 60) {
          lastPaint = now;
          setStatus("Идёт расчёт · получено кадров " + history.length);
        }
      }
      throw new Error("Сервер завершил поток до получения результата.");
    }, "Идёт расчёт…");
  }
  const exportRun = output.run ?? archived;
  const result = output.run?.result;
  const trajectory =
    result && "trajectory" in result ? result.trajectory : undefined;
  function save() {
    action(
      async (signal) => {
        const data = await json(
          "/api/graph/export/",
          output.run && doc
            ? {
                ...doc,
                run: {
                  ...output.run,
                  history_mode: detail,
                  selected_index: output.index,
                  history: output.history.map((s) => expand(s, doc.graph)),
                },
              }
            : exportRun
              ? { ...doc, run: exportRun }
              : doc,
          signal,
        );
        if (!signal.aborted) {
          download(data);
          setStatus("JSON сохранён.");
        }
      },
      "Экспорт…",
      false,
    );
  }
  return (
    <Placement.Provider
      value={{
        points: readPoints(doc?.view?.positions2d),
        save: (points) => {
          if (!doc || blocked) return;
          const positions2d = [...points].map(([id, xy]) => [id, ...xy]);
          const next = { ...doc, view: { ...doc.view, positions2d } };
          setDoc(next);
          if (expanded) setRaw(JSON.stringify(next, null, 2));
        },
      }}
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[clamp(28px,3vw,42px)] font-bold leading-tight tracking-[-0.05em]">
          Графы и вероятности
        </h1>
        <div className={ui.controls}>
          <button
            className={lattice ? ui.button : ui.primary}
            onClick={() => setLattice(false)}
          >
            Произвольный граф
          </button>
          <button
            className={lattice ? ui.primary : ui.button}
            onClick={() => {
              setLattice(true);
              if (pending) reset();
            }}
          >
            Эксперимент Пойа · бесконечная решётка
          </button>
        </div>
      </header>
      {lattice ? (
        <Lattice />
      ) : (
        <>
          <section className={ui.panel}>
            <h2 className={ui.heading}>Исходный граф</h2>
            <div className={ui.controls}>
              <label className={ui.label}>
                Пример
                <select
                  className={ui.field}
                  value={file}
                  onChange={(e) => setFile(e.target.value)}
                >
                  {names.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <button
                className={ui.button}
                onClick={() =>
                  load((s) =>
                    json<DocumentResponse>(
                      "/api/examples/" + encodeURIComponent(file) + "/",
                      undefined,
                      s,
                    ),
                  )
                }
              >
                Открыть пример
              </button>
              <label className={ui.label}>
                Загрузить файл
                <input
                  className={ui.field + " w-64"}
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f)
                      load(async (s) =>
                        validate(JSON.parse(await f.text()), s),
                      );
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            <details
              className="mt-3"
              onToggle={(e) => {
                const open = e.currentTarget.open;
                setExpanded(open);
                if (!dirty)
                  setRaw(open && doc ? JSON.stringify(doc, null, 2) : "");
              }}
            >
              <summary className="cursor-pointer">Вставить JSON</summary>
              <textarea
                className={ui.textarea}
                aria-label="JSON документа"
                value={raw}
                onChange={(e) => {
                  reset();
                  setDirty(true);
                  setRaw(e.target.value);
                  setStatus("Примените JSON, чтобы запустить расчёт.");
                }}
              />
              {dirty && doc && (
                <button className={ui.button} onClick={() => apply(doc)}>
                  Отменить ввод JSON
                </button>
              )}
              <button
                className={ui.button}
                onClick={() => load((s) => validate(JSON.parse(raw), s))}
              >
                Применить JSON
              </button>
            </details>
            {archived && (
              <details className="mt-3">
                <summary className="cursor-pointer">
                  Сохранённый расчёт из файла
                </summary>
                <pre className={ui.pre}>
                  {JSON.stringify(archived, null, 2)}
                </pre>
              </details>
            )}
            {graph && (
              <>
                <div className="mt-3 flex flex-wrap gap-x-4">
                  <span>Вершин {graph.vertices.length}</span>
                  <span>Переходов {graph.edges.length}</span>
                  <span>Старт {graph.start_id ?? "не выбран"}</span>
                </div>
                <div className={ui.controls + " my-2"}>
                  <button
                    className={ui.button}
                    disabled={blocked || !past.current.length}
                    onClick={() => restore(false)}
                  >
                    Отменить · Ctrl+Z
                  </button>
                  <button
                    className={ui.button}
                    disabled={blocked || !future.current.length}
                    onClick={() => restore(true)}
                  >
                    Повторить · Ctrl+Y
                  </button>
                </div>
                {(graph.vertices.length > 500 || graph.edges.length > 2000) &&
                !(
                  graph.dimension === 3 &&
                  graph.vertices.length <= 1000 &&
                  graph.vertices.every((v) => v.coordinates)
                ) ? (
                  <p className={ui.note}>
                    Большой граф · расчёт без отрисовки. Для редактирования
                    используйте JSON.
                  </p>
                ) : (
                  <>
                    <GraphPanel
                      change={
                        pending || dirty || editor ? undefined : (g) => edit(g)
                      }
                      key={graphKey}
                      graph={graph}
                      classes={classes}
                      classNames={classNames}
                      trajectory={trajectory}
                    />
                    {graph.vertices.length > 500 ? null : editor ? (
                      <Editor
                        graph={graph}
                        close={() => {
                          setEditor(false);
                          setStatus("");
                        }}
                        pending={pending}
                        save={(g) => edit(g)}
                      />
                    ) : (
                      <button
                        className={ui.button}
                        disabled={pending}
                        onClick={() => setEditor(true)}
                      >
                        Редактировать граф
                      </button>
                    )}
                  </>
                )}
              </>
            )}
          </section>
          {doc && graph && !editor && !dirty && (
            <section className={ui.panel}>
              <h2 className={ui.heading}>Расчёт</h2>
              <div className={ui.controls}>
                <label className={ui.label}>
                  Старт
                  {graph.vertices.length > 500 ? (
                    <input
                      key={graphKey}
                      aria-label="Старт"
                      className={ui.field}
                      defaultValue={graph.start_id ?? ""}
                      onBlur={(e) => {
                        const id = e.target.value;
                        if (id === graph.start_id) return;
                        if (!graph.vertices.some((v) => v.id === id)) {
                          setStatus("Неизвестная вершина");
                          e.target.value = graph.start_id ?? "";
                          return;
                        }
                        edit({ ...graph, start_id: id });
                      }}
                    />
                  ) : (
                    <select
                      className={ui.field}
                      aria-label="Старт"
                      value={graph.start_id ?? ""}
                      onChange={(e) => {
                        edit({ ...graph, start_id: e.target.value });
                      }}
                    >
                      <option disabled value="">
                        Выберите вершину
                      </option>
                      {graph.vertices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.id}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
                <label className={ui.label}>
                  Метод
                  <select
                    className={ui.field}
                    aria-label="Метод"
                    value={method}
                    onChange={(e) => {
                      reset();
                      const selected = e.target.value as Method;
                      setMethod(selected);
                      setParams(defaults[selected]);
                    }}
                  >
                    {Object.entries(methods).map(([id, name]) => (
                      <option value={id} key={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={ui.label}>
                  История
                  <select
                    aria-label="История"
                    className={ui.field}
                    value={detail}
                    onChange={(e) => {
                      reset();
                      setDetail(e.target.value);
                    }}
                  >
                    <option value="full">Полная</option>
                    <option value="summary">Сводка</option>
                    <option value="none">Не сохранять</option>
                  </select>
                </label>
                {method === "finite_horizon" && (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={params.fast === true}
                      onChange={(e) => {
                        reset();
                        setParams({ ...params, fast: e.target.checked });
                      }}
                    />
                    Быстрый расчёт без истории шагов
                  </label>
                )}
                {method === "monte_carlo" && (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={params.max_steps === null}
                      onChange={(e) => {
                        reset();
                        setParams({
                          ...params,
                          max_steps: e.target.checked
                            ? null
                            : defaults.monte_carlo.max_steps,
                        });
                      }}
                    />
                    Без лимита шагов
                  </label>
                )}
                {Object.keys(defaults[method])
                  .filter((k) => k !== "fast" && params[k] !== null)
                  .map((k) => (
                    <label className={ui.label} key={k}>
                      {labels[k]}
                      <input
                        className={ui.field + " w-40"}
                        type="number"
                        step={k === "tolerance" ? "any" : "1"}
                        value={String(params[k] ?? "")}
                        onChange={(e) => {
                          reset();
                          setParams({ ...params, [k]: e.target.value });
                        }}
                      />
                    </label>
                  ))}
              </div>
              {method === "poya" && (
                <p className={ui.note + " mt-3"}>
                  Оценка возврата в старт за заданное число шагов. Переходы
                  учитывают веса рёбер. Цвет цели не останавливает блуждание.
                </p>
              )}
              <footer className={ui.controls + " mt-3"}>
                <button
                  className={ui.primary}
                  disabled={pending || graph.start_id === null}
                  onClick={calculate}
                >
                  Рассчитать
                </button>
                {pending && (
                  <button
                    className={ui.button}
                    onClick={() => {
                      reset();
                      setStatus("Остановлено пользователем");
                    }}
                  >
                    Остановить расчёт
                  </button>
                )}
                <button className={ui.button} disabled={pending} onClick={save}>
                  Сохранить {exportRun ? "граф и расчёт" : "граф"}
                </button>
              </footer>
            </section>
          )}
          <p className="my-3" role="status">
            {status}
          </p>
          {graph && !editor && (output.run || output.history.length > 0) && (
            <Results
              key={graphKey}
              graph={graph}
              classes={classes}
              classNames={classNames}
              history={output.history}
              selectedIndex={output.index}
              select={(index) =>
                setOutput((previous) => ({ ...previous, index }))
              }
              result={result}
              start={graph.start_id}
            />
          )}
        </>
      )}
    </Placement.Provider>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
