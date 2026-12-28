# Finlora on Render (or any Docker host). .dockerignore lists what goes in at all.

# 1. Checks the types, and makes the files that run from the TypeScript in src/
FROM node:24-slim AS made
WORKDIR /finlora
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY src src
RUN npm run build

# 2. What runs: one file for Node and the files it hands out. No npm packages and no tools are in here.
FROM node:24-slim
WORKDIR /finlora
COPY assets assets
COPY config config
COPY database database
COPY desktop desktop
COPY manifest.webmanifest manifest.id.webmanifest ./
COPY --from=made /finlora/assets/js assets/js
COPY --from=made /finlora/dist dist
COPY --from=made /finlora/sw.js ./

USER node
ENV PORT=10000
EXPOSE 10000
CMD ["node", "dist/server.mjs"]
