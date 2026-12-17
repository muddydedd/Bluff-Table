# Bluff Table — single Node process (page + 3D assets + Socket.IO on one port).
# Build:  docker build -t bluff-table .
# Run:    docker run -d --name bluff-table -p 3000:3000 --restart unless-stopped bluff-table

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM node:22-alpine
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0
WORKDIR /app

# Only what the server needs at runtime: no tests, tools, screenshots or dev dependencies.
COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY server.js game.js bots.js ./
COPY public ./public

# Run unprivileged; the app keeps everything in memory, so the image needs no writable paths.
USER node
EXPOSE 3000

# The host can probe this to know the table is open. /healthz returns { ok, rooms, waiting }.
HEALTHCHECK --interval=30s --timeout=4s --start-period=8s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
