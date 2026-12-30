FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY . .
RUN mkdir -p data && chown node data
USER node
EXPOSE 8080
CMD ["node", "server/index.js"]
