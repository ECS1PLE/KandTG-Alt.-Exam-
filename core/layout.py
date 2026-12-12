from .errors import require


def layout(graph, mode):
    import networkx as nx

    require(0 < len(graph.vertices) <= 200, "SIZE", "Эта раскладка доступна для 1–200 вершин.")
    g = nx.Graph()
    g.add_nodes_from(graph.by_id)
    g.add_edges_from((e.source_id, e.target_id) for e in graph.edges)
    if mode == "spring":
        pos = nx.spring_layout(g, seed=42)
    elif mode == "kamada":
        pos = nx.kamada_kawai_layout(g)
    elif mode == "planar":
        ok, embedding = nx.check_planarity(g)
        require(ok, "NON_PLANAR", "Граф непланарный. Выберите другой вид.")
        pos = nx.planar_layout(embedding)
    elif mode == "iso":
        require(
            graph.dimension == 3 and all(v.coordinates for v in graph.vertices),
            "COORDINATES",
            "Нужны трёхмерные координаты.",
        )
        pos = {}
        for v in graph.vertices:
            x, y, z = v.coordinates
            pos[v.id] = [(x - y) * 0.8660254037844386 + 0.14 * z, 0.5 * (x + y) - 1.12 * z]
    else:
        require(False, "MODE", "Неизвестная раскладка.")
    return {k: list(map(float, xy)) for k, xy in pos.items()}
