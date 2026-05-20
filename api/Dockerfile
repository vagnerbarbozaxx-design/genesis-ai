FROM node:20-alpine

WORKDIR /app

# Instala deps primeiro pra aproveitar cache
COPY package.json ./
RUN npm install --omit=dev

# Copia o resto
COPY . .

EXPOSE 3000

CMD ["node", "server.js"]
