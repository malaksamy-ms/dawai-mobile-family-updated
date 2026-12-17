FROM node:20-slim

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src
ENV PORT=8787
ENV DB_FILE=/data/dawai.sqlite
VOLUME ["/data"]
EXPOSE 8787

CMD ["npm", "start"]
