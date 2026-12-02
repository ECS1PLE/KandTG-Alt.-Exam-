import * as ui from "./ui";
import { useState } from "react";

import type { Edge, Graph, Vertex } from "./types";

type VertexDraft = Vertex & { point: string };
type EdgeDraft = Omit<Edge, "weight"> & { weight: string | number };

interface EditorProps {
  graph: Graph;
  save: (graph: Graph) => void;
  close: () => void;
  pending: boolean;
}

export function Editor({ graph, save, close, pending }: EditorProps) {
  const [vertices, setVertices] = useState(() =>
    graph.vertices.map((v) => ({
      ...v,
      point: (v.coordinates || []).join(" "),
    })),
  );
  const [edges, setEdges] = useState<EdgeDraft[]>(graph.edges);
  const [start, setStart] = useState(graph.start_id);
  const [error, setError] = useState("");
  function vertex(i: number, fields: Partial<VertexDraft>) {
    setVertices(vertices.map((v, j) => (i === j ? { ...v, ...fields } : v)));
  }
  function rename(i: number, id: string) {
    const old = vertices[i].id;
    if (vertices.some((v, j) => i !== j && v.id === id)) {
      setError("Такое имя уже существует.");
      return;
    }
    setError("");
    vertex(i, { id });
    if (start === old) setStart(id);
    setEdges(
      edges.map((e) => ({
        ...e,
        source_id: e.source_id === old ? id : e.source_id,
        target_id: e.target_id === old ? id : e.target_id,
      })),
    );
  }
  function remove(i: number) {
    const id = vertices[i].id;
    setVertices(vertices.filter((_, j) => i !== j));
    setEdges(edges.filter((e) => e.source_id !== id && e.target_id !== id));
    if (start === id) setStart(null);
  }
  function edge(i: number, fields: Partial<EdgeDraft>) {
    setEdges(edges.map((e, j) => (i === j ? { ...e, ...fields } : e)));
  }
  function submit() {
    save({
      ...graph,
      revision: graph.revision + 1,
      start_id: start,
      vertices: vertices.map(({ id, role, point }) => ({
        id,
        role,
        ...(point.trim() && {
          coordinates: point.trim().split(/\s+/).map(Number),
        }),
      })),
      edges: edges.map((e) => ({ ...e, weight: Number(e.weight) })),
    });
  }
  const options = vertices.map((v) => (
    <option key={v.id} value={v.id}>
      {v.id}
    </option>
  ));
  return (
    <fieldset
      className="mt-3 min-w-0 border border-[#b2c2bd] p-3"
      disabled={pending}
    >
      <legend>Редактор графа</legend>
      <h3 className={ui.subheading}>Вершины</h3>
      {vertices.map((v, i) => (
        <div className={ui.controls + " my-[5px]"} key={i}>
          <input
            className={ui.field + " w-40"}
            aria-label="Имя вершины"
            value={v.id}
            onChange={(e) => rename(i, e.target.value)}
          />
          <select
            className={ui.field}
            aria-label="Роль"
            value={v.role}
            onChange={(e) =>
              vertex(i, { role: Number(e.target.value) as Vertex["role"] })
            }
          >
            {["Обычная", "Зелёная", "Красная"].map((name, n) => (
              <option key={n} value={n}>
                {name}
              </option>
            ))}
          </select>
          <input
            className={ui.field + " w-40"}
            aria-label="Координаты через пробел"
            placeholder="Координаты через пробел"
            value={v.point}
            onChange={(e) => vertex(i, { point: e.target.value })}
          />
          <button className={ui.button} onClick={() => remove(i)}>
            Удалить вершину
          </button>
        </div>
      ))}
      <button
        className={ui.button}
        onClick={() => {
          let n = vertices.length;
          while (vertices.some((v) => v.id === "v" + n)) n++;
          setVertices([...vertices, { id: "v" + n, role: 0, point: "" }]);
        }}
      >
        Добавить вершину
      </button>
      <label className={ui.label}>
        Старт{" "}
        <select
          className={ui.field}
          value={start ?? ""}
          onChange={(e) => setStart(e.target.value || null)}
        >
          <option value="">Не задан</option>
          {options}
        </select>
      </label>
      <h3 className={ui.subheading}>Направленные переходы</h3>
      {edges.map((e, i) => (
        <div className={ui.controls + " my-[5px]"} key={i}>
          <select
            className={ui.field}
            aria-label="Откуда"
            value={e.source_id}
            onChange={(v) => edge(i, { source_id: v.target.value })}
          >
            {options}
          </select>{" "}
          →
          <select
            className={ui.field}
            aria-label="Куда"
            value={e.target_id}
            onChange={(v) => edge(i, { target_id: v.target.value })}
          >
            {options}
          </select>
          <input
            className={ui.field + " w-40"}
            aria-label="Вес"
            type="number"
            step="any"
            value={e.weight}
            onChange={(v) => edge(i, { weight: v.target.value })}
          />
          <button
            className={ui.button}
            onClick={() => setEdges(edges.filter((_, j) => i !== j))}
          >
            Удалить переход
          </button>
        </div>
      ))}
      <button
        className={ui.button}
        disabled={vertices.length < 2}
        onClick={() =>
          setEdges([
            ...edges,
            { source_id: vertices[0].id, target_id: vertices[1].id, weight: 1 },
          ])
        }
      >
        Добавить переход
      </button>
      {error && (
        <p className="my-3" role="alert">
          {error}
        </p>
      )}
      <footer className={ui.controls + " mt-3"}>
        <button className={ui.button} onClick={submit}>
          Проверить и применить
        </button>{" "}
        <button className={ui.button} onClick={close}>
          Отмена
        </button>
      </footer>
    </fieldset>
  );
}
