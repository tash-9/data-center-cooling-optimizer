FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY test ./test
RUN npm run build
ENV PORT=8003
ENV NODE_ENV=production
EXPOSE 8003
CMD ["node", "dist/src/main.js"]
