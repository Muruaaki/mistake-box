FROM node:20-alpine
WORKDIR /app
COPY package.json server.js payments.js mistake-box.html work-sprint.html ./
RUN mkdir -p data
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server.js"]
