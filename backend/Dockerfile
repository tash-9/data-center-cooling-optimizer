FROM node:22-bookworm-slim
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json* ./
RUN npm install
COPY backend/tsconfig.json ./
COPY backend/src ./src
COPY backend/test ./test
RUN npm run build
ENV PORT=8000
EXPOSE 8000
CMD ["node", "dist/backend/src/main.js"]
