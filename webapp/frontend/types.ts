export type Method = "exact" | "relaxation" | "monte_carlo" | "finite_horizon";

export interface Vertex {
  id: string;
  role: 0 | 1 | 2;
  coordinates?: number[];
}

export interface Edge {
  source_id: string;
  target_id: string;
  weight: number;
}

export interface Graph {
  dimension: number;
  kind: "graph" | "lattice";
  revision: number;
  start_id: string | null;
  vertices: Vertex[];
  edges: Edge[];
}

export interface GraphDocument {
  schema_version: 1;
  graph: Graph;
  run?: Record<string, unknown>;
  view?: Record<string, unknown>;
}

export type DocumentResponse = { document: GraphDocument };
export type Probabilities = Record<string, number>;
export type Outcomes = { P: number; Q: number; U: number };

export interface RelaxationStep {
  iteration: number;
  probabilities: Probabilities;
  max_abs_error: number;
  max_delta: number;
}

export type Step =
  | RelaxationStep
  | { step: number; by_vertex: Record<string, Outcomes> }
  | (Outcomes & { trials: number });

export type Result =
  | { P: number; probabilities: Probabilities }
  | {
      P: number;
      probabilities: Probabilities;
      reference: Probabilities;
      converged: boolean;
      iterations: number;
      max_abs_error: number;
    }
  | (Outcomes & { by_vertex: Record<string, Outcomes> })
  | (Outcomes & {
      trials: number;
      counts: Outcomes;
      finite_horizon_P: number;
      abs_error: number;
    });

export interface Completed {
  method: Method;
  start_id: string;
  graph_revision: number;
  parameters: Record<string, number>;
  result: Result;
}

export type StreamMessage =
  | { event: Step }
  | { completed: Completed }
  | { error: ApiError };
export interface ApiError {
  path?: string;
  message: string;
}

export interface CalculationRequest {
  document: GraphDocument;
  method: Method;
  parameters: Record<string, number | null>;
}
