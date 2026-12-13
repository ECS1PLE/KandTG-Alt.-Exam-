FROM node:22-bookworm-slim AS frontend
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY tsconfig.json tailwind.config.ts ./
COPY webapp/frontend/ webapp/frontend/
COPY webapp/templates/ webapp/templates/
RUN npm run build

FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 NUMBA_CACHE_DIR=/tmp/numba MPLCONFIGDIR=/tmp/matplotlib
WORKDIR /app
COPY requirements.txt requirements-stand.txt ./
RUN python -m pip install --no-cache-dir -r requirements-stand.txt
COPY manage.py main.py ./
COPY app/ app/
COPY core/ core/
COPY methods/ methods/
COPY storage/ storage/
COPY examples/ examples/
COPY webapp/ webapp/
COPY research/ research/
COPY tests/ tests/
COPY --from=frontend /build/webapp/build/ webapp/build/
USER 10001:10001
RUN python manage.py check
EXPOSE 8000
CMD ["python", "manage.py", "runserver", "0.0.0.0:8000", "--noreload"]
