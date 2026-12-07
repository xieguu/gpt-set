FROM node:22-alpine

WORKDIR /app
COPY package.json ./
COPY src ./src

ENV HOST=0.0.0.0
ENV PORT=8790
ENV DATA_DIR=/app/data

VOLUME ["/app/data"]
EXPOSE 8790

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8790/health || exit 1

CMD ["node", "src/server.js"]
