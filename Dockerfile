FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --only=production

COPY src ./src
COPY server.js ./
COPY app.js ./

EXPOSE 3000

CMD ["node", "server.js"]
