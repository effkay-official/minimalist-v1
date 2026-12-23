FROM node:20-bullseye-slim

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg python3 python3-pip ca-certificates yt-dlp \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci --omit=dev

COPY index.js dashboard.js reset-session.js ./
COPY src ./src
COPY assets ./assets

EXPOSE 3000

RUN mkdir -p /app/session

ENV NODE_ENV=production
ENV AUTH_DIRECTORY=/app/session
ENV DATA_DIRECTORY=/app/session/data
ENV FFMPEG_PATH=/usr/bin/ffmpeg

CMD ["npm", "start"]
