import React, { useLayoutEffect, useRef } from "react";
import * as ui from "./ui";

export type Point = [number, number];
export const Placement = React.createContext<{
  points: Map<string, Point>;
  save: (points: Map<string, Point>) => void;
}>({ points: new Map(), save: () => {} });

export function readPoints(value: unknown): Map<string, Point> {
  const points = new Map<string, Point>();
  if (Array.isArray(value)) {
    for (const row of value) {
      if (!Array.isArray(row)) continue;
      const [id, x, y] = row;
      if (
        typeof id === "string" &&
        Number.isFinite(x) &&
        Number.isFinite(y) &&
        x >= 0 &&
        x <= 640 &&
        y >= 0 &&
        y <= 280
      )
        points.set(id, [x, y]);
    }
  }
  return points;
}

export function Zoom({
  value,
  set,
}: {
  value: number;
  set: (x: number) => void;
}) {
  return (
    <div className="inline-flex max-w-full items-center gap-2 rounded-lg border border-[#c2d6d0] bg-white px-2 py-1">
      <button
        type="button"
        className="px-1 text-xl disabled:opacity-40"
        disabled={value <= 1}
        aria-label="Уменьшить"
        onClick={() => set(value - 0.25)}
      >
        −
      </button>
      <input
        type="range"
        min="1"
        max="5"
        step=".25"
        aria-label="Масштаб"
        className="min-w-0 flex-1 cursor-pointer accent-[#196b58] sm:w-44"
        value={value}
        onChange={(e) => set(+e.target.value)}
      />
      <button
        type="button"
        className="px-1 text-xl disabled:opacity-40"
        disabled={value >= 5}
        aria-label="Увеличить"
        onClick={() => set(value + 0.25)}
      >
        +
      </button>
      <span className="w-14 text-right font-semibold tabular-nums">
        {Math.round(value * 100)}%
      </span>
      <button
        type="button"
        className={ui.button + " text-sm"}
        onClick={() => set(1)}
      >
        Вписать
      </button>
    </div>
  );
}

export function Viewport({
  zoom,
  ratio,
  children,
}: {
  zoom: number;
  ratio: number;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const previous = useRef(zoom);
  const pan = useRef<{
    id: number;
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const moved = useRef(false);
  useLayoutEffect(() => {
    const el = box.current!;
    const factor = zoom / previous.current;
    previous.current = zoom;
    if (zoom === 1) el.scrollTo(0, 0);
    else {
      el.scrollLeft =
        (el.scrollLeft + el.clientWidth / 2) * factor - el.clientWidth / 2;
      el.scrollTop =
        (el.scrollTop + el.clientHeight / 2) * factor - el.clientHeight / 2;
    }
  }, [zoom]);
  return (
    <div className="my-3 rounded-xl border border-[#d6e5e0] bg-[#f7faf9] [container-type:inline-size]">
      <div
        ref={box}
        className={
          "overflow-auto rounded-xl" +
          (zoom > 1 ? " cursor-grab active:cursor-grabbing" : "")
        }
        onPointerDownCapture={() => {
          moved.current = false;
        }}
        onPointerDown={(e) => {
          if (
            zoom === 1 ||
            e.button !== 0 ||
            e.pointerType !== "mouse" ||
            (e.target as Element).closest("[data-vertex], [data-edge]")
          )
            return;
          const el = e.currentTarget;
          pan.current = {
            id: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            left: el.scrollLeft,
            top: el.scrollTop,
          };
        }}
        onPointerMove={(e) => {
          const p = pan.current;
          if (!p || p.id !== e.pointerId || !(e.buttons & 1)) return;
          const dx = e.clientX - p.x,
            dy = e.clientY - p.y;
          if (!moved.current && Math.hypot(dx, dy) < 4) return;
          if (!moved.current) e.currentTarget.setPointerCapture(e.pointerId);
          moved.current = true;
          e.currentTarget.scrollTo(p.left - dx, p.top - dy);
        }}
        onPointerLeave={() => {
          if (!moved.current) pan.current = null;
        }}
        onPointerUp={() => {
          pan.current = null;
        }}
        onPointerCancel={() => {
          pan.current = null;
        }}
        onClickCapture={(e) => {
          if (moved.current) e.stopPropagation();
        }}
        style={{ height: "clamp(150px, " + ratio * 100 + "cqw, 56vh)" }}
      >
        <div style={{ width: zoom * 100 + "%", height: zoom * 100 + "%" }}>
          {children}
        </div>
      </div>
    </div>
  );
}
