FROM node:22-bookworm-slim
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    REDDIT_BROWSER_HOST=127.0.0.1 \
    REDDIT_BROWSER_PORT=3011
WORKDIR /app
COPY package.json server.js ./
RUN npm install --omit=dev --no-audit --no-fund && \
    npx playwright install --with-deps chromium && \
    rm -rf /var/lib/apt/lists/*
COPY addon-run.sh /addon-run.sh
RUN chmod +x /addon-run.sh
CMD ["/bin/bash", "/addon-run.sh"]
