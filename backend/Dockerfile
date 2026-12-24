FROM node:22-bookworm-slim
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-pip python3-venv \
  && rm -rf /var/lib/apt/lists/*
COPY ml/requirements.txt ./ml/requirements.txt
RUN python3 -m pip install --break-system-packages -r ml/requirements.txt
COPY backend/package.json backend/package-lock.json* ./backend/
COPY ml ./ml
ENV PYTHONPATH=/app
RUN python3 ml/training.py
WORKDIR /app/backend
RUN npm install
COPY backend/tsconfig.json ./
COPY backend/src ./src
COPY backend/test ./test
RUN npm run build
ENV PORT=8000
ENV PYTHON_BIN=python3
EXPOSE 8000
CMD ["node", "dist/backend/src/main.js"]
