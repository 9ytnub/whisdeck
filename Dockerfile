# The whole server in one image: the app, the dashboard and /api. compose.yaml runs it with a database.
FROM node:24-slim AS build
WORKDIR /app
RUN npm install --global pnpm@11.9.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json server/pnpm-lock.yaml server/
RUN pnpm install --frozen-lockfile && cd server && pnpm install --frozen-lockfile --prod --ignore-workspace
COPY . .
RUN pnpm server:build

FROM node:24-slim
WORKDIR /server
COPY --from=build /app/server ./
RUN mkdir /data && chown node /data
USER node
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 DATA_DIR=/data
EXPOSE 8080
CMD ["node", "serve.js"]
