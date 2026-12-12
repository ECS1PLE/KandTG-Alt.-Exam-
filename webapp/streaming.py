from queue import Empty, Full, Queue
from threading import Event, Thread


class Disconnected(Exception):
    pass


def monitored(compute):
    closed = Event()
    messages = Queue(maxsize=32)

    def check():
        if closed.is_set():
            raise Disconnected()

    def send(item):
        while not closed.is_set():
            try:
                messages.put(item, timeout=0.1)
                return
            except Full:
                continue
        raise Disconnected()

    def produce():
        try:
            for item in compute(check):
                send(item)
            send(None)
        except Disconnected:
            return
        except Exception as error:
            if not closed.is_set():
                send(error)

    worker = Thread(target=produce, daemon=True)
    worker.start()
    try:
        while True:
            try:
                item = messages.get(timeout=0.25)
            except Empty:
                yield {"heartbeat": True}
                continue
            if item is None:
                break
            if isinstance(item, Exception):
                raise item
            yield item
    finally:
        closed.set()
        worker.join(timeout=0.5)
