import json
from functools import wraps
from pathlib import Path

from django.conf import settings
from django.core.exceptions import RequestDataTooBig
from django.http import FileResponse, Http404, JsonResponse, StreamingHttpResponse
from django.shortcuts import render
from django.views.decorators.http import require_GET, require_POST

from app.presentation import CLASS_NAMES, LABELS
from core.errors import GraphError, require
from methods.probability import reachability
from methods.solvers import DEFAULTS, calculation_events, solve
from storage.json_io import decode_document, export_document, load_document

from .streaming import monitored


def response(value, status=200):
    return JsonResponse(value, status=status, json_dumps_params={'ensure_ascii': False, 'allow_nan': False})


def errors(view):
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        try:
            return view(request, *args, **kwargs)
        except GraphError as error:
            return response({'error': error.to_dict()}, 400)
        except (json.JSONDecodeError, UnicodeError, RequestDataTooBig):
            return response({'error': {'code': 'INVALID_JSON', 'message': 'Нужен UTF-8 JSON размером до 20 МиБ.', 'path': '$'}}, 400)
    return wrapped


def body(request):
    require(request.content_type == 'application/json', 'INVALID_FORMAT', 'Запрос должен содержать данные в формате JSON.', '$')
    value = json.loads(request.body)
    require(isinstance(value, dict), 'INVALID_FORMAT', 'Нужен JSON-объект.', '$')
    return value


@require_GET
def index(request):
    return render(request, 'index.html', {'labels': LABELS, 'defaults': DEFAULTS, 'class_names': CLASS_NAMES})


@require_GET
def examples(request):
    return response({'examples': sorted(p.name for p in (settings.BASE_DIR / 'examples').glob('*.json'))})


def graph_response(graph, extra):
    return response({'document': {'schema_version': 1, 'graph': graph.to_dict(), **extra},
                     'classes': reachability(graph).classes})


@require_GET
@errors
def example(request, name):
    folder = settings.BASE_DIR / 'examples'
    require(name == Path(name).name and name in {p.name for p in folder.glob('*.json')},
            'UNKNOWN_EXAMPLE', 'Пример не найден.', 'name')
    graph, extra = load_document(folder / name)
    return graph_response(graph, extra)


@require_POST
@errors
def validate(request):
    graph, extra = decode_document(body(request))
    return graph_response(graph, extra)


@require_POST
@errors
def run(request):
    data = body(request)
    graph, extra = decode_document(data.get('document'))
    run = solve(graph, data.get('method', 'exact'), data.get('parameters'), data.get('start_id'), history_mode=data.get('history_mode','full'))
    document = {'schema_version': 1, 'graph': graph.to_dict(), **extra, 'run': run}
    return response({**run, 'document': document})


def csrf_failure(request, reason=''):
    return response({'error': {'code': 'CSRF_FAILED', 'message': 'Проверка защиты запроса не пройдена. Обновите страницу и повторите действие.', 'path': '$'}}, 403)


def not_found(request, exception=None):
    return response({'error': {'code': 'NOT_FOUND', 'message': 'Страница не найдена.', 'path': '$'}}, 404)


def server_error(request):
    return response({'error': {'code': 'SERVER_ERROR', 'message': 'Внутренняя ошибка сервера.', 'path': '$'}}, 500)


@require_POST
@errors
def events(request):
    data = body(request)
    graph, _ = decode_document(data.get('document'))

    def stream():
        try:
            def compute(check):
                return calculation_events(graph, data.get('method','exact'),data.get('parameters'),
                                          data.get('start_id'),history_mode=data.get('history_mode','full'),
                                          check=check,packed=data.get('packed') is True)
            messages = monitored(compute) if data.get('packed') is True else compute(None)
            for message in messages:
                if data.get("compact") and "step" in message.get("event", {}):
                    message["event"].pop("by_vertex", None)
                yield json.dumps(message, ensure_ascii=False, allow_nan=False) + '\n'
        except GraphError as error:
            yield json.dumps({'error': error.to_dict()}, ensure_ascii=False) + '\n'

    return StreamingHttpResponse(stream(), content_type='application/x-ndjson',
                                 headers={'X-Accel-Buffering': 'no', 'Cache-Control': 'no-store'})


@require_POST
@errors
def export(request):
    return response(export_document(body(request)))


@require_GET
def asset(request, name):
    if name not in ('app.js', 'app.css'):
        raise Http404
    path = settings.BASE_DIR / 'webapp' / 'build' / name
    if not path.is_file():
        raise Http404
    return FileResponse(path.open('rb'), content_type='text/javascript' if name.endswith('.js') else 'text/css')


@require_POST
@errors
def lattice(request):
    from methods.lattice import experiment, prepare
    params = prepare(body(request), web=True)
    def stream():
        try:
            for event in experiment(*params):
                yield json.dumps(event,allow_nan=False)+'\n'
        except GraphError as error:
            yield json.dumps({'error':error.to_dict()})+'\n'
    lines = stream()
    return StreamingHttpResponse(lines, content_type='application/x-ndjson',
                                 headers={'X-Accel-Buffering': 'no', 'Cache-Control': 'no-store'})


@require_POST
@errors
def drawing(request):
    from core.layout import layout
    data = body(request)
    graph, _ = decode_document(data.get('document'))
    return response(layout(graph, data.get('mode')))
