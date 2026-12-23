import asyncio
import os
import socket

LISTEN_PORT = int(os.environ.get("PROXY_PORT", "3001"))
BACKEND_HOST = "127.0.0.1"
BACKEND_PORT = int(os.environ.get("PORT", "8080"))


async def upstream_connect():
    last_error = None
    for _ in range(60):
        try:
            return await asyncio.open_connection(BACKEND_HOST, BACKEND_PORT)
        except OSError as exc:
            last_error = exc
            await asyncio.sleep(0.5)
    raise last_error


async def pipe(reader, writer):
    try:
        while True:
            data = await reader.read(65536)
            if not data:
                break
            writer.write(data)
            await writer.drain()
    except (ConnectionError, asyncio.CancelledError, OSError):
        pass
    finally:
        try:
            writer.close()
        except OSError:
            pass


async def handle(client_reader, client_writer):
    try:
        backend_reader, backend_writer = await upstream_connect()
    except Exception:
        client_writer.close()
        return
    await asyncio.gather(
        pipe(client_reader, backend_writer),
        pipe(backend_reader, client_writer),
        return_exceptions=True,
    )
    for writer in (client_writer, backend_writer):
        try:
            writer.close()
        except OSError:
            pass


async def main():
    servers = []

    sock4 = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock4.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock4.bind(("0.0.0.0", LISTEN_PORT))
    sock4.listen(1024)
    sock4.setblocking(False)
    servers.append(await asyncio.start_server(handle, sock=sock4))

    try:
        sock6 = socket.socket(socket.AF_INET6, socket.SOCK_STREAM)
        sock6.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock6.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
        sock6.bind(("::", LISTEN_PORT))
        sock6.listen(1024)
        sock6.setblocking(False)
        servers.append(await asyncio.start_server(handle, sock=sock6))
    except OSError as exc:
        print(f"IPv6 listener unavailable: {exc}", flush=True)

    print(
        f"Open WebUI proxy on 0.0.0.0:{LISTEN_PORT} and [::]:{LISTEN_PORT} -> {BACKEND_HOST}:{BACKEND_PORT}",
        flush=True,
    )
    await asyncio.gather(*(server.serve_forever() for server in servers))


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
