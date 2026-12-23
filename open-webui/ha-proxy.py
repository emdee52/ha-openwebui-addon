import asyncio
import os
import socket
from urllib.parse import urlsplit

LISTEN_PORT = int(os.environ.get("PROXY_PORT", "3001"))
BACKEND_HOST = "127.0.0.1"
BACKEND_PORT = int(os.environ.get("PORT", "8080"))
INGRESS_BIND = os.environ.get("INGRESS_BIND", "172.30.32.1")
INGRESS_PORT = int(os.environ.get("INGRESS_PORT", "8099"))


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


def _hostname_for_redirect(host_header: str) -> str:
    host_header = (host_header or "").strip()
    if not host_header:
        return "127.0.0.1"
    try:
        parsed = urlsplit("//" + host_header)
        hostname = parsed.hostname or host_header
    except ValueError:
        hostname = host_header.split(":", 1)[0]
    if ":" in hostname and not hostname.startswith("["):
        return f"[{hostname}]"
    return hostname


async def ingress_handle(reader, writer):
    try:
        raw = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=10)
    except Exception:
        writer.close()
        return
    try:
        lines = raw.decode("iso-8859-1", "replace").split("\r\n")
        request_line = lines[0].split(" ")
        path = request_line[1] if len(request_line) > 1 else "/"
        headers = {}
        for line in lines[1:]:
            if ":" in line:
                name, value = line.split(":", 1)
                headers[name.strip().lower()] = value.strip()
        host = headers.get("x-forwarded-host") or headers.get("host") or ""
        hostname = _hostname_for_redirect(host)
        if path in ("", "/"):
            path = "/"
        location = f"http://{hostname}:{LISTEN_PORT}{path}"
        body = (
            "HTTP/1.1 302 Found\r\n"
            f"Location: {location}\r\n"
            "Cache-Control: no-store\r\n"
            "Content-Length: 0\r\n"
            "Connection: close\r\n"
            "\r\n"
        ).encode("ascii")
        writer.write(body)
        await writer.drain()
    except Exception:
        pass
    finally:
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

    try:
        ingress_sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        ingress_sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        ingress_sock.bind((INGRESS_BIND, INGRESS_PORT))
        ingress_sock.listen(256)
        ingress_sock.setblocking(False)
        servers.append(await asyncio.start_server(ingress_handle, sock=ingress_sock))
        print(f"Open WebUI ingress redirector on {INGRESS_BIND}:{INGRESS_PORT}", flush=True)
    except OSError as exc:
        print(f"Ingress listener unavailable on {INGRESS_BIND}:{INGRESS_PORT}: {exc}", flush=True)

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
