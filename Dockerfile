FROM node:22.23.4-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=${PNPM_HOME}:${PATH}
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY modules/orangepos-printer ./modules/orangepos-printer
RUN pnpm install --frozen-lockfile
COPY . .
ENV EXPO_NO_TELEMETRY=1
ENV EXPO_PUBLIC_API_BASE_URL=
RUN rm -rf dist web-dist && pnpm run build && pnpm run build:web

FROM base AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY modules/orangepos-printer ./modules/orangepos-printer
RUN pnpm install --prod --frozen-lockfile
COPY --from=build /app/dist ./dist
COPY --from=build /app/web-dist ./web-dist
EXPOSE 3000
CMD ["node", "dist/index.js"]
