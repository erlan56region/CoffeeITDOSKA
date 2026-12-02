FROM node:20-alpine
WORKDIR /app

COPY package.json app.js ./
COPY server ./server
COPY public ./public

RUN mkdir -p /data/uploads

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8000
ENV DATA_DIR=/data

VOLUME ["/data"]
EXPOSE 8000

CMD ["node", "app.js"]
