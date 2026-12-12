from core.errors import require


def convert_run(run, ids, vertex_id):
    keys = {str(old): str(new) for old, new in ids.items()}

    def convert_values(values):
        converted = values.copy()
        for field in ('other', 'red', 'probabilities', 'by_vertex', 'reference', 'outcomes_by_vertex'):
            if field in converted:
                converted[field] = {keys[key]: value for key, value in values[field].items()}
        for field in ('order', 'route'):
            if field in values:
                converted[field] = [vertex_id(key) for key in values[field]]
        if 'demos' in values:
            converted['demos'] = [{**demo,'route':[vertex_id(v) for v in demo['route']]} for demo in values['demos']]
        return converted

    converted = run.copy()
    if 'start_id' in run:
        converted['start_id'] = vertex_id(run['start_id'])
    if 'result' in run:
        converted['result'] = convert_values(run['result'])
        if run.get('method') == 'polya' and 'trajectory' in run['result']:
            trajectory = run['result']['trajectory']
            require(isinstance(trajectory, list),
                    'INVALID_FORMAT', 'Траектория должна содержать ID вершин.', 'run.result.trajectory')
            converted['result']['trajectory'] = [vertex_id(key) for key in trajectory]
    if 'history' in run:
        converted['history'] = [convert_values(event) for event in run['history']]
    return converted


def convert_document(document, *, loading):
    graph = document['graph']
    vertices = []
    ids = {}
    for number, vertex in enumerate(graph['vertices']):
        old = vertex['id']
        if loading:
            require(type(old) is int and old >= 0, 'INVALID_ID', 'Нужен целый числовой ID.', 'graph.vertices')
            new = vertex.get('name', str(old))
            fields = {}
        else:
            new = number
            fields = {'name': old}
        require(old not in ids, 'DUPLICATE_ID', 'Повторяющийся ID вершины.', 'graph.vertices')
        ids[old] = new
        vertices.append({**vertex, 'id': new, **fields})

    def vertex_id(value):
        if loading:
            require(type(value) is int, 'INVALID_ID', 'Ссылка должна быть числовой.', 'graph')
        return ids[value]

    edges = [{**edge, 'source_id': vertex_id(edge['source_id']), 'target_id': vertex_id(edge['target_id'])}
             for edge in graph['edges']]
    start = graph.get('start_id')
    converted = {**document, 'schema_version': 1 if loading else 2,
                 'graph': {**graph, 'vertices': vertices, 'edges': edges,
                           'start_id': None if start is None else vertex_id(start)}}
    if 'run' in document:
        converted['run'] = convert_run(document['run'], ids, vertex_id)
    return converted
