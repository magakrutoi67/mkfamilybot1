FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node package.json index.js web.js webhook.js operator.js cli.js ./
COPY --chown=node:node lib ./lib
COPY --chown=node:node data ./data
COPY --chown=node:node public ./public
RUN mkdir -p /app/storage && chown node:node /app/storage
USER node
ENV HOST=0.0.0.0 PORT=8000
EXPOSE 8000
CMD ["node","web.js"]
