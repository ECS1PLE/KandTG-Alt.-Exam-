export type Method =
  "exact" | "relaxation" | "monte_carlo" | "finite_horizon" | "polya";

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

export type ReachClass = "green_only" | "red_only" | "black" | "fork";
export type Classes = Record<string, ReachClass>;
export type DocumentResponse = { document: GraphDocument; classes: Classes };
export type Parameters = Record<string, number | boolean | null>;
export type Probabilities = Record<string, number>;
export type Outcomes = { P: number; Q: number; D: number; timeout?: number };
export type VertexValues = Record<string, Outcomes>;

export interface RelaxationStep {
  limit: number;
  max_delta_q: number;
  frame?: number[];
  other?: Probabilities;
  red?: Probabilities;
  order?: string[];
  tolerance: number;
  iteration: number;
  probabilities: Probabilities;
  max_abs_error: number;
  max_outcome_error: number;
  max_delta: number;
}

export interface PolyaEstimate {
  trials: number;
  returns: number;
  return_probability: number;
}

export interface PolyaResult extends PolyaEstimate {
  trajectory: string[];
  trajectory_status: "returned" | "dead_end" | "step_limit";
}

export type Step =
  | RelaxationStep
  | PolyaEstimate
  | { stage: "system"; unknowns: number; probabilities: Probabilities }
  | { stage: "solution"; by_vertex: VertexValues }
  | {
      P?: number;
      Q?: number;
      D?: number;
      timeout?: number;
      frame?: number[];
      step: number;
      outcomes_by_vertex: VertexValues;
      max_horizon_gap: number;
    }
  | (Outcomes & {
      trials: number;
      abs_error: number;
      counts: Probabilities;
      demos?: {
        trial: number;
        draws: number[];
        route: string[];
        steps: number;
        outcome: string;
      }[];
      route?: string[];
      truncated?: boolean;
    });

export type Result =
  | PolyaResult
  | (Outcomes & {
      outcomes_by_vertex?: VertexValues;
      no_unknowns?: boolean;
      matrix?: {
        algorithm: string;
        size: number;
        nnz: number;
        horizon: number;
        squares: number;
        blocks: number;
        seconds: number;
      };
      converged?: boolean;
      iterations?: number;
      abs_error?: number;
    });

export interface Completed {
  method: Method;
  start_id: string;
  graph_revision: number;
  parameters: Parameters;
  result: Result;
}

export type StreamMessage =
  | { heartbeat: true }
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
  parameters: Parameters;
  history_mode?: string;
  packed?: boolean;
  compact?: boolean;
}
