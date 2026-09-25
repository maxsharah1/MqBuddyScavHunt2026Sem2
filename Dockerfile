FROM node:24-alpine
WORKDIR /app
COPY package.json server.js ./
COPY public ./public
COPY vendor ./vendor
RUN mkdir -p /app/data
EXPOSE 3000
CMD ["node", "server.js"]
