FROM node:20-bullseye-slim

WORKDIR /app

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

CMD ["npm", "start"]
