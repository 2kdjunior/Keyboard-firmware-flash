"""Starts the Soul 68 HE settings page on this PC and opens it.

Usage:  python run.py
Then use Chrome or Edge (they can talk to USB devices; Firefox cannot).
Nothing here is reachable from other computers: it listens on 127.0.0.1 only.
"""
import functools
import os
import http.server
import pathlib
import socketserver
import webbrowser

PORT = int(os.environ.get("PORT", "8768"))
HERE = pathlib.Path(__file__).resolve().parent


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".mjs": "text/javascript",
    }

    def log_message(self, *args):
        pass


def main():
    handler = functools.partial(Handler, directory=str(HERE))
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", PORT), handler) as server:
        url = f"http://127.0.0.1:{PORT}/"
        print(f"Soul 68 HE settings is running at {url}")
        print("Leave this window open. Press Ctrl+C to stop.")
        webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
