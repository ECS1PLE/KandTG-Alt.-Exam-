import csv
from pathlib import Path

import matplotlib

matplotlib.use('Agg')
import matplotlib.pyplot as plt

from methods.solvers import solve
from storage.json_io import load_document

folder = Path(__file__).resolve().parent
graph, _ = load_document(folder.parents[1] / 'examples' / 'example1_line5.json')
reference = solve(graph, 'exact')['result']['probabilities']
series = solve(graph, 'relaxation', {'tolerance': 1e-6, 'max_iterations': 100})
vertices = list(reference)
rows = []
for event in series['history']:
    values = event['probabilities']
    error = max(abs(values[key] - reference[key]) for key in vertices)
    assert error == event['max_abs_error']
    rows.append([event['iteration'], error, *[values[key] for key in vertices]])

with (folder / 'iterations.csv').open('w', newline='', encoding='utf-8') as stream:
    writer = csv.writer(stream)
    writer.writerow(['iteration', 'max_abs_error', *['P_'+v for v in vertices]])
    writer.writerows(rows)

with (folder / 'reference.csv').open('w', newline='', encoding='utf-8') as stream:
    writer = csv.writer(stream)
    writer.writerow(['vertex', 'P'])
    writer.writerows(reference.items())

fig, ax = plt.subplots(figsize=(7.5, 4), layout='constrained')
ax.semilogy([r[0] for r in rows], [r[1] for r in rows], 'o-', color='#176e5c', markersize=4)
ax.set(xlabel='Номер итерации', ylabel='Максимальное абсолютное отклонение',
       title='Релаксация на отрезке из пяти вершин')
ax.grid(alpha=0.25)
fig.savefig(folder / 'convergence.png', dpi=180)
