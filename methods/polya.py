from random import Random

from .probability import normalize_weights, sample_target


def walk(transitions, start, max_steps, random, trajectory=None):
    current = start
    for _ in range(max_steps):
        outgoing = transitions[current]
        if not outgoing:
            return 'dead_end'
        current = sample_target(outgoing, random.random())
        if trajectory is not None:
            trajectory.append(current)
        if current == start:
            return 'returned'
    return 'step_limit'


def polya_events(graph, parameters, start, history_mode='full'):
    transitions = normalize_weights(graph, absorbing_goals=False)
    random = Random(parameters['seed'])
    max_steps = parameters['max_steps']
    samples = parameters['samples']
    batch_size = parameters['batch_size']
    trajectory = [start]
    trajectory_status = walk(transitions, start, max_steps, random, trajectory)
    returns = int(trajectory_status == 'returned')
    for trial in range(1, samples + 1):
        if trial > 1:
            returns += walk(transitions, start, max_steps, random) == 'returned'
        if trial % batch_size == 0 or trial == samples:
            estimate = {'trials': trial, 'returns': returns, 'return_probability': returns / trial}
            if history_mode != "none":
                yield {'event': estimate}
    return {**estimate, 'trajectory': trajectory, 'trajectory_status': trajectory_status}
