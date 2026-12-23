FROM ghcr.io/open-webui/open-webui:v0.14.3
RUN rm -rf /app/build
COPY build /app/build
COPY backend/open_webui/utils/middleware.py /app/backend/open_webui/utils/middleware.py
COPY backend/open_webui/utils/subagents.py /app/backend/open_webui/utils/subagents.py
COPY backend/open_webui/models/chats.py /app/backend/open_webui/models/chats.py
COPY ha-entrypoint.sh /ha-entrypoint.sh
RUN chmod +x /ha-entrypoint.sh
ENV DATA_DIR=/data
WORKDIR /app/backend
CMD ["/bin/bash", "/ha-entrypoint.sh"]
