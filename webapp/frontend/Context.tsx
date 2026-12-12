import { useState } from "react";
import * as ui from "./ui";
import type { Graph, Vertex } from "./types";
export type Menu = { vertex?: string; edge?: number; point?: number[] };
export function Context({
  graph: g,
  menu,
  apply,
  close,
  start,
}: {
  graph: Graph;
  menu: Menu;
  apply: (v: Graph) => void;
  close: () => void;
  start: (id: string) => void;
}) {
  const v = g.vertices.find((v) => v.id === menu.vertex);
  const edge = menu.edge === undefined ? undefined : g.edges[menu.edge];
  let i = 0;
  const names = new Set(g.vertices.map((v) => v.id));
  while (names.has("v" + i)) i++;
  const [id, setId] = useState(v?.id ?? "v" + i);
  const [point, setPoint] = useState(
    (v?.coordinates ?? menu.point ?? []).join(" "),
  );
  const [role, setRole] = useState(v?.role ?? 0);
  const [weight, setWeight] = useState(String(edge?.weight ?? 1));
  const [error, setError] = useState("");
  const related = g.edges.filter(
    (e) => e.source_id === v?.id || e.target_id === v?.id,
  );
  function vertex() {
    const coords = point.trim()
      ? point.trim().split(/\s+/).map(Number)
      : undefined;
    if (!id.trim() || g.vertices.some((x) => x !== v && x.id === id))
      return setError("Укажите свободное имя");
    if (
      (coords &&
        (coords.length !== g.dimension || !coords.every(Number.isFinite))) ||
      (!coords && g.kind === "lattice") ||
      (!v && g.dimension === 3 && coords?.length !== 3)
    )
      return setError("Укажите все координаты, включая z для 3D");
    const next: Vertex = { id, role, coordinates: coords };
    const rename = (s: string) => (s === v?.id ? id : s);
    apply({
      ...g,
      start_id: g.start_id ? rename(g.start_id) : null,
      vertices: v
        ? g.vertices.map((x) => (x === v ? next : x))
        : [...g.vertices, next],
      edges: g.edges.map((e) => ({
        ...e,
        source_id: rename(e.source_id),
        target_id: rename(e.target_id),
      })),
    });
  }
  function transition(mode: string) {
    if (!edge) return;
    const edges = g.edges.filter((e) => e !== edge);
    const reverse = {
      source_id: edge.target_id,
      target_id: edge.source_id,
      weight: +weight,
    };
    if (mode !== "delete") {
      if (!(+weight > 0 && Number.isFinite(+weight)))
        return setError("Нужен положительный вес");
      if (mode !== "reverse")
        edges.splice(menu.edge!, 0, { ...edge, weight: +weight });
      if (mode === "reverse" || mode === "both") {
        if (
          edges.some(
            (e) =>
              e.source_id === reverse.source_id &&
              e.target_id === reverse.target_id,
          )
        )
          return setError("Обратный переход уже существует");
        edges.push(reverse);
      }
    }
    apply({ ...g, edges });
  }
  return (
    <div
      role="dialog"
      className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[420px] max-w-[94vw] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl border bg-white p-5 shadow-xl"
    >
      <h3 className={ui.subheading}>
        {edge
          ? edge.source_id + " → " + edge.target_id
          : v
            ? "Вершина " + v.id
            : "Новая вершина"}
      </h3>
      <div className={ui.controls}>
        {edge ? (
          <>
            <label className={ui.label}>
              Новый вес
              <input
                className={ui.field}
                type="number"
                step="any"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
              />
            </label>
            {[
              "Изменить вес",
              "Развернуть",
              "Добавить обратный",
              "Удалить переход",
            ].map((label, i) => (
              <button
                className={ui.button}
                key={label}
                onClick={() =>
                  transition(["weight", "reverse", "both", "delete"][i])
                }
              >
                {label}
              </button>
            ))}
          </>
        ) : (
          <>
            <label className={ui.label}>
              Идентификатор
              <input
                className={ui.field}
                value={id}
                onChange={(e) => setId(e.target.value)}
              />
            </label>
            <label className={ui.label}>
              Координаты ({g.dimension}D)
              <input
                className={ui.field}
                value={point}
                onChange={(e) => setPoint(e.target.value)}
              />
            </label>
            <label className={ui.label}>
              Тип
              <select
                className={ui.field}
                value={role}
                onChange={(e) => setRole(+e.target.value as Vertex["role"])}
              >
                <option value="0">Обычная</option>
                <option value="1">Зелёная цель</option>
                <option value="2">Красная цель</option>
              </select>
            </label>
            <button className={ui.primary} onClick={vertex}>
              {v ? "Применить" : "Создать вершину"}
            </button>
            {v && (
              <>
                <button
                  className={ui.button}
                  onClick={() => apply({ ...g, start_id: v.id })}
                >
                  Сделать стартовой
                </button>
                <button className={ui.button} onClick={() => start(v.id)}>
                  Начать переход
                </button>
                <button
                  className={ui.button}
                  onClick={() => {
                    if (
                      related.length < 5 ||
                      confirm(
                        "Удалить также переходы (" + related.length + ")?",
                      )
                    )
                      apply({
                        ...g,
                        start_id: g.start_id === v.id ? null : g.start_id,
                        vertices: g.vertices.filter((x) => x !== v),
                        edges: g.edges.filter(
                          (e) => e.source_id !== v.id && e.target_id !== v.id,
                        ),
                      });
                  }}
                >
                  Удалить вершину
                </button>
                <details>
                  <summary>Входящие и исходящие ({related.length})</summary>
                  {related.map((e, i) => (
                    <p key={i}>
                      {e.source_id} → {e.target_id} · вес {e.weight}
                    </p>
                  ))}
                </details>
              </>
            )}
          </>
        )}
        <button className={ui.button} onClick={close}>
          Закрыть
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
