import unittest
from http.server import SimpleHTTPRequestHandler
from unittest.mock import Mock, patch

from app import Handler, POLICY


class ServerPolicyTests(unittest.TestCase):
    def test_security_headers(self):
        handler = Handler.__new__(Handler)
        handler.send_header = Mock()
        with patch.object(SimpleHTTPRequestHandler, "end_headers"):
            handler.end_headers()
        headers = dict(call.args for call in handler.send_header.call_args_list)
        self.assertEqual(headers["Content-Security-Policy"], POLICY)
        self.assertIn("connect-src 'none'", POLICY)
        self.assertIn("frame-ancestors 'none'", POLICY)
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")

    def test_directory_listing_disabled(self):
        handler = Handler.__new__(Handler)
        handler.send_error = Mock()
        self.assertIsNone(handler.list_directory("."))
        handler.send_error.assert_called_once_with(404)


if __name__ == "__main__":
    unittest.main()
