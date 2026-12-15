# docker build -t hawwa-app . && docker run -p 8080:80 hawwa-app   → http://localhost:8080
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY public/ /usr/share/nginx/html/
EXPOSE 80
