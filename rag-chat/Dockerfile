FROM node:18-alpine AS build

WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --legacy-peer-deps

COPY public/ ./public/
COPY src/ ./src/
COPY tailwind.config.js ./

ARG REACT_APP_API_BASE_URL=http://127.0.0.1:8000
ENV REACT_APP_API_BASE_URL=$REACT_APP_API_BASE_URL
ENV CI=true

RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/build /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
