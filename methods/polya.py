from random import Random

from .probability import normalize_weights, sampler


def polya_events(graph, parameters, start, history_mode="full", check=None):
    transitions = normalize_weights(graph, absorbing_goals=False)
    choose = sampler(transitions)
    random = Random(parameters["seed"])
    samples = parameters["samples"]
    trajectory = [start] if history_mode == "full" else None
    returns = 0
    for trial in range(1, samples + 1):
        if check and trial % 256 == 0:
            check()
        current = start
        status = "step_limit"
        for step in range(parameters["max_steps"]):
            if check and step % 4096 == 4095:
                check()
            if not transitions[current]:
                status = "dead_end"
                break
            current = choose(current, random.random())
            if trial == 1 and trajectory is not None:
                trajectory.append(current)
            if current == start:
                status = "returned"
                returns += 1
                break
        if trial == 1:
            first_status = status
        if trial == samples or (history_mode != "none" and trial % parameters["batch_size"] == 0):
            estimate = {"trials": trial, "returns": returns, "return_probability": returns / trial}
            if history_mode != "none":
                yield {"event": estimate}
    return {**estimate, "trajectory": trajectory or [], "trajectory_status": first_status}
