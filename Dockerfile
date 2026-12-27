FROM node:22-slim
WORKDIR /app
COPY . .
RUN npm ci && npm -w apps/web run build
ENV NODE_ENV=production WEB_DIST=../web/dist
WORKDIR /app/apps/api
USER node
CMD ["node", "--import", "tsx", "src/server.ts"]
