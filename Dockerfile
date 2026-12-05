FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S stronger && adduser -S stronger -G stronger
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY --chown=stronger:stronger . .
RUN chown -R stronger:stronger /app
USER stronger
EXPOSE 3000
CMD ["node", "server.js"]
