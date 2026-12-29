FROM node:22-alpine
RUN apk add --no-cache git su-exec
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.js settings.js auth.js totp.js passkey.js vault.js collab.js notefile.js links.js zip.js i18n.js welcome.md welcome.de.md docker-entrypoint.sh ./
COPY public ./public
COPY lang ./lang
RUN chmod +x /app/docker-entrypoint.sh
ENV NODE_ENV=production NOTES_DIR=/notes DATA_DIR=/data PUID=1000 PGID=1000
VOLUME /notes /data
EXPOSE 3000
ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["node", "server.js"]
