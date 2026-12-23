FROM ghcr.io/emdee52/open-webui-phase5a:0.14.3.6
COPY ha-proxy.py /ha-proxy.py
COPY addon-run.sh /addon-run.sh
RUN chmod +x /addon-run.sh
ENV DATA_DIR=/data \
    HOST=127.0.0.1 \
    PORT=8080 \
    PROXY_PORT=3001
WORKDIR /app/backend
CMD ["/bin/bash", "/addon-run.sh"]
