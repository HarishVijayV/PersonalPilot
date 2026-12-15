FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG API_BACKEND_URL=http://backend:8000
ENV API_BACKEND_URL=$API_BACKEND_URL NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_API_BASE_URL=/api DOCKER_BUILD=1
RUN npm run build
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
ENV API_BACKEND_URL=http://backend:8000
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
USER node
CMD ["node", "server.js"]
