import type { ApiError, CalculationRequest, StreamMessage } from "./types";

const headers = {
  "Content-Type": "application/json",
  "X-CSRFToken": document.querySelector<HTMLInputElement>(
    "[name=csrfmiddlewaretoken]",
  )!.value,
};

export function describe(error: ApiError) {
  return [error.path, error.message].filter(Boolean).join(" · ");
}

async function request(url: string, data?: unknown, signal?: AbortSignal) {
  const options =
    data === undefined
      ? { signal }
      : {
          method: "POST",
          headers,
          body: JSON.stringify(data),
          signal,
        };
  const response = await fetch(url, options);
  if (!response.ok) {
    const body = await response.json();
    throw new Error(describe(body.error));
  }
  return response;
}

export async function json<T = unknown>(
  url: string,
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return (await request(url, data, signal)).json();
}

export async function* events(
  data: CalculationRequest,
  signal: AbortSignal,
): AsyncGenerator<StreamMessage> {
  yield* stream<StreamMessage>("/api/run/events/", data, signal);
}

export async function* stream<T>(
  url: string,
  data: unknown,
  signal: AbortSignal,
): AsyncGenerator<T> {
  const response = await request(url, data, signal);
  const reader = response
    .body!.pipeThrough(new TextDecoderStream())
    .getReader();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (buffer + value).split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) yield JSON.parse(line);
    }
    if (buffer) throw new Error("Поток событий оборвался.");
  } finally {
    reader.releaseLock();
  }
}

export function download(data: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "граф-результат.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
